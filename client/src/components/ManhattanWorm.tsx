import { BarChart3 } from 'lucide-react';
import { MatchScorecard } from '../types';

interface ManhattanWormProps {
  scorecard: MatchScorecard | null;
}

export function ManhattanWorm({ scorecard }: ManhattanWormProps) {
  if (!scorecard) return null;
  const inn1Overs = scorecard.innings1.overSummaries;
  const inn2Overs = scorecard.innings2?.overSummaries ?? [];
  const totalOvers = Math.max(inn1Overs.length, inn2Overs.length, 1);
  const maxRunsInOver = Math.max(
    14,
    ...inn1Overs.map((o) => o.runs),
    ...inn2Overs.map((o) => o.runs)
  );

  if (inn1Overs.length === 0 && inn2Overs.length === 0) {
    return null;
  }

  const width = 460;
  const height = 115;
  const padX = 16;
  const padY = 14;
  const chartW = width - padX * 2;
  const chartH = height - padY * 2;
  const groupW = chartW / Math.max(totalOvers, 5);
  const barW = Math.max(4, Math.min(14, groupW * 0.36));

  return (
    <section className="card" aria-label="Manhattan runs per over chart">
      <div className="card-header" style={{ marginBottom: 6 }}>
        <h2 className="card-title">
          <BarChart3 size={15} color="#38bdf8" />
          Manhattan — Runs per Over
        </h2>
        <div style={{ display: 'flex', gap: 10, fontSize: 11, color: 'var(--text-secondary)' }}>
          <span>
            <span style={{ color: '#38bdf8' }}>■</span> {scorecard.innings1.battingShort}
          </span>
          {scorecard.innings2 && (
            <span>
              <span style={{ color: '#f97316' }}>■</span> {scorecard.innings2.battingShort}
            </span>
          )}
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: '100%', height: 'auto', display: 'block' }}
        role="img"
        aria-label="Bar chart showing runs scored in each over"
      >
        <line x1={padX} y1={padY + chartH} x2={width - padX} y2={padY + chartH} stroke="rgba(148,163,184,0.22)" />
        {Array.from({ length: totalOvers }).map((_, idx) => {
          const overNum = idx + 1;
          const o1 = inn1Overs.find((o) => o.over === overNum);
          const o2 = inn2Overs.find((o) => o.over === overNum);
          const xBase = padX + idx * groupW + groupW * 0.15;

          const h1 = o1 ? Math.max(2, (o1.runs / maxRunsInOver) * chartH) : 0;
          const h2 = o2 ? Math.max(2, (o2.runs / maxRunsInOver) * chartH) : 0;

          return (
            <g key={overNum}>
              {o1 && (
                <g>
                  <rect
                    x={xBase}
                    y={padY + chartH - h1}
                    width={barW}
                    height={h1}
                    rx={3}
                    fill="#38bdf8"
                    opacity={o1.completed ? 0.92 : 0.55}
                  />
                  {o1.wickets > 0 && (
                    <circle cx={xBase + barW / 2} cy={padY + chartH - h1 - 5} r={3} fill="#ef4444" />
                  )}
                </g>
              )}
              {o2 && (
                <g>
                  <rect
                    x={xBase + barW + 2}
                    y={padY + chartH - h2}
                    width={barW}
                    height={h2}
                    rx={3}
                    fill="#f97316"
                    opacity={o2.completed ? 0.92 : 0.55}
                  />
                  {o2.wickets > 0 && (
                    <circle cx={xBase + barW + 2 + barW / 2} cy={padY + chartH - h2 - 5} r={3} fill="#ef4444" />
                  )}
                </g>
              )}
              <text
                x={xBase + barW}
                y={height - 2}
                textAnchor="middle"
                fill="#64748b"
                fontSize="9"
              >
                {overNum}
              </text>
            </g>
          );
        })}
      </svg>
    </section>
  );
}
