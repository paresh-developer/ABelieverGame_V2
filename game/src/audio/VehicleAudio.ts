import type { Vector3 } from "@babylonjs/core";
import { distanceGain } from "./SpatialVoice";

/** Engines are heard up to this far (m), on the same curve as every other sound in the world. */
export const ENGINE_RANGE = 40;

export type EngineKind = "car" | "auto" | "bus";

/** One running vehicle the listener might hear. */
export interface EngineSource {
  key: object;
  kind: EngineKind;
  pos: Vector3;
  /** m/s, sign ignored */
  speed: number;
  /** 0..1 how hard the engine is pulling (player's accelerator; traffic guesses it) */
  load: number;
  /** The car you drive: heard as if from the seat, whatever the camera distance. */
  own?: boolean;
}

/** Gear bands (m/s) for the fake gearbox: rpm climbs inside a band, drops when it shifts up. */
const GEARS: Record<EngineKind, number[]> = { car: [0, 4.5, 8.5, 12.5, 17.5], auto: [0, 2.8, 5.2, 8.2], bus: [0, 2.2, 4.4, 7] };
const MAX_VOICES = 4;

class Voice {
  owner: object | null = null;
  kind: EngineKind | null = null;
  lastD = -1;
  readonly osc: OscillatorNode;
  readonly sub: OscillatorNode;
  readonly lfo: OscillatorNode;
  readonly lfoDepth: GainNode;
  readonly am: GainNode;
  readonly filt: BiquadFilterNode;
  readonly roadGain: GainNode;
  readonly out: GainNode;
  readonly pan: StereoPannerNode;

  constructor(ctx: AudioContext, dest: AudioNode, noise: AudioBuffer) {
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.pan = ctx.createStereoPanner();
    this.out.connect(this.pan).connect(dest);

    // engine: buzzy carrier + sub, through a lowpass, chopped by the firing pulses (AM)
    this.osc = ctx.createOscillator();
    this.sub = ctx.createOscillator();
    this.sub.type = "triangle";
    this.filt = ctx.createBiquadFilter();
    this.filt.type = "lowpass";
    this.filt.Q.value = 2.5;
    this.am = ctx.createGain();
    this.lfo = ctx.createOscillator();
    this.lfo.type = "sine";
    this.lfoDepth = ctx.createGain();
    this.lfo.connect(this.lfoDepth).connect(this.am.gain);
    const subG = ctx.createGain();
    subG.gain.value = 0.7;
    this.osc.connect(this.filt);
    this.sub.connect(subG).connect(this.filt);
    this.filt.connect(this.am).connect(this.out);

    // tyre and road roar grows with speed
    const n = ctx.createBufferSource();
    n.buffer = noise;
    n.loop = true;
    n.loopStart = Math.random();
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 420;
    bp.Q.value = 0.6;
    this.roadGain = ctx.createGain();
    this.roadGain.gain.value = 0;
    n.connect(bp).connect(this.roadGain).connect(this.out);

    this.osc.start();
    this.sub.start();
    this.lfo.start();
    n.start(0, Math.random());
  }

  setKind(kind: EngineKind) {
    if (kind === this.kind) return;
    this.kind = kind;
    // a 2-stroke auto-rickshaw is a raspy putt-putt; a hatchback is a smoother 4-cylinder hum
    this.osc.type = kind === "auto" ? "square" : "sawtooth";
  }
}

/**
 * Procedural engine sounds for the nearest vehicles (no audio files).
 * A pool of four synth voices follows the four closest engines: pitch from a fake
 * gearbox (rpm rises, then drops on each shift), loudness from distance, stereo pan
 * from the camera, a little doppler as they pass, and tyre roar with speed.
 */
export class VehicleAudio {
  private voices: Voice[] = [];
  private skid: { g: GainNode; o: OscillatorNode } | null = null;

  constructor(
    private ctx: AudioContext,
    private dest: AudioNode,
    private noise: AudioBuffer,
  ) {
    for (let i = 0; i < MAX_VOICES; i++) this.voices.push(new Voice(ctx, dest, noise));
  }

  static rpm(kind: EngineKind, speed: number, load: number) {
    const g = GEARS[kind];
    const s = Math.min(Math.abs(speed), g[g.length - 1]);
    let i = 1;
    while (i < g.length - 1 && s > g[i]) i++;
    const lo = g[i - 1];
    const hi = g[i];
    const frac = (s - lo) / (hi - lo);
    // first gear starts from idle; higher gears pick up around 45% after the shift
    const base = i === 1 ? 0.18 + frac * 0.82 : 0.45 + frac * 0.55;
    return Math.min(1.1, base + load * 0.12);
  }

  update(dt: number, listener: Vector3, right: Vector3, sources: EngineSource[]) {
    const t = this.ctx.currentTime;
    const near = sources
      .map((s) => ({ s, d: s.own ? 2.5 : Math.hypot(s.pos.x - listener.x, s.pos.z - listener.z) }))
      .filter((x) => x.d < ENGINE_RANGE)
      .sort((a, b) => a.d - b.d)
      .slice(0, MAX_VOICES);

    // keep voices on the engines they already follow; free the rest
    const keep = new Set(near.map((n) => n.s.key));
    for (const v of this.voices) {
      if (v.owner && !keep.has(v.owner)) {
        v.owner = null;
        v.out.gain.setTargetAtTime(0, t, 0.08);
      }
    }
    for (const { s, d } of near) {
      let v = this.voices.find((x) => x.owner === s.key);
      if (!v) {
        v = this.voices.find((x) => !x.owner);
        if (!v) continue;
        v.owner = s.key;
        v.lastD = d;
        v.setKind(s.kind);
      }
      const auto = s.kind === "auto";
      const rpm = VehicleAudio.rpm(s.kind, s.speed, s.load);
      // firing rate: auto 2-stroke ~24 Hz idle -> 95 Hz; car 4-cyl ~28 Hz -> 140 Hz
      // a school bus: slow diesel knock, low and heavy
      const bus = s.kind === "bus";
      let fire = auto ? 24 + rpm * 72 : bus ? 15 + rpm * 50 : 28 + rpm * 112;
      // doppler from how fast the distance changes
      const vr = dt > 0 && v.lastD >= 0 ? (d - v.lastD) / dt : 0;
      v.lastD = d;
      fire *= 343 / (343 + Math.max(-40, Math.min(40, vr)));

      v.osc.frequency.setTargetAtTime(auto ? fire * 2 : fire, t, 0.05);
      v.sub.frequency.setTargetAtTime(fire * 0.5, t, 0.05);
      v.lfo.frequency.setTargetAtTime(fire, t, 0.05);
      const depth = auto ? 0.48 : 0.16;
      v.am.gain.setTargetAtTime(1 - depth, t, 0.05);
      v.lfoDepth.gain.setTargetAtTime(depth, t, 0.05);
      v.filt.frequency.setTargetAtTime((auto ? 520 : bus ? 170 : 240) + rpm * (auto ? 1300 : bus ? 600 : 900) + s.load * 300, t, 0.06);

      const loud = (auto ? 0.13 : bus ? 0.15 : 0.1) * (0.55 + 0.45 * rpm + s.load * 0.25);
      // the world's sounds' curve: its own volume within 2 m, silent at ENGINE_RANGE
      v.out.gain.setTargetAtTime(loud * distanceGain(d, ENGINE_RANGE), t, 0.08);
      v.roadGain.gain.setTargetAtTime(Math.min(1, Math.abs(s.speed) / 15) * 0.55, t, 0.1);
      const dx = s.pos.x - listener.x;
      const dz = s.pos.z - listener.z;
      const pan = d > 0.5 && !s.own ? (dx * right.x + dz * right.z) / d : 0;
      v.pan.pan.setTargetAtTime(Math.max(-0.85, Math.min(0.85, pan)), t, 0.05);
    }
  }

  /** Player's handbrake slide: a tyre squeal. amount 0..1 */
  setSkid(amount: number) {
    const ctx = this.ctx;
    if (!this.skid) {
      const o = ctx.createOscillator();
      o.type = "triangle";
      o.frequency.value = 1150;
      const vib = ctx.createOscillator();
      vib.frequency.value = 13;
      const vg = ctx.createGain();
      vg.gain.value = 60;
      vib.connect(vg).connect(o.frequency);
      const n = ctx.createBufferSource();
      n.buffer = this.noise;
      n.loop = true;
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = 2200;
      bp.Q.value = 3;
      const g = ctx.createGain();
      g.gain.value = 0;
      o.connect(g);
      n.connect(bp).connect(g);
      g.connect(this.dest);
      o.start();
      vib.start();
      n.start();
      this.skid = { g, o };
    }
    this.skid.g.gain.setTargetAtTime(amount * 0.05, ctx.currentTime, 0.05);
  }

  /** Turning the key: starter whirr, a cough, then the engine catches. */
  crank() {
    const ctx = this.ctx;
    const t0 = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = "sawtooth";
    o.frequency.setValueAtTime(70, t0);
    o.frequency.linearRampToValueAtTime(95, t0 + 0.7);
    const chop = ctx.createOscillator();
    chop.frequency.value = 9; // the starter labouring over compression
    const cg = ctx.createGain();
    cg.gain.value = 0.5;
    const am = ctx.createGain();
    am.gain.value = 0.5;
    chop.connect(cg).connect(am.gain);
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 700;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(0.09, t0 + 0.05);
    g.gain.setValueAtTime(0.09, t0 + 0.7);
    g.gain.linearRampToValueAtTime(0.16, t0 + 0.8); // catches
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 1.3);
    o.connect(lp).connect(am).connect(g).connect(this.dest);
    o.start(t0);
    chop.start(t0);
    o.stop(t0 + 1.35);
    chop.stop(t0 + 1.35);
  }

  /** Car door shutting. */
  door() {
    const ctx = this.ctx;
    const t0 = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = "sine";
    o.frequency.setValueAtTime(140, t0);
    o.frequency.exponentialRampToValueAtTime(55, t0 + 0.12);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.25, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.18);
    o.connect(g).connect(this.dest);
    o.start(t0);
    o.stop(t0 + 0.2);
  }
}
