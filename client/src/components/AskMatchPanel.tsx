import { FormEvent, useState } from 'react';
import { Bot, Mic, MicOff, Send, Volume2 } from 'lucide-react';

interface AskItem {
  id: string;
  question: string;
  answer: string;
  refused: boolean;
  source: string;
}

interface AskMatchPanelProps {
  onAsk: (question: string) => Promise<{ answer: string; grounded: boolean; refused: boolean; source: string }>;
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

const SUGGESTIONS = [
  'Who is the top scorer?',
  'Who took the most wickets?',
  'What is the current run rate?',
  'How many sixes and fours?',
  "What is Kohli's career ODI average?",
];

export function AskMatchPanel({ onAsk }: AskMatchPanelProps) {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const [speakReplies, setSpeakReplies] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<AskItem[]>([]);

  const speechApi =
    typeof window !== 'undefined'
      ? ((window as unknown as Record<string, unknown>).SpeechRecognition ||
          (window as unknown as Record<string, unknown>).webkitSpeechRecognition) as
          | (new () => SpeechRecognitionInstance)
          | undefined
      : undefined;

  const submitQuestion = async (qText: string) => {
    const trimmed = qText.trim();
    if (!trimmed || loading) return;
    setLoading(true);
    setError(null);
    try {
      const res = await onAsk(trimmed);
      setHistory((prev) => [
        {
          id: `${Date.now()}-${Math.random()}`,
          question: trimmed,
          answer: res.answer,
          refused: res.refused,
          source: res.source,
        },
        ...prev.slice(0, 7),
      ]);
      setQuestion('');

      if (speakReplies && typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(res.answer);
        utter.rate = 1.05;
        window.speechSynthesis.speak(utter);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to ask match');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submitQuestion(question);
  };

  const handleVoiceToggle = () => {
    if (!speechApi) {
      setError('Voice input requires Chrome, Edge, or Safari SpeechRecognition support.');
      return;
    }
    if (listening) {
      setListening(false);
      return;
    }
    const recognition = new speechApi();
    recognition.lang = 'en-IN';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    setListening(true);
    setError(null);

    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      setListening(false);
      if (transcript.trim()) {
        setQuestion(transcript);
        void submitQuestion(transcript);
      }
    };
    recognition.onerror = () => {
      setListening(false);
      setError('Could not capture voice audio. Check microphone permissions.');
    };
    recognition.onend = () => {
      setListening(false);
    };
    recognition.start();
  };

  return (
    <section className="card" aria-label="Ask the Match Grounded AI">
      <div className="card-header">
        <h2 className="card-title">
          <Bot size={15} color="#a78bfa" />
          Ask the Match
        </h2>
        <button
          type="button"
          className={`btn btn-sm ${speakReplies ? 'btn-emerald' : ''}`}
          onClick={() => setSpeakReplies((v) => !v)}
          title="Read answers aloud via speech synthesis"
          aria-pressed={speakReplies}
        >
          <Volume2 size={13} />
          <span>Voice Reply</span>
        </button>
      </div>

      <p style={{ margin: '0 0 8px', fontSize: 12, color: 'var(--text-secondary)' }}>
        Strictly grounded in stored ball-by-ball facts — never invents stats and refuses unavailable data.
      </p>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            type="button"
            className="btn btn-sm"
            style={{ fontSize: 11, padding: '4px 8px' }}
            onClick={() => void submitQuestion(s)}
            disabled={loading}
          >
            {s}
          </button>
        ))}
      </div>

      <form onSubmit={handleSubmit} style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
        <label htmlFor="ask-match-input" className="sr-only">
          Ask a question about the match
        </label>
        <input
          id="ask-match-input"
          className="input"
          type="text"
          placeholder={listening ? 'Listening… speak your cricket question' : 'Ask e.g. "Who is the top scorer?"'}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
        />
        <button
          type="button"
          className={`btn ${listening ? 'btn-danger' : ''}`}
          onClick={handleVoiceToggle}
          title={speechApi ? 'Voice Ask the Match' : 'Voice recognition unavailable in this browser'}
          aria-label="Voice Ask the Match"
        >
          {listening ? <MicOff size={15} /> : <Mic size={15} />}
        </button>
        <button type="submit" className="btn btn-primary" disabled={loading || !question.trim()} aria-label="Submit question">
          <Send size={14} />
        </button>
      </form>

      {error && (
        <div role="alert" style={{ fontSize: 12, color: '#fca5a5', marginBottom: 8 }}>
          {error}
        </div>
      )}

      {loading && <div className="skeleton" style={{ height: 48, marginBottom: 8 }} />}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 220, overflowY: 'auto' }}>
        {history.map((item) => (
          <div
            key={item.id}
            style={{
              padding: '9px 11px',
              borderRadius: 10,
              background: 'var(--bg-input)',
              border: `1px solid ${item.refused ? 'rgba(245, 158, 11, 0.35)' : 'rgba(167, 139, 250, 0.3)'}`,
              fontSize: 12,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, marginBottom: 4 }}>
              <strong style={{ color: '#cbd5e1' }}>Q: {item.question}</strong>
              <span className="ai-badge">{item.refused ? 'Guardrail Refusal' : 'Verified Fact'}</span>
            </div>
            <div style={{ color: 'var(--text-primary)', lineHeight: 1.45 }}>{item.answer}</div>
          </div>
        ))}
      </div>
    </section>
  );
}
