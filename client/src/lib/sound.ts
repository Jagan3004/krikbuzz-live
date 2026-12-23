let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) audioCtx = new Ctx();
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => undefined);
  }
  return audioCtx;
}

export function playCricketSound(kind: 'wicket' | 'six' | 'four'): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const playTone = (freq: number, startOffset: number, duration: number, type: OscillatorType, gainVal: number) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now + startOffset);
    gain.gain.setValueAtTime(gainVal, now + startOffset);
    gain.gain.exponentialRampToValueAtTime(0.001, now + startOffset + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + startOffset);
    osc.stop(now + startOffset + duration);
  };

  if (kind === 'wicket') {
    playTone(580, 0, 0.14, 'triangle', 0.12);
    playTone(420, 0.12, 0.24, 'sawtooth', 0.1);
  } else if (kind === 'six') {
    playTone(523.25, 0, 0.12, 'sine', 0.08);
    playTone(659.25, 0.1, 0.12, 'sine', 0.08);
    playTone(783.99, 0.2, 0.22, 'sine', 0.09);
  } else {
    playTone(587.33, 0, 0.12, 'sine', 0.06);
  }
}
