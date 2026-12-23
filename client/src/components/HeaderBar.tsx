import { Bell, BellOff, LogOut, Radio, Shield, Volume2, VolumeX, Wifi, WifiOff } from 'lucide-react';
import { MatchOverview, UserPublic } from '../types';

interface HeaderBarProps {
  matches: MatchOverview[];
  selectedMatchId: string;
  onSelectMatch: (id: string) => void;
  wsStatus: 'connecting' | 'live' | 'reconnecting' | 'offline';
  isSimulatedDrop: boolean;
  onToggleSimulatedDrop: () => void;
  pushEnabled: boolean;
  onEnablePush: () => void;
  soundEnabled: boolean;
  onToggleSound: () => void;
  user: UserPublic | null;
  onOpenAuth: () => void;
  onLogout: () => void;
  instanceInfo: { instanceId?: string; busMode?: string } | null;
}

export function HeaderBar({
  matches,
  selectedMatchId,
  onSelectMatch,
  wsStatus,
  isSimulatedDrop,
  onToggleSimulatedDrop,
  pushEnabled,
  onEnablePush,
  soundEnabled,
  onToggleSound,
  user,
  onOpenAuth,
  onLogout,
  instanceInfo,
}: HeaderBarProps) {
  const statusLabel =
    wsStatus === 'live'
      ? 'LIVE'
      : wsStatus === 'reconnecting'
      ? 'RECONNECTING'
      : wsStatus === 'connecting'
      ? 'CONNECTING'
      : 'OFFLINE CACHE';

  const statusClass =
    wsStatus === 'live' ? 'live' : wsStatus === 'offline' ? 'offline' : 'reconnecting';

  return (
    <header className="top-header">
      <div className="brand-group">
        <div className="brand-logo" aria-hidden="true">
          KL
        </div>
        <div>
          <h1 className="brand-title">
            Krikbuzz Live
            {instanceInfo?.instanceId && (
              <span
                style={{
                  fontSize: '10px',
                  fontWeight: 600,
                  padding: '2px 6px',
                  borderRadius: '6px',
                  background: 'rgba(148,163,184,0.14)',
                  color: '#94a3b8',
                }}
                title={`Serving node: ${instanceInfo.instanceId} (${instanceInfo.busMode || 'local'})`}
              >
                {instanceInfo.instanceId}
              </span>
            )}
          </h1>
        </div>
      </div>

      <div className="header-controls">
        <label htmlFor="match-select" className="sr-only">
          Select active match
        </label>
        <select
          id="match-select"
          className="select-pill"
          value={selectedMatchId}
          onChange={(e) => onSelectMatch(e.target.value)}
        >
          {matches.map((m) => (
            <option key={m.id} value={m.id}>
              {m.id === 'demo' ? '★ DEMO: ' : ''}
              {m.teamA.shortName} vs {m.teamB.shortName} ({m.format})
            </option>
          ))}
        </select>

        <span className={`status-pill ${statusClass}`} role="status" aria-live="polite">
          <span className="live-dot" aria-hidden="true" />
          {statusLabel}
        </span>

        <button
          type="button"
          className={`btn btn-sm ${isSimulatedDrop ? 'btn-danger' : ''}`}
          onClick={onToggleSimulatedDrop}
          title="Test offline cache & WebSocket missed-ball catchup"
          aria-pressed={isSimulatedDrop}
        >
          {isSimulatedDrop ? <WifiOff size={14} /> : <Wifi size={14} />}
          <span>{isSimulatedDrop ? 'Reconnect Now' : 'Drop Network'}</span>
        </button>

        <button
          type="button"
          className={`btn btn-sm ${pushEnabled ? 'btn-emerald' : ''}`}
          onClick={onEnablePush}
          title={pushEnabled ? 'Wicket push alerts active' : 'Enable push alerts for wickets'}
          aria-pressed={pushEnabled}
        >
          {pushEnabled ? <Bell size={14} /> : <BellOff size={14} />}
          <span className="sr-only">Toggle wicket alerts</span>
        </button>

        <button
          type="button"
          className="btn btn-sm"
          onClick={onToggleSound}
          title={soundEnabled ? 'Mute stadium audio cues' : 'Enable stadium audio cues'}
          aria-pressed={soundEnabled}
        >
          {soundEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
          <span className="sr-only">Toggle sound effects</span>
        </button>

        {user ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span className="status-pill" title={user.email}>
              {user.role === 'admin' ? <Shield size={13} color="#38bdf8" /> : <Radio size={13} color="#10b981" />}
              <span>{user.name}</span>
              {user.role === 'admin' && (
                <strong style={{ color: '#38bdf8', fontSize: 10 }}>ADMIN</strong>
              )}
            </span>
            <button
              type="button"
              className="btn btn-sm"
              onClick={onLogout}
              title="Log out"
              aria-label="Log out"
            >
              <LogOut size={14} />
            </button>
          </div>
        ) : (
          <button type="button" className="btn btn-primary btn-sm" onClick={onOpenAuth}>
            Sign In / Join
          </button>
        )}
      </div>
    </header>
  );
}
