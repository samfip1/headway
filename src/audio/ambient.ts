// The city's sound bed (SOUND-003, design spec §12): a brown-noise hum under a slow low-pass LFO, with the city's
// own colour over it (its AmbientSpec): water lapping, distant harbour horns, rapids, or wind. Every node is made
// when the bed starts and runs until it stops, so it costs a handful of nodes and nothing per frame. The run sets
// its mood: the hum is louder with more trains, brighter in a rush and darker at night, and the whole bed drops
// once the run is over. It plays on the music bus and fades in and out over FADE_S.
import { runEnded } from '@/sim/progression';
import { busyRow, tideRow } from '@/sim/tides';
import { AMBIENT_HUM, type AmbientSpec, type World } from '@/sim/types';

/** The fade in when the bed starts and out when it stops, s. */
export const FADE_S = 2;
/** The bed's level once the run is over: under the game-over pad and the panel after it. */
export const ENDED = 0.3;
/** Trains at which the hum is at its fullest; with none it plays at FLOOR of that. */
const FULL_AT = 12;
const FLOOR = 0.35;
/** The hum's low-pass, as a multiple of the city's own: a rush opens it, dawn and night close it. */
const BRIGHT = { rush: 1.5, day: 1, dawn: 0.8, night: 0.55 } as const;
/** Peak gains of the hum and of the colour layer, well under the effects. Checked by rendering (D-159). */
const HUM_PEAK = 0.15;
const COLOUR_PEAK = 0.05;
/** Seconds between the harbour's horns, at least, plus up to HORN_SPREAD more. */
const HORN_GAP = 20;
const HORN_SPREAD = 15;

export interface Mood {
  /** 0–1: the whole bed; 0 hides it, ENDED is a run over. */
  level: number;
  /** 0–1: how busy the network is, by its trains. */
  busy: number;
  /** The hum's low-pass, Hz. */
  hz: number;
}

/** How the bed should sound for this moment of the run. */
export function mood(world: Readonly<World>, spec: AmbientSpec | undefined): Mood {
  const row = tideRow(world.tick);
  const k = busyRow(world, row)
    ? BRIGHT.rush
    : row === 'night'
      ? BRIGHT.night
      : row === 'dawn'
        ? BRIGHT.dawn
        : BRIGHT.day;
  return {
    level: runEnded(world) ? ENDED : 1,
    busy: Math.min(1, world.trains.length / FULL_AT),
    hz: (spec?.hum ?? AMBIENT_HUM.default) * k,
  };
}

const buffers = new WeakMap<BaseAudioContext, { white: AudioBuffer; brown: AudioBuffer }>();
/** Six seconds each of white and brown noise, made once per context. The brown is levelled so its loop meets. */
function noise(ctx: BaseAudioContext) {
  let b = buffers.get(ctx);
  if (!b) {
    const n = ctx.sampleRate * 6;
    b = { white: ctx.createBuffer(1, n, ctx.sampleRate), brown: ctx.createBuffer(1, n, ctx.sampleRate) };
    const w = b.white.getChannelData(0);
    const d = b.brown.getChannelData(0);
    let x = 0;
    for (let i = 0; i < n; i++) {
      w[i] = Math.random() * 2 - 1;
      x = (x + 0.02 * w[i]!) / 1.02; // leaky integration: white noise to brown
      d[i] = x * 3.5;
    }
    const drift = (d[n - 1]! - d[0]!) / (n - 1);
    for (let i = 0; i < n; i++) d[i]! -= drift * i;
    buffers.set(ctx, b);
  }
  return b;
}

export interface Bed {
  set(m: Mood): void;
  /** Fades out over FADE_S, then stops and unhooks everything. */
  stop(): void;
}

export function startBed(ctx: BaseAudioContext, out: AudioNode, spec: AmbientSpec | undefined): Bed {
  const t0 = ctx.currentTime;
  const { white, brown } = noise(ctx);
  const nodes: AudioNode[] = [];
  const sources: AudioScheduledSourceNode[] = [];
  const keep = <N extends AudioNode>(n: N) => (nodes.push(n), n);
  /** A noise loop, from a random point so two layers never line up. */
  const loop = (buffer: AudioBuffer) => {
    const s = keep(new AudioBufferSourceNode(ctx, { buffer, loop: true }));
    sources.push(s);
    s.start(t0, Math.random() * buffer.duration);
    return s;
  };
  const osc = (type: OscillatorType, hz: number) => {
    const o = keep(new OscillatorNode(ctx, { type, frequency: hz }));
    sources.push(o);
    o.start(t0);
    return o;
  };
  /** Moves `param` by ±depth round its own value, `hz` times a second. */
  const lfo = (hz: number, depth: number, param: AudioParam) =>
    osc('sine', hz)
      .connect(keep(new GainNode(ctx, { gain: depth })))
      .connect(param);

  const fade = keep(new GainNode(ctx, { gain: 0 }));
  fade.connect(out);
  fade.gain.setTargetAtTime(1, t0, FADE_S / 3); // 95 % by FADE_S
  const mix = keep(new GainNode(ctx, { gain: 0 }));
  mix.connect(fade);

  // The hum
  const base = spec?.hum ?? AMBIENT_HUM.default;
  const lp = keep(new BiquadFilterNode(ctx, { type: 'lowpass', frequency: base, Q: 0.7 }));
  const hum = keep(new GainNode(ctx, { gain: HUM_PEAK * FLOOR }));
  loop(brown).connect(lp).connect(hum).connect(mix);
  lfo(0.05, base * 0.25, lp.frequency);

  // The colour: white noise through a band-pass that swells with two slow LFOs, or the harbour's horns
  const colour = keep(new GainNode(ctx, { gain: COLOUR_PEAK }));
  colour.connect(mix);
  const wash = (hz: number, q: number, rates: [number, number], gain = 0.5) => {
    const bp = keep(new BiquadFilterNode(ctx, { type: 'bandpass', frequency: hz, Q: q }));
    const g = keep(new GainNode(ctx, { gain }));
    loop(white).connect(bp).connect(g).connect(colour);
    for (const r of rates) lfo(r, gain / 2, g.gain); // between silence and twice its gain
    return bp;
  };
  let horn: GainNode | null = null;
  let next = t0 + HORN_GAP / 3;
  switch (spec?.layer) {
    case 'water': // slow, uneven lapping
      wash(600, 0.9, [0.17, 0.29]);
      break;
    case 'rapids': // quicker and brighter
      wash(1500, 0.7, [0.9, 2.3]);
      break;
    case 'wind': // a narrow band sweeping slowly
      lfo(0.06, 250, wash(600, 5, [0.09, 0.13], 1).frequency);
      break;
    case 'harbour': {
      // The bay laps quietly, and now and then a ship's horn sounds far off: two low saws a fifth apart, muffled
      wash(450, 0.9, [0.11, 0.23], 0.25);
      horn = keep(new GainNode(ctx, { gain: 0 }));
      const muffle = keep(new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 320 }));
      horn.connect(muffle).connect(colour);
      for (const hz of [98, 146.8]) osc('sawtooth', hz).connect(horn);
    }
  }
  sources[0]!.onended = () => nodes.forEach((n) => n.disconnect()); // all stop together

  return {
    set({ level, busy, hz }) {
      const t = ctx.currentTime;
      mix.gain.setTargetAtTime(level, t, 0.5); // 95 % within the game-over pad's 1.6 s
      hum.gain.setTargetAtTime(HUM_PEAK * (FLOOR + (1 - FLOOR) * busy), t, 1);
      lp.frequency.setTargetAtTime(hz, t, 3);
      if (horn && t >= next) {
        horn.gain.setTargetAtTime(0.5, t, 0.4);
        horn.gain.setTargetAtTime(0, t + 2.2, 0.6);
        next = t + HORN_GAP + Math.random() * HORN_SPREAD;
      }
    },
    stop() {
      const t = ctx.currentTime;
      fade.gain.setTargetAtTime(0, t, FADE_S / 3);
      for (const s of sources) s.stop(t + FADE_S * 2); // under 0.3 % left by then
    },
  };
}
