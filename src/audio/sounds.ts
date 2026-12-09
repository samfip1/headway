// The sound set (SOUND-001, SOUND-002, design spec §12). Every sound is a short-lived Web Audio graph built from
// oscillators, noise and gain envelopes; each node is disconnected when its source ends. The board in front of them
// turns a frame's SimEvents into sounds, plays each sound at most once per RATE_MS, groups deliveries, and lets at most
// ARRIVALS_PER_S train arrivals through a second, only for trains on screen, panned to where they are.
import type { Command, Id, SimEvent, Symbol, World } from '@/sim/types';

export type Sound =
  | 'press'
  | 'hover'
  | 'station'
  | 'delivered'
  | 'line'
  | 'invalid'
  | 'crowd'
  | 'arrival'
  | 'swell'
  | 'gameOver';
/** Sounds that carry a moment, and so play over the rest while it ducks (engine.ts). */
export const LEADS: readonly Sound[] = ['swell', 'gameOver'];
/** Train arrivals heard in any one second, at most. */
export const ARRIVALS_PER_S = 4;
/** Pitch of the week-end swell, and the higher one when the pick is made. */
export const SWELL = { week: 1, upgrade: 1.5 } as const;
/** The same sound plays at most once in this many ms. */
export const RATE_MS = 80;
/** Deliveries in one frame at or above this count play as a triad instead of a single tick. */
export const CHORD_AT = 3;

/** Each district's bell sits a step apart, so a new station says which kind it is. */
const PITCH: Record<Symbol, number> = {
  res: 1,
  off: 1.12,
  ret: 0.89,
  hos: 1.26,
  uni: 0.84,
  sta: 1.19,
  air: 0.94,
  prk: 1.06,
  hbr: 0.79,
};
/** Edits that grow a line get the rising glide. */
const GROWS: readonly Command['t'][] = ['line.create', 'line.extend', 'line.insert'];
/** The crowding pulse escalates: at 80 % it beats faster, higher and louder than at 50 %. */
const PULSE = { 0.5: { hz: 5, pitch: 220, peak: 0.14 }, 0.8: { hz: 9, pitch: 262, peak: 0.22 } } as const;

/**
 * Plays through `voice` with the rate limit; `now` is in ms (a fake clock in tests). `pan` says where a station is
 * across the screen, from -1 (left) to 1 (right), or null when it's off screen.
 */
export function createBoard(now: () => number, voice: (s: Sound, arg: number) => void) {
  const last = new Map<Sound, number>();
  let arrivals: number[] = []; // when the last ones played, ms
  const play = (s: Sound, arg = 0): boolean => {
    const t = now();
    if (t - (last.get(s) ?? -Infinity) < RATE_MS) return false;
    last.set(s, t);
    voice(s, arg);
    return true;
  };
  return {
    play,
    /** One frame's events. All its deliveries make one sound, whose argument is how many there were. */
    consume(events: readonly SimEvent[], world: Readonly<World>, pan?: (station: Id) => number | null) {
      let delivered = 0;
      for (const e of events) {
        if (e.e === 'delivered') delivered += e.n;
        else if (e.e === 'stationSpawned') {
          const s = world.stations.find((x) => x.id === e.station);
          play('station', s ? PITCH[s.symbol] : 1);
        } else if (e.e === 'netChanged' && GROWS.includes(e.cause)) play('line');
        else if (e.e === 'rejected') play('invalid');
        else if (e.e === 'crowdWarn') play('crowd', e.level);
        else if (e.e === 'weekEnded' || e.e === 'offerEarned') play('swell', SWELL.week);
        else if (e.e === 'upgradeApplied') play('swell', SWELL.upgrade);
        else if (e.e === 'gameOver') {
          if (e.result === 'won')
            play('swell', SWELL.upgrade); // a challenge won swells, high
          else play('gameOver');
        } else if (e.e === 'trainArrived') {
          const p = pan?.(e.station);
          if (p === null || p === undefined) continue; // off screen, or no screen
          const t = now();
          arrivals = arrivals.filter((a) => t - a < 1000);
          if (arrivals.length < ARRIVALS_PER_S && play('arrival', p)) arrivals.push(t);
        }
      }
      if (delivered) play('delivered', delivered);
    },
  };
}

type Voice = (ctx: BaseAudioContext, out: AudioNode, arg: number) => void;
const SILENT = 0.0001; // exponential ramps can't reach 0

/** Wires `nodes` in a chain into `out`, runs `src` from `t` for `dur` s, and unhooks the lot when it stops. */
function run(src: AudioScheduledSourceNode, nodes: AudioNode[], out: AudioNode, t: number, dur: number) {
  const chain = [src, ...nodes, out];
  for (let i = 1; i < chain.length; i++) chain[i - 1]!.connect(chain[i]!);
  src.onended = () => chain.slice(0, -1).forEach((n) => n.disconnect());
  src.start(t);
  src.stop(t + dur);
}

/** A gain that rises from 0 to `peak` in `attack` s, then decays to silence by `dur`: no clicks at either end. */
function env(ctx: BaseAudioContext, t: number, peak: number, attack: number, dur: number): GainNode {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(SILENT, t + dur);
  return g;
}

function tone(
  ctx: BaseAudioContext,
  out: AudioNode,
  type: OscillatorType,
  hz: number,
  t: number,
  dur: number,
  peak: number,
) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.value = hz;
  run(o, [env(ctx, t, peak, 0.005, dur)], out, t, dur);
  return o;
}

const noise = new WeakMap<BaseAudioContext, AudioBuffer>();
/** Half a second of white noise, made once per context. */
function noiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  let b = noise.get(ctx);
  if (!b) {
    b = ctx.createBuffer(1, ctx.sampleRate / 2, ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    noise.set(ctx, b);
  }
  return b;
}

/** A noise burst through a band-pass at `hz`. */
function click(ctx: BaseAudioContext, out: AudioNode, hz: number, peak: number) {
  const t = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(ctx);
  const bp = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: hz, Q: 4 });
  run(src, [bp, env(ctx, t, peak, 0.001, 0.008)], out, t, 0.01);
}

export const VOICES: Record<Sound, Voice> = {
  // Soft filtered click: an 8 ms noise burst through a band-pass, a little under the 2 kHz hover click (SOUND-002)
  press: (ctx, out) => click(ctx, out, 1600, 1),
  // The hover click: higher and softer than the press
  hover: (ctx, out) => click(ctx, out, 2000, 0.5),
  // Two-partial bell, pitched by district
  station(ctx, out, k) {
    const t = ctx.currentTime;
    tone(ctx, out, 'sine', 660 * k, t, 0.6, 0.12);
    tone(ctx, out, 'sine', 990 * k, t, 0.6, 0.06);
  },
  // A wooden tick; three or more at once make a soft major triad
  delivered(ctx, out, n) {
    const t = ctx.currentTime;
    if (n < CHORD_AT) tone(ctx, out, 'triangle', 1200, t, 0.04, 0.12);
    else for (const k of [1, 1.25, 1.5]) tone(ctx, out, 'triangle', 600 * k, t, 0.18, 0.06);
  },
  // Rising glide
  line(ctx, out) {
    const t = ctx.currentTime;
    const o = tone(ctx, out, 'sine', 300, t, 0.16, 0.12);
    o.frequency.setValueAtTime(300, t);
    o.frequency.exponentialRampToValueAtTime(520, t + 0.16);
  },
  // Low muted double thud
  invalid(ctx, out) {
    const t = ctx.currentTime;
    tone(ctx, out, 'sine', 140, t, 0.06, 0.3);
    tone(ctx, out, 'sine', 140, t + 0.09, 0.06, 0.3);
  },
  // A soft pulse, amplitude-modulated; `level` is the warning (0.5 or 0.8), and the higher one is more urgent
  crowd(ctx, out, level) {
    const { hz, pitch, peak } = PULSE[level as keyof typeof PULSE] ?? PULSE[0.5];
    const t = ctx.currentTime;
    const dur = 0.6;
    const am = ctx.createGain();
    am.gain.value = 0.5;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = hz;
    const depth = new GainNode(ctx, { gain: 0.5 });
    lfo.connect(depth).connect(am.gain);
    lfo.onended = () => (lfo.disconnect(), depth.disconnect());
    lfo.start(t);
    lfo.stop(t + dur);
    const o = ctx.createOscillator();
    o.frequency.value = pitch;
    run(o, [am, env(ctx, t, peak, 0.05, dur)], out, t, dur);
  },
  // A train pulls in: a brake hiss, then a two-note door chime, placed left to right where it is (`pan`, -1 to 1)
  arrival(ctx, out, pan) {
    const t = ctx.currentTime;
    const p = new StereoPannerNode(ctx, { pan: Math.max(-1, Math.min(1, pan)) });
    p.connect(out);
    const hiss = ctx.createBufferSource();
    hiss.buffer = noiseBuffer(ctx);
    const bp = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 3500, Q: 1.5 });
    bp.frequency.setValueAtTime(3500, t);
    bp.frequency.exponentialRampToValueAtTime(1800, t + 0.25);
    run(hiss, [bp, env(ctx, t, 0.12, 0.02, 0.25)], p, t, 0.25);
    tone(ctx, p, 'sine', 880, t + 0.2, 0.18, 0.06);
    const last = tone(ctx, p, 'sine', 659, t + 0.29, 0.18, 0.06);
    last.addEventListener('ended', () => p.disconnect(), { once: true });
  },
  // A warm pad swell: two detuned saws through a low-pass that opens and closes; `k` raises it for the pick
  swell(ctx, out, k) {
    const t = ctx.currentTime;
    const dur = 1.2;
    const lp = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 500, Q: 0.7 });
    lp.frequency.setValueAtTime(500, t);
    lp.frequency.linearRampToValueAtTime(1600, t + 0.5);
    lp.frequency.exponentialRampToValueAtTime(400, t + dur);
    const g = env(ctx, t, 0.08, 0.45, dur);
    lp.connect(g).connect(out);
    let o!: OscillatorNode;
    for (const hz of [196 * k, 197.2 * k]) {
      o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = hz;
      run(o, [], lp, t, dur);
    }
    o.addEventListener('ended', () => (lp.disconnect(), g.disconnect()), { once: true });
  },
  // Descending pad: two detuned saws falling an octave through a closing low-pass
  gameOver(ctx, out) {
    const t = ctx.currentTime;
    const dur = 1.6;
    const lp = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 1400 });
    lp.frequency.setValueAtTime(1400, t);
    lp.frequency.exponentialRampToValueAtTime(250, t + dur);
    const g = env(ctx, t, 0.1, 0.15, dur);
    lp.connect(g).connect(out);
    let o!: OscillatorNode;
    for (const hz of [220, 221.6]) {
      o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(hz, t);
      o.frequency.exponentialRampToValueAtTime(hz / 2, t + dur);
      run(o, [], lp, t, dur);
    }
    o.addEventListener('ended', () => (lp.disconnect(), g.disconnect()), { once: true }); // both saws stop together
  },
};
