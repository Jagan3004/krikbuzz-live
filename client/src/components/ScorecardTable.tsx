import { useState } from 'react';
import { ClipboardList, HardDriveDownload } from 'lucide-react';
import { MatchScorecard } from '../types';

interface ScorecardTableProps {
  scorecard: MatchScorecard | null;
  offlineMode: boolean;
}

export function ScorecardTable({ scorecard, offlineMode }: ScorecardTableProps) {
  const [selectedInnings, setSelectedInnings] = useState<1 | 2>(1);

  if (!scorecard) return null;
  const activeTab = selectedInnings === 2 && scorecard.innings2 ? scorecard.innings2 : scorecard.innings1;

  return (
    <section className="card" aria-label="Full Batting and Bowling Scorecard">
      <div className="card-header">
        <h2 className="card-title">
          <ClipboardList size={15} color="#38bdf8" />
          Full Scorecard
        </h2>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {offlineMode && (
            <span className="status-pill offline" style={{ padding: '2px 8px', fontSize: 10 }}>
              <HardDriveDownload size={11} /> Offline PWA Cache
            </span>
          )}
          <button
            type="button"
            className={`btn btn-sm ${activeTab.innings === 1 ? 'btn-primary' : ''}`}
            onClick={() => setSelectedInnings(1)}
          >
            {scorecard.innings1.battingShort} ({scorecard.innings1.runs}/{scorecard.innings1.wickets})
          </button>
          {scorecard.innings2 && (
            <button
              type="button"
              className={`btn btn-sm ${activeTab.innings === 2 ? 'btn-primary' : ''}`}
              onClick={() => setSelectedInnings(2)}
            >
              {scorecard.innings2.battingShort} ({scorecard.innings2.runs}/{scorecard.innings2.wickets})
            </button>
          )}
        </div>
      </div>

      <div style={{ overflowX: 'auto' }}>
        <table className="data-table">
          <thead>
            <tr>
              <th>Batter</th>
              <th className="num">R</th>
              <th className="num">B</th>
              <th className="num">4s</th>
              <th className="num">6s</th>
              <th className="num">SR</th>
            </tr>
          </thead>
          <tbody>
            {activeTab.batting.map((b) => (
              <tr key={b.playerId}>
                <td>
                  <div style={{ fontWeight: 600 }}>
                    {b.name}
                    {b.onStrike ? ' *' : ''}
                  </div>
                  <div style={{ fontSize: 10, color: b.isOut ? '#fca5a5' : '#34d399' }}>{b.dismissalText}</div>
                </td>
                <td className="num" style={{ fontWeight: 700 }}>
                  {b.runs}
                </td>
                <td className="num">{b.balls}</td>
                <td className="num">{b.fours}</td>
                <td className="num">{b.sixes}</td>
                <td className="num">{b.strikeRate.toFixed(1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div style={{ fontSize: 11, color: 'var(--text-secondary)', margin: '8px 0 12px' }} className="tabular-nums">
        Extras: <strong>{activeTab.extras.total}</strong> (wd {activeTab.extras.wides}, nb {activeTab.extras.noBalls}, b{' '}
        {activeTab.extras.byes}, lb {activeTab.extras.legByes})
      </div>

      <div style={{ overflowX: 'auto' }}>
        <table className="data-table">
          <thead>
            <tr>
              <th>Bowler</th>
              <th className="num">O</th>
              <th className="num">R</th>
              <th className="num">W</th>
              <th className="num">Econ</th>
            </tr>
          </thead>
          <tbody>
            {activeTab.bowling.map((bw) => (
              <tr key={bw.playerId}>
                <td style={{ fontWeight: 600 }}>
                  {bw.name}
                  {bw.isCurrentBowler ? ' •' : ''}
                </td>
                <td className="num">{bw.overs}</td>
                <td className="num">{bw.runsConceded}</td>
                <td className="num" style={{ fontWeight: 700, color: bw.wickets > 0 ? '#38bdf8' : undefined }}>
                  {bw.wickets}
                </td>
                <td className="num">{bw.economy.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {activeTab.fallOfWickets.length > 0 && (
        <div style={{ marginTop: 10, fontSize: 11, color: 'var(--text-secondary)' }}>
          <strong style={{ color: 'var(--text-muted)' }}>Fall of Wickets: </strong>
          {activeTab.fallOfWickets
            .map((f) => `${f.wicketNumber}-${f.score} (${f.batterName}, ${f.over})`)
            .join(' • ')}
        </div>
      )}
    </section>
  );
}
