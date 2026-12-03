// Sounds (PRD §3), synthesised with WebAudio so the app ships no audio files: a soft chime on raise
// hand, the bell ding on escalation, a short jingle when a task is done. All on by default; the
// mute button and the tray switch them all (settings.sounds, decided 2026-12-03).
type Sound = 'chime' | 'bell' | 'jingle';

let muted = false;
/** Mute also silences a sound that is already playing (its notes are scheduled up front). */
export function setMuted(on: boolean) {
  muted = on;
  if (master && ctx) {
    master.gain.cancelScheduledValues(ctx.currentTime);
    master.gain.setTargetAtTime(on ? 0 : 1, ctx.currentTime, 0.015); // ~50 ms fade: no click
  }
}
const VOLUME = 0.18;

let ctx: AudioContext | undefined;
/** Every note goes through this, so mute can cut sounds mid-play. */
let master: GainNode | undefined;
const audio = () => {
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 1;
    master.connect(ctx.destination);
  }
  return ctx;
};

/** One decaying sine partial. */
function tone(freq: number, start: number, dur: number, gain: number) {
  const a = audio();
  const osc = a.createOscillator();
  const g = a.createGain();
  osc.type = 'sine';
  osc.frequency.value = freq;
  const t0 = a.currentTime + start;
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(gain * VOLUME, t0 + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g).connect(master!);
  osc.start(t0);
  osc.stop(t0 + dur + 0.05);
}

const RECIPES: Record<Sound, () => void> = {
  // Service bell: bright inharmonic partials, long ring.
  bell: () => {
    for (const [ratio, gain] of [[1, 1], [2.76, 0.5], [5.4, 0.25], [8.93, 0.12]] as const) tone(1760 * ratio, 0, 1.4 / Math.sqrt(ratio), gain);
  },
  // Two soft notes, rising.
  chime: () => {
    tone(880, 0, 0.6, 0.6);
    tone(1318.5, 0.14, 0.8, 0.6);
  },
  // Quick major arpeggio.
  jingle: () => [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, i * 0.09, 0.35, 0.5)),
};

const last = new Map<Sound, number>();

/** Play a sound if it's enabled; repeats within 400 ms are dropped. Logged for the M4 check. */
export function play(sound: Sound) {
  if (muted) return;
  const now = performance.now();
  if (now - (last.get(sound) ?? -1e9) < 400) return;
  last.set(sound, now);
  try {
    RECIPES[sound]();
    console.info('[sound]', sound);
  } catch (err) {
    console.warn('[sound] failed:', String(err));
  }
}
