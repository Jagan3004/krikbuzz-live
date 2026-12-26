import { useCallback, useEffect, useRef, useState } from 'react';
import { BarChart2, Bot, ClipboardList, MessageSquare, Radio, Target, WifiOff } from 'lucide-react';
import { AdminPanel } from './components/AdminPanel';
import { AskMatchPanel } from './components/AskMatchPanel';
import { AuthModal } from './components/AuthModal';
import { CommentaryFeed } from './components/CommentaryFeed';
import { FanChatPanel } from './components/FanChatPanel';
import { HeaderBar } from './components/HeaderBar';
import { ManhattanWorm } from './components/ManhattanWorm';
import { PredictionsPanel } from './components/PredictionsPanel';
import { RealMatchesPanel } from './components/RealMatchesPanel';
import { ScorecardTable } from './components/ScorecardTable';
import { ScoreboardHero } from './components/ScoreboardHero';
import {
  api,
  ApiError,
  loadOfflineMatchCache,
  loadStoredAuth,
  saveOfflineMatchCache,
  saveStoredAuth,
} from './lib/api';
import {
  registerPwaServiceWorker,
  requestWicketNotificationPermission,
  sendWicketPushNotification,
} from './lib/notifications';
import { playCricketSound } from './lib/sound';
import { buildWsUrl, WsMessage } from './lib/wsClient';
import {
  BallEvent,
  ChatMessageRecord,
  CrowdDistribution,
  LeaderboardEntry,
  MatchOverview,
  MatchScorecard,
  PredictionBucket,
  PredictionRecord,
  UserPublic,
} from './types';

type MobileTab = 'live' | 'predict' | 'scorecard' | 'chat' | 'ask';

export function App() {
  const [matches, setMatches] = useState<MatchOverview[]>([]);
  const [selectedMatchId, setSelectedMatchId] = useState('demo');
  const [scorecard, setScorecard] = useState<MatchScorecard | null>(null);
  const [balls, setBalls] = useState<BallEvent[]>([]);
  const [predictions, setPredictions] = useState<PredictionRecord[]>([]);
  const [crowd, setCrowd] = useState<CrowdDistribution | null>(null);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessageRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [wsStatus, setWsStatus] = useState<'connecting' | 'live' | 'reconnecting' | 'offline'>('connecting');
  const [isSimulatedDrop, setIsSimulatedDrop] = useState(false);
  const [isNavigatorOffline, setIsNavigatorOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const [catchupNotice, setCatchupNotice] = useState<string | null>(null);
  const [wicketBanner, setWicketBanner] = useState<string | null>(null);

  const [mobileTab, setMobileTab] = useState<MobileTab>('live');
  const [showFullScorecardDesktop, setShowFullScorecardDesktop] = useState(false);

  const [auth, setAuth] = useState<{ token: string | null; user: UserPublic | null }>(() => loadStoredAuth());
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const [predictError, setPredictError] = useState<string | null>(null);
  const [predicting, setPredicting] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [sendingChat, setSendingChat] = useState(false);

  const [pushEnabled, setPushEnabled] = useState(
    typeof Notification !== 'undefined' && Notification.permission === 'granted'
  );
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [instanceInfo, setInstanceInfo] = useState<{ instanceId?: string; busMode?: string } | null>(null);

  const lastSeqRef = useRef<number>(0);
  const swRegRef = useRef<ServiceWorkerRegistration | null>(null);
  const soundEnabledRef = useRef(soundEnabled);
  const pushEnabledRef = useRef(pushEnabled);
  const matchTitleRef = useRef('Krikbuzz Live');

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    pushEnabledRef.current = pushEnabled;
  }, [pushEnabled]);

  useEffect(() => {
    matchTitleRef.current = scorecard?.title || 'Krikbuzz Live';
  }, [scorecard?.title]);

  // Register PWA Service Worker & online/offline listeners
  useEffect(() => {
    void registerPwaServiceWorker().then((reg) => {
      swRegRef.current = reg;
    });
    const onOnline = () => setIsNavigatorOffline(false);
    const onOffline = () => {
      setIsNavigatorOffline(true);
      setWsStatus('offline');
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Load health & match list + initial state
  const hydrateMatch = useCallback(
    async (matchId: string) => {
      setLoading(true);
      setLoadError(null);
      try {
        const [healthRes, matchesRes, detailRes] = await Promise.all([
          api.health().catch(() => null),
          api.listMatches(),
          api.getMatch(matchId),
        ]);
        if (healthRes) setInstanceInfo(healthRes);
        setMatches(matchesRes.matches);
        setScorecard(detailRes.scorecard);
        const recent = detailRes.scorecard.innings2?.recentBalls?.length
          ? [...detailRes.scorecard.innings2.recentBalls, ...detailRes.scorecard.innings1.recentBalls].slice(0, 40)
          : detailRes.scorecard.innings1.recentBalls;
        const deduped = Array.from(new Map(recent.map((b) => [b.seq, b])).values()).sort((a, b) => b.seq - a.seq);
        setBalls(deduped);
        setCrowd(detailRes.crowd);
        setLeaderboard(detailRes.leaderboard);
        setChatMessages(detailRes.recentChat);
        lastSeqRef.current = detailRes.scorecard.lastSeq;

        saveOfflineMatchCache(matchId, {
          scorecard: detailRes.scorecard,
          balls: deduped,
          updatedAt: new Date().toISOString(),
        });

        if (auth.token) {
          const predRes = await api.getPredictions(matchId, auth.token).catch(() => null);
          if (predRes) setPredictions(predRes.predictions);
        } else {
          setPredictions([]);
        }
      } catch (err) {
        const cached = loadOfflineMatchCache(matchId);
        if (cached) {
          setScorecard(cached.scorecard);
          setBalls(cached.balls);
          lastSeqRef.current = cached.scorecard.lastSeq;
          setWsStatus('offline');
        } else {
          setLoadError(err instanceof Error ? err.message : 'Unable to load match data');
        }
      } finally {
        setLoading(false);
      }
    },
    [auth.token]
  );

  useEffect(() => {
    lastSeqRef.current = 0;
    void hydrateMatch(selectedMatchId);
  }, [selectedMatchId, hydrateMatch]);

  // WebSocket live connection with automatic reconnect + ?since=<lastSeq> catch-up
  useEffect(() => {
    if (isSimulatedDrop || isNavigatorOffline) {
      setWsStatus('offline');
      return;
    }

    let disposed = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let attempt = 0;
    let replayCountThisConnect = 0;

    const connect = () => {
      if (disposed) return;
      const since = lastSeqRef.current > 0 ? lastSeqRef.current : undefined;
      setWsStatus(attempt > 0 ? 'reconnecting' : 'connecting');
      replayCountThisConnect = 0;

      ws = new WebSocket(buildWsUrl(selectedMatchId, since));

      ws.onopen = () => {
        if (disposed) return;
        attempt = 0;
        setWsStatus('live');
      };

      ws.onmessage = (event) => {
        if (disposed) return;
        try {
          const msg = JSON.parse(String(event.data)) as WsMessage;
          if (msg.type === 'ball') {
            const incomingBall: BallEvent = msg.ball ?? msg;
            if (incomingBall.seq > lastSeqRef.current) {
              if (since !== undefined && msg.scorecard === undefined) {
                replayCountThisConnect++;
              }
              lastSeqRef.current = incomingBall.seq;
            }
            setBalls((prev) => {
              if (prev.some((b) => b.seq === incomingBall.seq)) return prev;
              return [incomingBall, ...prev].slice(0, 60);
            });
            if (msg.scorecard) {
              setScorecard(msg.scorecard);
              saveOfflineMatchCache(selectedMatchId, {
                scorecard: msg.scorecard,
                balls: msg.scorecard.innings2?.recentBalls?.length
                  ? msg.scorecard.innings2.recentBalls
                  : msg.scorecard.innings1.recentBalls,
                updatedAt: new Date().toISOString(),
              });
              // Trigger wicket & boundary notifications for live deliveries
              if (incomingBall.isWicket) {
                setWicketBanner(
                  `WICKET! ${incomingBall.dismissedPlayerName ?? incomingBall.strikerName} OUT (${incomingBall.scoreRuns}/${incomingBall.scoreWickets} in ${incomingBall.oversStr})`
                );
                window.setTimeout(() => setWicketBanner(null), 5000);
                if (soundEnabledRef.current) playCricketSound('wicket');
                if (pushEnabledRef.current) {
                  void sendWicketPushNotification(incomingBall, matchTitleRef.current, swRegRef.current);
                }
              } else if (incomingBall.runsOffBat === 6 && soundEnabledRef.current) {
                playCricketSound('six');
              } else if (incomingBall.runsOffBat === 4 && soundEnabledRef.current) {
                playCricketSound('four');
              }
            }
          } else if (msg.type === 'commentary') {
            setBalls((prev) =>
              prev.map((b) =>
                b.seq === msg.seq
                  ? { ...b, commentary: msg.commentary, commentarySource: msg.commentarySource }
                  : b
              )
            );
          } else if (msg.type === 'snapshot') {
            setScorecard(msg.scorecard);
            setLeaderboard(msg.leaderboard);
            setCrowd(msg.crowd);
            setChatMessages(msg.recentChat);
            if (msg.lastSeq > lastSeqRef.current) {
              lastSeqRef.current = msg.lastSeq;
            }
            const missed = Math.max(msg.replayedCount || 0, replayCountThisConnect);
            if (missed > 0) {
              setCatchupNotice(`Caught up ${missed} missed ball${missed === 1 ? '' : 's'} in exact sequence!`);
              window.setTimeout(() => setCatchupNotice(null), 4500);
            }
          } else if (msg.type === 'chat') {
            setChatMessages((prev) => {
              if (prev.some((c) => c.id === msg.message.id)) return prev;
              return [...prev, msg.message].slice(-60);
            });
          } else if (msg.type === 'leaderboard') {
            setLeaderboard(msg.leaderboard);
          } else if (msg.type === 'crowd') {
            setCrowd(msg.crowd);
          } else if (msg.type === 'innings_summary') {
            setScorecard((prev) =>
              prev
                ? {
                    ...prev,
                    inningsSummaries: [
                      ...prev.inningsSummaries.filter((s) => s.innings !== msg.summary.innings),
                      msg.summary,
                    ],
                  }
                : prev
            );
          }
        } catch {
          // Ignore malformed WS payloads
        }
      };

      ws.onclose = () => {
        if (disposed) return;
        setWsStatus('reconnecting');
        attempt++;
        const delayMs = Math.min(5000, 600 * attempt);
        reconnectTimer = window.setTimeout(connect, delayMs);
      };
    };

    connect();

    return () => {
      disposed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (ws) ws.close();
    };
  }, [selectedMatchId, isSimulatedDrop, isNavigatorOffline]);

  // Refresh user predictions when scorecard over advances
  useEffect(() => {
    if (!auth.token || !scorecard) return;
    void api
      .getPredictions(selectedMatchId, auth.token)
      .then((res) => setPredictions(res.predictions))
      .catch(() => undefined);
  }, [auth.token, selectedMatchId, scorecard?.currentOver, scorecard?.cycle]);

  const handleLogin = async (email: string, password: string) => {
    const res = await api.login({ email, password });
    saveStoredAuth(res.token, res.user);
    setAuth({ token: res.token, user: res.user });
  };

  const handleSignup = async (email: string, password: string, name: string) => {
    const res = await api.signup({ email, password, name });
    saveStoredAuth(res.token, res.user);
    setAuth({ token: res.token, user: res.user });
  };

  const handleLogout = () => {
    saveStoredAuth(null, null);
    setAuth({ token: null, user: null });
    setPredictions([]);
  };

  const handlePredict = async (innings: 1 | 2, over: number, bucket: PredictionBucket) => {
    if (!auth.token) {
      setAuthModalOpen(true);
      return;
    }
    setPredicting(true);
    setPredictError(null);
    try {
      const res = await api.submitPrediction(selectedMatchId, { innings, over, bucket }, auth.token);
      setPredictions((prev) => [res.prediction, ...prev]);
      setCrowd(res.crowd);
    } catch (err) {
      setPredictError(err instanceof ApiError ? err.message : 'Prediction failed');
    } finally {
      setPredicting(false);
    }
  };

  const handleSendChat = async (text: string): Promise<boolean> => {
    if (!auth.token) {
      setAuthModalOpen(true);
      return false;
    }
    setSendingChat(true);
    setChatError(null);
    try {
      await api.sendChat(selectedMatchId, text, auth.token);
      return true;
    } catch (err) {
      setChatError(err instanceof ApiError ? err.message : 'Failed to send message');
      return false;
    } finally {
      setSendingChat(false);
    }
  };

  const handleSimulate = async (body: Record<string, unknown>) => {
    if (!auth.token) return;
    const res = await api.simulate(selectedMatchId, body, auth.token);
    if (res.scorecard) setScorecard(res.scorecard);
    if (typeof res.autoSimulate === 'boolean') {
      setMatches((prev) =>
        prev.map((m) => (m.id === selectedMatchId ? { ...m, autoSimulate: res.autoSimulate! } : m))
      );
    }
  };

  const handleEnablePush = async () => {
    const perm = await requestWicketNotificationPermission();
    setPushEnabled(perm === 'granted');
  };

  const activeMatchOverview = matches.find((m) => m.id === selectedMatchId);

  return (
    <div className="app-shell">
      <HeaderBar
        matches={matches}
        selectedMatchId={selectedMatchId}
        onSelectMatch={setSelectedMatchId}
        wsStatus={wsStatus}
        isSimulatedDrop={isSimulatedDrop}
        onToggleSimulatedDrop={() => setIsSimulatedDrop((v) => !v)}
        pushEnabled={pushEnabled}
        onEnablePush={() => void handleEnablePush()}
        soundEnabled={soundEnabled}
        onToggleSound={() => setSoundEnabled((v) => !v)}
        user={auth.user}
        onOpenAuth={() => setAuthModalOpen(true)}
        onLogout={handleLogout}
        instanceInfo={instanceInfo}
        onNavigate={(section) => {
          setMobileTab(section);
          if (section === 'scorecard') setShowFullScorecardDesktop(true);
          if (section === 'live') setShowFullScorecardDesktop(false);
        }}
      />

      {(isSimulatedDrop || isNavigatorOffline) && (
        <div className="alert-banner offline" role="status">
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <WifiOff size={16} />
            <span>
              <strong>Offline / Cached Scorecard Active</strong> — Last synced at seq #{lastSeqRef.current}. Click{' '}
              {isSimulatedDrop ? '"Reconnect Now"' : 'when back online'} to replay every missed ball!
            </span>
          </span>
        </div>
      )}

      {catchupNotice && (
        <div className="alert-banner catchup" role="status">
          <span>{catchupNotice}</span>
        </div>
      )}

      {wicketBanner && (
        <div className="alert-banner wicket" role="alert">
          <strong>{wicketBanner}</strong>
        </div>
      )}

      {loadError && (
        <div className="alert-banner offline" role="alert">
          <span>{loadError}</span>
          <button type="button" className="btn btn-sm" onClick={() => void hydrateMatch(selectedMatchId)}>
            Retry
          </button>
        </div>
      )}

      <main>
        <div className="section-heading" id="real-matches">
          <div><span className="eyebrow">FOLLOW THE ACTION</span><h2>Cricket scores</h2></div>
          <span className="section-heading-note">Live matches, results and more</span>
        </div>
        <RealMatchesPanel
          user={auth.user}
          onImportedMatch={async (localMatchId) => {
            setSelectedMatchId(localMatchId);
            await hydrateMatch(localMatchId);
          }}
        />
        <div className="section-heading match-centre-heading" id="match-centre">
          <div><span className="eyebrow">BALL BY BALL</span><h2>Match centre</h2></div>
          <span className="demo-label">{selectedMatchId === 'demo' || selectedMatchId === 't5-blitz' ? 'SIMULATED MATCH' : 'MATCH CENTRE'}</span>
        </div>
        <ScoreboardHero scorecard={scorecard} loading={loading} />

        <nav className="mobile-tabs" role="tablist" aria-label="Match Centre Sections">
          {(
            [
              { id: 'live', label: 'Live Feed', icon: Radio },
              { id: 'predict', label: 'Predict', icon: Target },
              { id: 'scorecard', label: 'Scorecard', icon: ClipboardList },
              { id: 'chat', label: 'Fan Chat', icon: MessageSquare },
              { id: 'ask', label: 'Ask AI', icon: Bot },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={mobileTab === id}
              className={`tab-btn ${mobileTab === id ? 'active' : ''}`}
              onClick={() => setMobileTab(id)}
            >
              <Icon size={14} />
              {label}
            </button>
          ))}
        </nav>

        <div className="dashboard-grid">
          {/* Column 1: Live Feed + Chart + Full Scorecard */}
          <div className="column-stack">
            <div className={`column-stack ${mobileTab === 'live' ? '' : 'mobile-hidden'}`}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setShowFullScorecardDesktop((v) => !v)}
                >
                  <BarChart2 size={14} />
                  {showFullScorecardDesktop ? 'Show Live Feed' : 'View Full Batting & Bowling Scorecard'}
                </button>
              </div>
              <ManhattanWorm scorecard={scorecard} />
              {showFullScorecardDesktop ? (
                <ScorecardTable scorecard={scorecard} offlineMode={isSimulatedDrop || isNavigatorOffline} />
              ) : (
                <CommentaryFeed
                  balls={balls}
                  summaries={scorecard?.inningsSummaries ?? []}
                  loading={loading}
                />
              )}
            </div>

            {mobileTab === 'scorecard' && (
              <div>
                <ScorecardTable scorecard={scorecard} offlineMode={isSimulatedDrop || isNavigatorOffline} />
              </div>
            )}
          </div>

          {/* Column 2: Predictions + Leaderboard + Admin Director */}
          <div className={`column-stack ${mobileTab === 'predict' ? '' : 'mobile-hidden'}`}>
            {auth.user?.role === 'admin' && (
              <AdminPanel
                autoSimulate={activeMatchOverview?.autoSimulate ?? true}
                onSimulate={handleSimulate}
              />
            )}
            <PredictionsPanel
              scorecard={scorecard}
              predictions={predictions}
              crowd={crowd}
              leaderboard={leaderboard}
              user={auth.user}
              submitting={predicting}
              errorMsg={predictError}
              onPredict={(innings, over, bucket) => void handlePredict(innings, over, bucket)}
              onOpenAuth={() => setAuthModalOpen(true)}
            />
          </div>

          {/* Column 3: Fan Chat + Ask the Match */}
          <div className="column-stack">
            <div className={mobileTab === 'chat' ? '' : 'mobile-hidden'} style={{ flexDirection: 'column' }}>
              <FanChatPanel
                messages={chatMessages}
                user={auth.user}
                sending={sendingChat}
                errorMsg={chatError}
                onSend={handleSendChat}
                onOpenAuth={() => setAuthModalOpen(true)}
              />
            </div>

            <div className={mobileTab === 'ask' ? '' : 'mobile-hidden'} style={{ flexDirection: 'column' }}>
              <AskMatchPanel onAsk={(q) => api.askMatch(selectedMatchId, q)} />
            </div>
          </div>
        </div>

      </main>

      {authModalOpen && (
        <AuthModal
          onClose={() => setAuthModalOpen(false)}
          onLogin={handleLogin}
          onSignup={handleSignup}
        />
      )}
    </div>
  );
}

export default App;
