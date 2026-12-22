import type { AudioSynth } from "../audio/AudioSynth";

/**
 * The puja's own sounds, made on the spot (no files): the shankh's rising call, the small ghanti
 * rung in the left hand, the damaru, a single deep Om, a trickle while water is poured, and the
 * high wind of Kailash. Nothing loops as music: each sound is a short event, and the wind is only
 * air, rising and falling.
 */
export class PujaAudio {
  private wind: { src: AudioBufferSourceNode; gain: GainNode; filt: BiquadFilterNode } | null = null;
  private water: { src: AudioBufferSourceNode; gain: GainNode; filt: BiquadFilterNode } | null = null;
  private echo: { input: GainNode } | null = null;

  constructor(private synth: AudioSynth) {}

  private get r() {
    return this.synth.raw();
  }

  /** A soft stone-room echo (the sanctum) for the bells and the shankh. */
  private room() {
    const r = this.r;
    if (!r) return null;
    if (this.echo) return this.echo.input;
    const { ctx, out } = r;
    const input = ctx.createGain();
    const d1 = ctx.createDelay(1);
    d1.delayTime.value = 0.13;
    const d2 = ctx.createDelay(1);
    d2.delayTime.value = 0.21;
    const fb = ctx.createGain();
    fb.gain.value = 0.32;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 2600;
    const wet = ctx.createGain();
    wet.gain.value = 0.45;
    input.connect(out);
    input.connect(d1);
    d1.connect(lp).connect(d2).connect(fb).connect(d1);
    d2.connect(wet).connect(out);
    this.echo = { input };
    return input;
  }

  /** The shankh: a breathy horn tone that swells, holds and rises a little at the end. */
  shankh(seconds = 2.6, volume = 0.22) {
    const r = this.r;
    const dest = this.room();
    if (!r || !dest) return;
    const { ctx, noise } = r;
    const t = ctx.currentTime;
    const f0 = 233;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(volume, t + 0.35);
    g.gain.setValueAtTime(volume, t + seconds - 0.5);
    g.gain.linearRampToValueAtTime(volume * 1.15, t + seconds - 0.25);
    g.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = f0 * 3;
    bp.Q.value = 1.4;
    g.connect(dest);
    bp.connect(g);
    for (const [mult, amp] of [[1, 1], [2, 0.6], [3, 0.42], [4, 0.2], [5, 0.12]] as const) {
      const o = ctx.createOscillator();
      o.type = "sawtooth";
      o.frequency.setValueAtTime(f0 * mult * 0.97, t);
      o.frequency.linearRampToValueAtTime(f0 * mult, t + 0.3);
      o.frequency.setValueAtTime(f0 * mult, t + seconds - 0.45);
      o.frequency.linearRampToValueAtTime(f0 * mult * 1.06, t + seconds);
      // a slow natural waver of the breath
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 5.2;
      const lg = ctx.createGain();
      lg.gain.value = 1.6 * mult;
      lfo.connect(lg).connect(o.frequency);
      const a = ctx.createGain();
      a.gain.value = amp * 0.25;
      o.connect(a).connect(bp);
      o.start(t);
      o.stop(t + seconds + 0.05);
      lfo.start(t);
      lfo.stop(t + seconds + 0.05);
    }
    // breath noise
    const n = ctx.createBufferSource();
    n.buffer = noise;
    n.loop = true;
    const nf = ctx.createBiquadFilter();
    nf.type = "bandpass";
    nf.frequency.value = 1400;
    nf.Q.value = 0.8;
    const ng = ctx.createGain();
    ng.gain.value = 0.05;
    n.connect(nf).connect(ng).connect(g);
    n.start(t);
    n.stop(t + seconds);
  }

  /** The small hand bell: bright, quick, each ring a little different. */
  ghanti(volume = 0.09) {
    const r = this.r;
    const dest = this.room();
    if (!r || !dest) return;
    const { ctx } = r;
    const t = ctx.currentTime;
    const base = 1480 * (0.98 + Math.random() * 0.04);
    for (const [m, a, d] of [[1, 1, 1.1], [2.32, 0.5, 0.7], [3.9, 0.3, 0.45], [5.4, 0.14, 0.3]] as const) {
      const o = ctx.createOscillator();
      o.frequency.value = base * m;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(a * volume, t + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(g).connect(dest);
      o.start(t);
      o.stop(t + d + 0.05);
    }
  }

  /** The temple's big bell, with the room's echo. */
  bell(volume = 0.3) {
    this.synth.bell(volume);
  }

  /** One damaru roll: a few quick hits of a small two-headed drum. */
  damaru(hits = 6, volume = 0.16) {
    const r = this.r;
    if (!r) return;
    const { ctx, out } = r;
    const t0 = ctx.currentTime;
    for (let i = 0; i < hits; i++) {
      const t = t0 + i * 0.085 + (i % 2) * 0.012;
      const o = ctx.createOscillator();
      o.type = "triangle";
      const f = i % 2 ? 300 : 360;
      o.frequency.setValueAtTime(f * 1.6, t);
      o.frequency.exponentialRampToValueAtTime(f, t + 0.04);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(volume * (0.7 + 0.3 * Math.random()), t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
      o.connect(g).connect(out);
      o.start(t);
      o.stop(t + 0.15);
    }
  }

  /** A single long Om: a low voice-like tone that opens (o) and closes (m). Not a drone: it ends. */
  om(seconds = 4.5, volume = 0.12) {
    const r = this.r;
    const dest = this.room();
    if (!r || !dest) return;
    const { ctx } = r;
    const t = ctx.currentTime;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(volume, t + 0.6);
    g.gain.setValueAtTime(volume, t + seconds * 0.7);
    g.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    const formant = ctx.createBiquadFilter();
    formant.type = "bandpass";
    formant.Q.value = 3;
    // "o" (≈ 500 Hz) closing to "m" (≈ 250 Hz, lips shut)
    formant.frequency.setValueAtTime(520, t);
    formant.frequency.setValueAtTime(520, t + seconds * 0.45);
    formant.frequency.linearRampToValueAtTime(240, t + seconds * 0.7);
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 900;
    formant.connect(lp).connect(g).connect(dest);
    const o = ctx.createOscillator();
    o.type = "sawtooth";
    o.frequency.value = 110;
    const sub = ctx.createOscillator();
    sub.frequency.value = 110;
    const sg = ctx.createGain();
    sg.gain.value = 0.5;
    o.connect(formant);
    sub.connect(sg).connect(lp);
    o.start(t);
    sub.start(t);
    o.stop(t + seconds + 0.05);
    sub.stop(t + seconds + 0.05);
  }

  /** Water poured: a trickle that follows the stream (0 silent .. 1 full). */
  setPour(level: number, thick = false) {
    const r = this.r;
    if (!r) return;
    const { ctx, out, noise } = r;
    if (!this.water) {
      if (level <= 0.01) return;
      const src = ctx.createBufferSource();
      src.buffer = noise;
      src.loop = true;
      const filt = ctx.createBiquadFilter();
      filt.type = "bandpass";
      filt.Q.value = 2.2;
      filt.frequency.value = 1800;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(filt).connect(gain).connect(out);
      src.start();
      this.water = { src, gain, filt };
    }
    const w = this.water;
    const t = ctx.currentTime;
    w.gain.gain.setTargetAtTime(level * (thick ? 0.05 : 0.09), t, 0.08);
    // a stream bubbles: its pitch wanders
    w.filt.frequency.setTargetAtTime((thick ? 700 : 1500) + Math.random() * 900, t, 0.05);
  }

  /** The high wind of Kailash (0..1). */
  setWind(level: number) {
    const r = this.r;
    if (!r) return;
    const { ctx, out, noise } = r;
    if (!this.wind) {
      if (level <= 0.01) return;
      const src = ctx.createBufferSource();
      src.buffer = noise;
      src.loop = true;
      const filt = ctx.createBiquadFilter();
      filt.type = "lowpass";
      filt.frequency.value = 500;
      filt.Q.value = 6;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(filt).connect(gain).connect(out);
      src.start();
      this.wind = { src, gain, filt };
    }
    const t = ctx.currentTime;
    const gust = 0.6 + 0.4 * Math.sin(t * 0.37) * Math.sin(t * 0.13 + 1);
    this.wind.gain.gain.setTargetAtTime(level * 0.06 * gust, t, 0.4);
    this.wind.filt.frequency.setTargetAtTime(380 + gust * 500, t, 0.6);
  }

  stop() {
    for (const k of ["wind", "water"] as const) {
      const n = this[k];
      if (!n) continue;
      try {
        n.src.stop();
      } catch {
        /* already stopped */
      }
      n.src.disconnect();
      this[k] = null;
    }
  }
}
