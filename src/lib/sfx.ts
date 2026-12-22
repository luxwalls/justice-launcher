/**
 * Small synthesized UI sounds (Web Audio API). No audio files are bundled.
 * Every sound is quiet and short, so clicks feel crisp and premium.
 */

let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    if (!ctx) {
      const AC =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

interface ToneOpts {
  from: number;
  to?: number;
  type?: OscillatorType;
  dur: number;
  gain: number;
  at?: number;
}

function tone(ac: AudioContext, o: ToneOpts) {
  const t0 = ac.currentTime + (o.at ?? 0);
  const osc = ac.createOscillator();
  const g = ac.createGain();
  osc.type = o.type ?? 'sine';
  osc.frequency.setValueAtTime(o.from, t0);
  if (o.to && o.to !== o.from) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.to), t0 + o.dur);
  }
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, o.gain), t0 + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + o.dur);
  osc.connect(g);
  g.connect(ac.destination);
  osc.start(t0);
  osc.stop(t0 + o.dur + 0.03);
}

interface NoiseOpts {
  dur: number;
  gain: number;
  at?: number;
  hp?: number;
}

function noise(ac: AudioContext, o: NoiseOpts) {
  const len = Math.max(1, Math.floor(ac.sampleRate * o.dur));
  const buf = ac.createBuffer(1, len, ac.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) {
    d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.2);
  }
  const src = ac.createBufferSource();
  src.buffer = buf;
  const f = ac.createBiquadFilter();
  f.type = 'highpass';
  f.frequency.value = o.hp ?? 2500;
  const g = ac.createGain();
  g.gain.value = o.gain;
  src.connect(f);
  f.connect(g);
  g.connect(ac.destination);
  src.start(ac.currentTime + (o.at ?? 0));
}

/** Soft glassy tick for normal buttons. */
export function sfxClick() {
  const ac = audio();
  if (!ac) return;
  try {
    tone(ac, { from: 1850, to: 1250, type: 'sine', dur: 0.05, gain: 0.055 });
    tone(ac, { from: 2750, to: 2300, type: 'sine', dur: 0.035, gain: 0.02, at: 0.004 });
    noise(ac, { dur: 0.022, gain: 0.032, hp: 3200 });
  } catch {
    /* ignore audio errors */
  }
}

/** Slightly brighter tick for tabs, chips and window controls. */
export function sfxTab() {
  const ac = audio();
  if (!ac) return;
  try {
    tone(ac, { from: 1150, to: 960, type: 'triangle', dur: 0.055, gain: 0.04 });
    tone(ac, { from: 2300, to: 2000, type: 'sine', dur: 0.04, gain: 0.018, at: 0.005 });
    noise(ac, { dur: 0.018, gain: 0.024, hp: 3600 });
  } catch {
    /* ignore audio errors */
  }
}

/** Deeper thunk plus a short sparkle for the main action buttons. */
export function sfxPrimary() {
  const ac = audio();
  if (!ac) return;
  try {
    tone(ac, { from: 620, to: 250, type: 'sine', dur: 0.16, gain: 0.085 });
    tone(ac, { from: 130, to: 95, type: 'sine', dur: 0.14, gain: 0.085 });
    tone(ac, { from: 1320, type: 'sine', dur: 0.24, gain: 0.028, at: 0.03 });
    tone(ac, { from: 1980, type: 'sine', dur: 0.26, gain: 0.02, at: 0.07 });
    noise(ac, { dur: 0.03, gain: 0.03, hp: 4200 });
  } catch {
    /* ignore audio errors */
  }
}

/** Rising three-note chime for finished jobs. */
export function sfxSuccess() {
  const ac = audio();
  if (!ac) return;
  try {
    tone(ac, { from: 659.25, type: 'sine', dur: 0.5, gain: 0.032 });
    tone(ac, { from: 987.77, type: 'sine', dur: 0.5, gain: 0.03, at: 0.09 });
    tone(ac, { from: 1318.51, type: 'sine', dur: 0.7, gain: 0.03, at: 0.18 });
    tone(ac, { from: 2637.02, type: 'sine', dur: 0.4, gain: 0.012, at: 0.24 });
  } catch {
    /* ignore audio errors */
  }
}

/** Low falling tone for errors. */
export function sfxError() {
  const ac = audio();
  if (!ac) return;
  try {
    tone(ac, { from: 196, to: 98, type: 'triangle', dur: 0.3, gain: 0.05 });
    tone(ac, { from: 98, to: 62, type: 'sine', dur: 0.34, gain: 0.06, at: 0.02 });
  } catch {
    /* ignore audio errors */
  }
}
