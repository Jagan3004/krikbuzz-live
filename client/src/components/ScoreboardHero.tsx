import { Flame, Target } from 'lucide-react';
import { MatchScorecard } from '../types';

interface ScoreboardHeroProps {
  scorecard: MatchScorecard | null;
  loading: boolean;
}

export function ScoreboardHero({ scorecard, loading }: ScoreboardHeroProps) {
  if (loading || !scorecard) {
    return (
      <section className="card hero-card" aria-label="Live scoreboard loading">
        <div className="skeleton" style={{ width: '45%', height: 22, marginBottom: 12 }} />
        <div className="skeleton" style={{ width: '65%', height: 40, marginBottom: 14 }} />
        <div className="skeleton" style={{ width: '100%', height: 54 }} />
      </section>
    );
  }

  const activeInn =
    scorecard.currentInnings === 2 && scorecard.innings2 ? scorecard.innings2 : scorecard.innings1;

  return (
    <section className="card hero-card" aria-label="Live cricket scoreboard">
      <div className="sr-only" aria-live="polite">
        {`${activeInn.battingTeam} ${activeInn.runs} for ${activeInn.wickets} in ${activeInn.overs} overs`}
      </div>

      <div className="hero-top">
        <div>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginBottom: 6 }}>
            <span className="team-tag">
              {activeInn.battingShort} BATTING • INNINGS {activeInn.innings}
            </span>
            <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              {scorecard.title} • {scorecard.venue} • Match #{scorecard.cycle}
            </span>
          </div>

          <div className="score-main">
            <span className="score-figure tabular-nums">
              {activeInn.runs}/{activeInn.wickets}
            </span>
            <span className="score-overs tabular-nums">
              ({activeInn.overs} / {scorecard.maxOvers} ov)
            </span>
            {scorecard.innings2 && (
              <span style={{ fontSize: 13, color: 'var(--text-secondary)' }} className="tabular-nums">
                {scorecard.innings1.battingShort}: {scorecard.innings1.runs}/{scorecard.innings1.wickets} (
                {scorecard.innings1.overs})
              </span>
            )}
          </div>
        </div>

        <div className="hero-metrics">
          <div className="metric-chip">
            <span style={{ color: 'var(--text-muted)' }}>CRR</span>
            <strong className="tabular-nums">{activeInn.runRate.toFixed(2)}</strong>
          </div>
          {scorecard.target !== null && (
            <>
              <div className="metric-chip">
                <span style={{ color: 'var(--text-muted)' }}>TARGET</span>
                <strong className="tabular-nums">{scorecard.target}</strong>
              </div>
              <div className="metric-chip">
                <span style={{ color: 'var(--text-muted)' }}>RRR</span>
                <strong className="tabular-nums" style={{ color: 'var(--match-accent)' }}>
                  {(scorecard.requiredRunRate ?? 0).toFixed(2)}
                </strong>
              </div>
            </>
          )}
          <div className="metric-chip">
            <span style={{ color: 'var(--text-muted)' }}>SEQ</span>
            <strong className="tabular-nums">#{scorecard.lastSeq}</strong>
          </div>
        </div>
      </div>

      {scorecard.resultText ? (
        <div
          style={{
            marginTop: 10,
            padding: '8px 12px',
            borderRadius: 10,
            background: 'rgba(16, 185, 129, 0.14)',
            border: '1px solid rgba(16, 185, 129, 0.35)',
            color: '#6ee7b7',
            fontSize: 13,
            fontWeight: 700,
          }}
        >
          {scorecard.resultText} — Next match cycle starts on the upcoming delivery!
        </div>
      ) : scorecard.target !== null && scorecard.runsNeeded !== null && scorecard.ballsRemaining !== null ? (
        <div
          style={{
            marginTop: 10,
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            fontSize: 13,
            color: 'var(--match-accent)',
            fontWeight: 600,
          }}
        >
          <Target size={15} />
          <span className="tabular-nums">
            {activeInn.battingTeam} need {scorecard.runsNeeded} runs from {scorecard.ballsRemaining} balls
          </span>
        </div>
      ) : null}

      <div className="crease-grid">
        <div className="crease-box">
          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 4, fontWeight: 700 }}>
            AT THE CREASE • P&apos;SHIP {activeInn.currentPartnership.runs}({activeInn.currentPartnership.balls})
          </div>
          {activeInn.striker && (
            <div className="batter-row">
              <span>
                <strong>{activeInn.striker.name}</strong> <span style={{ color: '#10b981' }}>*</span>
              </span>
              <span className="tabular-nums">
                <strong>{activeInn.striker.runs}</strong>({activeInn.striker.balls}){' '}
                <span style={{ color: 'var(--text-muted)', fontSize: 11 }}>
                  {activeInn.striker.fours}×4 {activeInn.striker.sixes}×6
                </span>
              </span>
            </div>
          )}
          {activeInn.nonStriker && (
            <div className="batter-row" style={{ color: 'var(--text-secondary)' }}>
              <span>{activeInn.nonStriker.name}</span>
              <span className="tabular-nums">
                <strong>{activeInn.nonStriker.runs}</strong>({activeInn.nonStriker.balls}){' '}
                <span style={{ color: 'var(--text-muted)', fontSize: 11 }}>
                  {activeInn.nonStriker.fours}×4 {activeInn.nonStriker.sixes}×6
                </span>
              </span>
            </div>
          )}
        </div>

        <div className="crease-box">
          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 4, fontWeight: 700 }}>
            BOWLING
          </div>
          {activeInn.currentBowler ? (
            <div className="batter-row">
              <span>
                <strong>{activeInn.currentBowler.name}</strong>
              </span>
              <span className="tabular-nums">
                {activeInn.currentBowler.wickets}-{activeInn.currentBowler.runsConceded} ({activeInn.currentBowler.overs})
              </span>
            </div>
          ) : (
            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Waiting for first delivery</div>
          )}
          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 3 }} className="tabular-nums">
            Extras: {activeInn.extras.total} • 4s: {activeInn.fours} • 6s: {activeInn.sixes}
          </div>
        </div>

        <div className="crease-box">
          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 6, fontWeight: 700 }}>
            THIS OVER
          </div>
          <div className="over-pills-row">
            {activeInn.thisOverPills.length === 0 ? (
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Over about to start…</span>
            ) : (
              activeInn.thisOverPills.map((p, idx) => (
                <span key={idx} className={`ball-pill ${p.kind}`}>
                  {p.label}
                </span>
              ))
            )}
          </div>
        </div>
      </div>

      <div className="win-prob-bar" aria-label="Live Win Probability">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            fontSize: 11,
            color: 'var(--text-secondary)',
            marginBottom: 4,
          }}
          className="tabular-nums"
        >
          <span>
            <Flame size={11} style={{ display: 'inline', verticalAlign: '-1px', marginRight: 3 }} />
            {scorecard.innings1.battingShort} {scorecard.winProbability.teamA}%
          </span>
          <span style={{ color: 'var(--text-muted)' }}>Win Probability</span>
          <span>
            {scorecard.innings1.bowlingShort} {scorecard.winProbability.teamB}%
          </span>
        </div>
        <div className="win-prob-track">
          <div
            style={{
              width: `${scorecard.winProbability.teamA}%`,
              background: 'linear-gradient(90deg, #0ea5e9, #38bdf8)',
              transition: 'width 0.4s ease',
            }}
          />
          <div
            style={{
              width: `${scorecard.winProbability.teamB}%`,
              background: 'linear-gradient(90deg, #f97316, #ef4444)',
              transition: 'width 0.4s ease',
            }}
          />
        </div>
      </div>
    </section>
  );
}
