import { Award, Flame, Lock, Target } from 'lucide-react';
import {
  CrowdDistribution,
  LeaderboardEntry,
  MatchScorecard,
  PredictionBucket,
  PredictionRecord,
  UserPublic,
} from '../types';

interface PredictionsPanelProps {
  scorecard: MatchScorecard | null;
  predictions: PredictionRecord[];
  crowd: CrowdDistribution | null;
  leaderboard: LeaderboardEntry[];
  user: UserPublic | null;
  submitting: boolean;
  errorMsg: string | null;
  onPredict: (innings: 1 | 2, over: number, bucket: PredictionBucket) => void;
  onOpenAuth: () => void;
}

const BUCKETS: Array<{ value: PredictionBucket; label: string; hint: string }> = [
  { value: '0-5', label: '0–5 Runs', hint: 'Tight over' },
  { value: '6-10', label: '6–10 Runs', hint: 'Balanced' },
  { value: '11+', label: '11+ Runs', hint: 'Big hitting' },
];

export function PredictionsPanel({
  scorecard,
  predictions,
  crowd,
  leaderboard,
  user,
  submitting,
  errorMsg,
  onPredict,
  onOpenAuth,
}: PredictionsPanelProps) {
  const next = scorecard?.nextPredictable ?? null;
  const existingForNext = next
    ? predictions.find((p) => p.innings === next.innings && p.over === next.over && p.cycle === scorecard?.cycle)
    : undefined;

  const totalVotes = crowd && next && crowd.innings === next.innings && crowd.over === next.over ? crowd.total : 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <section className="card" aria-label="Over Run Predictions">
        <div className="card-header">
          <h2 className="card-title">
            <Target size={15} color="#10b981" />
            Predict Next Over
          </h2>
          <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>+10 exact • +3 adjacent</span>
        </div>

        {next ? (
          <>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 10 }}>
              Open for <strong style={{ color: 'var(--text-primary)' }}>Innings {next.innings}, Over {next.over}</strong>{' '}
              — locks as soon as the 1st ball of Over {next.over} is bowled.
            </div>

            {!user ? (
              <button type="button" className="btn btn-primary" style={{ width: '100%' }} onClick={onOpenAuth}>
                Sign in as a Fan to Predict Over {next.over}
              </button>
            ) : (
              <div className="bucket-grid">
                {BUCKETS.map((b) => {
                  const isSelected = existingForNext?.bucket === b.value;
                  const count =
                    crowd && crowd.innings === next.innings && crowd.over === next.over
                      ? crowd.buckets[b.value]
                      : 0;
                  const pct = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
                  return (
                    <button
                      key={b.value}
                      type="button"
                      className={`bucket-btn ${isSelected ? 'selected' : ''}`}
                      disabled={Boolean(existingForNext) || submitting}
                      onClick={() => onPredict(next.innings, next.over, b.value)}
                      aria-pressed={isSelected}
                    >
                      <strong style={{ fontSize: 14 }}>{b.label}</strong>
                      <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{b.hint}</span>
                      {totalVotes > 0 && (
                        <span style={{ fontSize: 11, color: '#38bdf8' }} className="tabular-nums">
                          {pct}% crowd
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {existingForNext && (
              <div
                style={{
                  marginTop: 10,
                  padding: '8px 10px',
                  borderRadius: 10,
                  background: 'rgba(16, 185, 129, 0.12)',
                  border: '1px solid rgba(16, 185, 129, 0.35)',
                  fontSize: 12,
                  color: '#6ee7b7',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <Lock size={13} />
                Locked in <strong>{existingForNext.bucket}</strong> for Inn {next.innings} Over {next.over}!
              </div>
            )}

            {errorMsg && (
              <div
                role="alert"
                style={{
                  marginTop: 8,
                  fontSize: 12,
                  color: '#fca5a5',
                  background: 'rgba(239,68,68,0.12)',
                  padding: '7px 10px',
                  borderRadius: 8,
                }}
              >
                {errorMsg}
              </div>
            )}
          </>
        ) : (
          <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)' }}>
            Final over in progress — next match cycle opens shortly!
          </p>
        )}

        {predictions.length > 0 && (
          <div style={{ marginTop: 12 }}>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 700, marginBottom: 6 }}>
              YOUR RECENT PREDICTIONS
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              {predictions.slice(0, 4).map((p) => (
                <div
                  key={p.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    fontSize: 12,
                    padding: '6px 9px',
                    borderRadius: 8,
                    background: 'var(--bg-input)',
                  }}
                >
                  <span>
                    Inn {p.innings} Ov {p.over}: <strong>{p.bucket}</strong>
                  </span>
                  {p.status === 'pending' ? (
                    <span style={{ color: '#fbbf24' }}>Pending</span>
                  ) : (
                    <span style={{ color: p.pointsAwarded > 0 ? '#34d399' : '#94a3b8' }} className="tabular-nums">
                      Actual {p.actualRuns} ({p.actualBucket}) • +{p.pointsAwarded} pts
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      <section className="card" aria-label="Live Prediction Leaderboard">
        <div className="card-header">
          <h2 className="card-title">
            <Award size={15} color="#fbbf24" />
            Live Leaderboard
          </h2>
          <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{leaderboard.length} fans</span>
        </div>

        {leaderboard.length === 0 ? (
          <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)' }}>
            No predictions yet — claim #1 spot by predicting the next over!
          </p>
        ) : (
          <table className="data-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Fan</th>
                <th className="num">Exact</th>
                <th className="num">Acc</th>
                <th className="num">Pts</th>
              </tr>
            </thead>
            <tbody>
              {leaderboard.slice(0, 10).map((entry) => (
                <tr key={entry.userId}>
                  <td className="tabular-nums" style={{ fontWeight: 700, color: entry.rank <= 3 ? '#fbbf24' : undefined }}>
                    {entry.rank}
                  </td>
                  <td>
                    <span style={{ fontWeight: user?.id === entry.userId ? 700 : 500 }}>
                      {entry.name}
                      {user?.id === entry.userId ? ' (You)' : ''}
                    </span>
                    {entry.streak >= 2 && (
                      <span style={{ marginLeft: 5, fontSize: 10, color: '#fb923c' }} title="Active scoring streak">
                        <Flame size={10} style={{ display: 'inline' }} /> {entry.streak}x
                      </span>
                    )}
                  </td>
                  <td className="num">{entry.exactHits}</td>
                  <td className="num">{entry.accuracy}%</td>
                  <td className="num" style={{ fontWeight: 800, color: '#34d399' }}>
                    {entry.points}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
