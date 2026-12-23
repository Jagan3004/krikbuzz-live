import { useState } from 'react';
import { FastForward, Pause, Play, RotateCcw, Shield, Zap } from 'lucide-react';

interface AdminPanelProps {
  autoSimulate: boolean;
  onSimulate: (body: Record<string, unknown>) => Promise<void>;
}

export function AdminPanel({ autoSimulate, onSimulate }: AdminPanelProps) {
  const [busy, setBusy] = useState(false);

  const runAction = async (body: Record<string, unknown>) => {
    setBusy(true);
    try {
      await onSimulate(body);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card" style={{ borderColor: 'rgba(56, 189, 248, 0.35)' }} aria-label="Admin Simulator Controls">
      <div className="card-header">
        <h2 className="card-title">
          <Shield size={15} color="#38bdf8" />
          Admin Match Director
        </h2>
        <span className="ai-badge">Admin Only</span>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        <button type="button" className="btn btn-sm btn-primary" disabled={busy} onClick={() => void runAction({})}>
          <Zap size={13} /> Next Ball
        </button>
        <button type="button" className="btn btn-sm" disabled={busy} onClick={() => void runAction({ runs: 4 })}>
          Force 4
        </button>
        <button type="button" className="btn btn-sm btn-emerald" disabled={busy} onClick={() => void runAction({ runs: 6 })}>
          Force 6
        </button>
        <button
          type="button"
          className="btn btn-sm btn-danger"
          disabled={busy}
          onClick={() => void runAction({ isWicket: true, wicketType: 'bowled' })}
        >
          Force Wicket
        </button>
        <button type="button" className="btn btn-sm" disabled={busy} onClick={() => void runAction({ action: 'over' })}>
          <FastForward size={13} /> Finish Over
        </button>
        <button
          type="button"
          className="btn btn-sm"
          disabled={busy}
          onClick={() => void runAction({ action: 'complete_innings' })}
        >
          End Innings (G2)
        </button>
        <button
          type="button"
          className="btn btn-sm"
          disabled={busy}
          onClick={() => void runAction({ action: autoSimulate ? 'pause' : 'resume' })}
        >
          {autoSimulate ? <Pause size={13} /> : <Play size={13} />}
          {autoSimulate ? 'Pause Auto' : 'Resume Auto'}
        </button>
        <button type="button" className="btn btn-sm" disabled={busy} onClick={() => void runAction({ action: 'reset' })}>
          <RotateCcw size={13} /> New Cycle
        </button>
      </div>
    </section>
  );
}
