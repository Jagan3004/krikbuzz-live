import { FormEvent, useEffect, useRef, useState } from 'react';
import { MessageSquare, Send, ShieldAlert } from 'lucide-react';
import { ChatMessageRecord, UserPublic } from '../types';

interface FanChatPanelProps {
  messages: ChatMessageRecord[];
  user: UserPublic | null;
  sending: boolean;
  errorMsg: string | null;
  onSend: (text: string) => Promise<boolean>;
  onOpenAuth: () => void;
}

export function FanChatPanel({
  messages,
  user,
  sending,
  errorMsg,
  onSend,
  onOpenAuth,
}: FanChatPanelProps) {
  const [text, setText] = useState('');
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages.length]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    const ok = await onSend(trimmed);
    if (ok) setText('');
  };

  return (
    <section className="card" aria-label="Live Fan Chat">
      <div className="card-header">
        <h2 className="card-title">
          <MessageSquare size={15} color="#38bdf8" />
          Fan Chat
        </h2>
        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>5 msgs / 10s • AI Moderated</span>
      </div>

      <div
        ref={listRef}
        className="scroll-pane"
        style={{ maxHeight: 240, minHeight: 140, marginBottom: 10 }}
        aria-live="polite"
      >
        {messages.length === 0 ? (
          <p style={{ margin: 0, fontSize: 12, color: 'var(--text-secondary)' }}>
            No messages yet. Start cheering for your team!
          </p>
        ) : (
          messages.map((m) => (
            <div
              key={m.id}
              style={{
                padding: '7px 10px',
                borderRadius: 10,
                background: 'var(--bg-input)',
                border: '1px solid var(--border-subtle)',
                fontSize: 12,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 2 }}>
                <span style={{ fontWeight: 700, color: m.userRole === 'admin' ? '#38bdf8' : '#e2e8f0' }}>
                  {m.userName}
                  {m.userRole === 'admin' ? ' [ADMIN]' : ''}
                </span>
                <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                  {new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                </span>
              </div>
              <div style={{ color: 'var(--text-primary)', lineHeight: 1.4 }}>{m.text}</div>
            </div>
          ))
        )}
      </div>

      {errorMsg && (
        <div
          role="alert"
          style={{
            marginBottom: 8,
            padding: '7px 10px',
            borderRadius: 8,
            background: 'rgba(239, 68, 68, 0.14)',
            border: '1px solid rgba(239, 68, 68, 0.4)',
            color: '#fecaca',
            fontSize: 12,
            display: 'flex',
            alignItems: 'center',
            gap: 6,
          }}
        >
          <ShieldAlert size={14} />
          <span>{errorMsg}</span>
        </div>
      )}

      {user ? (
        <form onSubmit={handleSubmit} style={{ display: 'flex', gap: 6 }}>
          <label htmlFor="fan-chat-input" className="sr-only">
            Fan chat message
          </label>
          <input
            id="fan-chat-input"
            className="input"
            type="text"
            maxLength={500}
            placeholder="Cheer the shot or react to the wicket…"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <button type="submit" className="btn btn-primary" disabled={sending || !text.trim()} aria-label="Send message">
            <Send size={14} />
          </button>
        </form>
      ) : (
        <button type="button" className="btn" style={{ width: '100%' }} onClick={onOpenAuth}>
          Sign in to join Fan Chat
        </button>
      )}
    </section>
  );
}
