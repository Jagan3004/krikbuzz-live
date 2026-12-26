import { Sparkles, Trophy } from 'lucide-react';
import { BallEvent, InningsSummaryRecord } from '../types';

interface CommentaryFeedProps {
  balls: BallEvent[];
  summaries: InningsSummaryRecord[];
  loading: boolean;
}

function getBadgeForBall(b: BallEvent): { label: string; cls: string } {
  if (b.isWicket) return { label: 'W', cls: 'wicket' };
  if (b.extraType === 'WD') return { label: 'WD', cls: 'extra' };
  if (b.extraType === 'NB') return { label: 'NB', cls: 'extra' };
  if (b.extraType === 'B' || b.extraType === 'LB') return { label: `${b.totalRuns}${b.extraType}`, cls: 'extra' };
  if (b.runsOffBat === 6) return { label: '6', cls: 'six' };
  if (b.runsOffBat === 4) return { label: '4', cls: 'four' };
  if (b.runsOffBat === 0) return { label: '0', cls: 'dot' };
  return { label: String(b.runsOffBat), cls: 'run' };
}

export function CommentaryFeed({ balls, summaries, loading }: CommentaryFeedProps) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {summaries.length > 0 && (
        <section className="card" aria-label="AI Innings Summary Highlights">
          <div className="card-header">
            <h2 className="card-title">
              <Trophy size={15} color="#fbbf24" />
              AI Innings Summary
            </h2>
            <span className="ai-badge">3 Highlights</span>
          </div>
          {summaries.map((sum) => (
            <div
              key={sum.id}
              style={{
                padding: 10,
                borderRadius: 12,
                background: 'rgba(245, 158, 11, 0.08)',
                border: '1px solid rgba(245, 158, 11, 0.28)',
                marginBottom: 8,
              }}
            >
              <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--match-accent)', marginBottom: 6 }}>
                Innings {sum.innings}: {sum.battingTeam} {sum.totalRuns}/{sum.totalWickets} ({sum.oversStr} ov)
              </div>
              <p style={{ margin: '0 0 8px', fontSize: 13, color: 'var(--text-primary)' }}>{sum.summaryText}</p>
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12, color: 'var(--text-secondary)' }}>
                {sum.highlights.map((h, i) => (
                  <li key={i} style={{ marginBottom: 3 }}>
                    {h}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      )}

      <section className="card" aria-label="Live Ball-by-Ball Commentary">
        <div className="card-header">
          <h2 className="card-title">
            <Sparkles size={15} color="#a78bfa" />
            Ball-by-Ball Commentary
          </h2>
          <span style={{ fontSize: 11, color: 'var(--text-muted)' }} className="tabular-nums">
            {balls.length} deliveries shown
          </span>
        </div>

        {loading ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div className="skeleton" style={{ height: 52 }} />
            <div className="skeleton" style={{ height: 52 }} />
            <div className="skeleton" style={{ height: 52 }} />
          </div>
        ) : balls.length === 0 ? (
          <p style={{ color: 'var(--text-secondary)', fontSize: 13, margin: 0 }}>
            Waiting for the first delivery of this match cycle…
          </p>
        ) : (
          <div className="scroll-pane">
            {balls.map((b) => {
              const badge = getBadgeForBall(b);
              const isBoundary = !b.isWicket && (b.runsOffBat === 4 || b.runsOffBat === 6);
              return (
                <article
                  key={`${b.matchId}-${b.seq}`}
                  className={`ball-item ${b.isWicket ? 'is-wicket' : isBoundary ? 'is-boundary' : ''}`}
                >
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
                    <span className={`ball-pill ${badge.cls}`}>{badge.label}</span>
                    <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)' }} className="tabular-nums">
                      {b.oversStr}
                    </span>
                  </div>

                  <div>
                    <div
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 6,
                        marginBottom: 4,
                      }}
                    >
                      <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)' }}>
                        Inn {b.innings} • {b.bowlerName} to {b.strikerName}
                      </span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span className="ai-badge">
                          {b.commentarySource === 'ai' ? 'AI' : 'Grounded'}
                        </span>
                        <span style={{ fontSize: 11, color: 'var(--text-muted)' }} className="tabular-nums">
                          seq #{b.seq}
                        </span>
                      </div>
                    </div>
                    <p style={{ margin: 0, fontSize: 13, lineHeight: 1.45, color: 'var(--text-primary)' }}>
                      {b.commentary}
                    </p>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
