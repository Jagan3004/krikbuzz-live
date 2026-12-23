import { useEffect, useState } from 'react';
import { Calendar, Globe, RefreshCw, Tv, X } from 'lucide-react';
import { api } from '../lib/api';
import { UserPublic } from '../types';

interface ExternalMatch {
  id: string;
  name: string;
  series?: string;
  matchType: string;
  status: string;
  venue?: string;
  dateTimeGMT: string;
  ms: 'live' | 'fixture' | 'result' | 'unknown';
  teams: [string, string];
  shortNames: [string, string];
  logos: [string | null, string | null];
  scoreText: [string, string];
}

interface RealMatchesPanelProps {
  user: UserPublic | null;
  onImportedMatch: (localMatchId: string) => Promise<void>;
}

export function RealMatchesPanel({ user, onImportedMatch }: RealMatchesPanelProps) {
  const [enabled, setEnabled] = useState(false);
  const [matches, setMatches] = useState<ExternalMatch[]>([]);
  const [quota, setQuota] = useState<{ hitsToday?: number; hitsLimit?: number } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'live' | 'fixture' | 'result'>('all');
  const [selectedScorecard, setSelectedScorecard] = useState<{
    id: string;
    name: string;
    status: string;
    venue: string;
    score: Array<{ inning: string; r: number; w: number; o: number }>;
    scorecard?: Array<{
      inning: string;
      batting: Array<{ batsman: { name: string }; r: number; b: number; '4s': number; '6s': number; 'dismissal-text'?: string }>;
      bowling: Array<{ bowler: { name: string }; o: number; r: number; w: number; eco: number }>;
    }>;
  } | null>(null);
  const [importingId, setImportingId] = useState<string | null>(null);

  const loadFeed = async (refresh = false) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getExternalMatches(refresh);
      setEnabled(res.enabled);
      setMatches(res.matches);
      setQuota(res.quota);
      if (res.error) setError(res.error);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch CricAPI feed');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadFeed(false);
  }, []);

  if (!enabled && !loading) {
    return null;
  }

  const filtered = matches.filter((m) => (filter === 'all' ? true : m.ms === filter)).slice(0, 18);

  const handleOpenScorecard = async (id: string) => {
    setError(null);
    try {
      const res = await api.getExternalScorecard(id);
      setSelectedScorecard(res.scorecard);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Scorecard not available yet');
    }
  };

  const handleImport = async (id: string) => {
    const token = localStorage.getItem('krikbuzz_token');
    if (!token) return;
    setImportingId(id);
    setError(null);
    try {
      const res = await api.importExternalMatch(id, token);
      await onImportedMatch(res.match.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to import match');
    } finally {
      setImportingId(null);
    }
  };

  return (
    <section className="card" style={{ marginTop: 14 }} aria-label="Real-world Today Matches from CricAPI">
      <div className="card-header">
        <h2 className="card-title">
          <Globe size={15} color="#10b981" />
          Today&apos;s Real Matches (CricAPI Live Feed)
        </h2>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {quota?.hitsLimit && (
            <span style={{ fontSize: 11, color: 'var(--text-muted)' }} className="tabular-nums">
              Quota: {quota.hitsToday ?? 0}/{quota.hitsLimit}
            </span>
          )}
          <button
            type="button"
            className="btn btn-sm"
            disabled={loading}
            onClick={() => void loadFeed(true)}
            title="Refresh live matches (cached 60s automatically to protect quota)"
          >
            <RefreshCw size={13} /> Refresh
          </button>
        </div>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
        {(['all', 'live', 'fixture', 'result'] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            className={`btn btn-sm ${filter === tab ? 'btn-primary' : ''}`}
            onClick={() => setFilter(tab)}
          >
            {tab === 'all' ? `All (${matches.length})` : tab === 'live' ? 'Live' : tab === 'fixture' ? 'Upcoming Today' : 'Results'}
          </button>
        ))}
      </div>

      {error && (
        <div style={{ fontSize: 12, color: '#fca5a5', marginBottom: 8 }}>{error}</div>
      )}

      {loading && matches.length === 0 ? (
        <div className="skeleton" style={{ height: 76 }} />
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
            gap: 10,
          }}
        >
          {filtered.map((m) => (
            <article
              key={m.id}
              style={{
                padding: 10,
                borderRadius: 12,
                background: 'var(--bg-input)',
                border: `1px solid ${m.ms === 'live' ? 'rgba(16, 185, 129, 0.45)' : 'var(--border-subtle)'}`,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <span
                    style={{
                      fontSize: 10,
                      fontWeight: 700,
                      padding: '2px 6px',
                      borderRadius: 6,
                      background:
                        m.ms === 'live'
                          ? 'rgba(16,185,129,0.2)'
                          : m.ms === 'fixture'
                          ? 'rgba(56,189,248,0.16)'
                          : 'rgba(148,163,184,0.15)',
                      color: m.ms === 'live' ? '#34d399' : m.ms === 'fixture' ? '#7dd3fc' : '#cbd5e1',
                    }}
                  >
                    {m.ms.toUpperCase()} • {m.matchType}
                  </span>
                  <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                    <Calendar size={10} style={{ display: 'inline', marginRight: 3 }} />
                    {m.dateTimeGMT ? new Date(`${m.dateTimeGMT}Z`).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''}
                  </span>
                </div>

                <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 4 }}>
                  {m.shortNames[0]} vs {m.shortNames[1]}
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginBottom: 4 }}>
                  {m.series || m.name}
                </div>
                {(m.scoreText[0] || m.scoreText[1]) && (
                  <div style={{ fontSize: 12, fontWeight: 600, color: '#e2e8f0' }} className="tabular-nums">
                    {m.shortNames[0]}: {m.scoreText[0] || '—'} • {m.shortNames[1]}: {m.scoreText[1] || '—'}
                  </div>
                )}
                <div style={{ fontSize: 11, color: '#fbbf24', marginTop: 3 }}>{m.status}</div>
              </div>

              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ flex: 1 }}
                  onClick={() => void handleOpenScorecard(m.id)}
                >
                  <Tv size={12} /> Scorecard
                </button>
                {user?.role === 'admin' && (
                  <button
                    type="button"
                    className="btn btn-sm btn-emerald"
                    disabled={importingId === m.id}
                    onClick={() => void handleImport(m.id)}
                  >
                    {importingId === m.id ? 'Syncing…' : 'Track Live'}
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {selectedScorecard && (
        <div
          style={{
            marginTop: 12,
            padding: 12,
            borderRadius: 12,
            background: 'var(--bg-card-elevated)',
            border: '1px solid var(--border-strong)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <div>
              <strong>{selectedScorecard.name}</strong>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                {selectedScorecard.venue} • {selectedScorecard.status}
              </div>
            </div>
            <button type="button" className="btn btn-sm" onClick={() => setSelectedScorecard(null)} aria-label="Close scorecard">
              <X size={14} />
            </button>
          </div>
          {selectedScorecard.scorecard?.map((inn, i) => (
            <div key={i} style={{ marginTop: 8 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: '#38bdf8', marginBottom: 4 }}>{inn.inning}</div>
              <div style={{ overflowX: 'auto' }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Batter</th>
                      <th className="num">R</th>
                      <th className="num">B</th>
                      <th className="num">4s</th>
                      <th className="num">6s</th>
                    </tr>
                  </thead>
                  <tbody>
                    {inn.batting.slice(0, 7).map((b, bi) => (
                      <tr key={bi}>
                        <td>
                          {b.batsman.name}{' '}
                          <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>{b['dismissal-text'] || ''}</span>
                        </td>
                        <td className="num">{b.r}</td>
                        <td className="num">{b.b}</td>
                        <td className="num">{b['4s']}</td>
                        <td className="num">{b['6s']}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
