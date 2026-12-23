import { FormEvent, useState } from 'react';
import { X } from 'lucide-react';

interface AuthModalProps {
  onClose: () => void;
  onLogin: (email: string, password: string) => Promise<void>;
  onSignup: (email: string, password: string, name: string) => Promise<void>;
}

export function AuthModal({ onClose, onLogin, onSignup }: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      if (mode === 'login') {
        await onLogin(email, password);
      } else {
        await onSignup(email, password, name);
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  const quickFill = (role: 'fan' | 'admin') => {
    setMode('login');
    setError(null);
    if (role === 'admin') {
      setEmail('admin@krikbuzz.live');
      setPassword('Admin@1234');
    } else {
      setEmail('fan@krikbuzz.live');
      setPassword('Fan@1234');
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="auth-modal-title">
      <div className="modal-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <h2 id="auth-modal-title" style={{ margin: 0, fontSize: 18 }}>
            {mode === 'login' ? 'Sign in to Krikbuzz Live' : 'Create Fan Account'}
          </h2>
          <button type="button" className="btn btn-sm" onClick={onClose} aria-label="Close dialog">
            <X size={15} />
          </button>
        </div>

        <div style={{ display: 'flex', gap: 6, marginBottom: 14 }}>
          <button
            type="button"
            className={`btn btn-sm ${mode === 'login' ? 'btn-primary' : ''}`}
            style={{ flex: 1 }}
            onClick={() => {
              setMode('login');
              setError(null);
            }}
          >
            Login
          </button>
          <button
            type="button"
            className={`btn btn-sm ${mode === 'signup' ? 'btn-primary' : ''}`}
            style={{ flex: 1 }}
            onClick={() => {
              setMode('signup');
              setError(null);
            }}
          >
            Sign Up
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {mode === 'signup' && (
            <div>
              <label htmlFor="auth-name" style={{ display: 'block', fontSize: 12, marginBottom: 4, color: 'var(--text-secondary)' }}>
                Display Name
              </label>
              <input
                id="auth-name"
                className="input"
                type="text"
                required
                minLength={2}
                placeholder="e.g. Aarav"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
          )}

          <div>
            <label htmlFor="auth-email" style={{ display: 'block', fontSize: 12, marginBottom: 4, color: 'var(--text-secondary)' }}>
              Email
            </label>
            <input
              id="auth-email"
              className="input"
              type="email"
              required
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>

          <div>
            <label htmlFor="auth-password" style={{ display: 'block', fontSize: 12, marginBottom: 4, color: 'var(--text-secondary)' }}>
              Password
            </label>
            <input
              id="auth-password"
              className="input"
              type="password"
              required
              minLength={6}
              placeholder="Minimum 6 characters"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          {error && (
            <div
              role="alert"
              style={{
                padding: '8px 10px',
                borderRadius: 8,
                background: 'rgba(239,68,68,0.14)',
                color: '#fecaca',
                fontSize: 12,
              }}
            >
              {error}
            </div>
          )}

          <button type="submit" className="btn btn-primary" disabled={loading} style={{ marginTop: 4 }}>
            {loading ? 'Please wait…' : mode === 'login' ? 'Sign In' : 'Create Fan Account'}
          </button>
        </form>

        <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--border-subtle)' }}>
          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 6 }}>QUICK DEMO CREDENTIALS</div>
          <div style={{ display: 'flex', gap: 6 }}>
            <button type="button" className="btn btn-sm" style={{ flex: 1 }} onClick={() => quickFill('fan')}>
              Fill Demo Fan
            </button>
            <button type="button" className="btn btn-sm" style={{ flex: 1 }} onClick={() => quickFill('admin')}>
              Fill Demo Admin
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
