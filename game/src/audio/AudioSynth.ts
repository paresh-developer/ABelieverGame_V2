import { VehicleAudio } from "./VehicleAudio";
import { Radio } from "./Radio";
import { Score } from "./Score";
import { adminSettings } from "../admin/settings";
import type { ListenerPose, Vec3 } from "./SpatialVoice";
import { type Area, SOUND_RANGE, WorldSound, type Placed, type Where } from "./WorldSound";
/**
 * All sound is synthesised with the Web Audio API: nothing is downloaded or loaded from files.
 * Must be started from a user gesture (the start screen click).
 */
/** The town's sound effects, each on its own volume (admin page): 1 = as made, 0 = off. */
export type Sfx = "birds" | "dogs" | "horns" | "radio" | "town" | "water";

/** The sounds that can be given a place: audio.at(pos).bell(0.5), audio.at(dog.position, 35).bark(0.22). */
export interface PlacedSynth {
  bell(volume?: number): void;
  horn(volume?: number, dur?: number, pitch?: number): void;
  bark(volume?: number): void;
  caw(volume?: number): void;
  coo(volume?: number): void;
  clap(volume?: number): void;
  flutter(volume?: number): void;
  splash(vol?: number): void;
  plop(): void;
  pour(seconds?: number): void;
  crash(): void;
  potBreak(): void;
  busDoor(): void;
  carDoor(): void;
}

export class AudioSynth {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  /** One gain per kind of sound effect, all into the master. */
  private bus = {} as Record<Sfx, GainNode>;
  private sfx: Record<Sfx, number> = { ...adminSettings().sfx };
  private trafficGain!: GainNode;
  /** Engine voices; null until the first click starts audio. */
  vehicles: VehicleAudio | null = null;
  private aarti: { stop: () => void } | null = null;
  private dhyana: { stop: () => void } | null = null;
  private noiseBuf!: AudioBuffer;
  private stepTimer = 0;
  private riverGain: GainNode | null = null;
  private riverLevel = 0;
  muted = false;
  /** The FM radio blaring from some autos (null until audio starts). */
  radio: Radio | null = null;
  /** The background score (null until audio starts). */
  score: Score | null = null;
  /** True while the aarti or meditation music plays (the score keeps out of their way). */
  get sacredMusic() {
    return !!this.aarti || !!this.dhyana || this.pujaOn;
  }
  /** True while a puja is being done (its own sounds play; the score keeps out of the way). */
  pujaOn = false;
  /** The world's sounds in space (null until audio starts). */
  space: WorldSound | null = null;
  private panning: PanningModelType = "HRTF";
  /** While a placed sound is being made: where, how far it carries, and the placed input per bus it uses. */
  private placing: { where: Where; range: number; seconds: number; chains: Map<AudioNode, Placed> } | null = null;
  private riverArea: Area | null = null;
  private seaArea: Area | null = null;
  private trafficArea: Area | null = null;

  /** HRTF on a desktop, equal-power on low graphics and phones. */
  setPanning(m: PanningModelType) {
    this.panning = m;
    this.space?.setPanning(m);
  }

  /** Every frame: the ears follow the camera (pose) and Arjun (ears); placed sounds follow their spots. */
  update(pose: ListenerPose | null, ears: Vec3 | null) {
    this.space?.update(pose, ears);
  }

  /**
   * Make a sound at a place: `audio.at(p).horn(0.18)`. Within 2 m it is as loud as the call says; quieter
   * further off, silent at `range` m (not made at all when already out of earshot), and panned.
   * Before audio starts, or with no place known yet, it plays as it always did.
   */
  at(where: Where, range = SOUND_RANGE, seconds?: number): PlacedSynth {
    const sp = this.space;
    const far = !!sp && !!sp.ears && sp.gainAt(typeof where === "function" ? where() : where, range) <= 0;
    const run =
      <A extends unknown[]>(f: (...a: A) => void) =>
      (...a: A) => {
        if (far) return;
        this.placing = sp ? { where, range, seconds: seconds ?? 4, chains: new Map() } : null;
        try {
          f.apply(this, a);
        } finally {
          this.placing = null;
        }
      };
    return {
      bell: run(this.bell),
      horn: run(this.horn),
      bark: run(this.bark),
      caw: run(this.caw),
      coo: run(this.coo),
      clap: run(this.clap),
      flutter: run(this.flutter),
      splash: run(this.splash),
      plop: run(this.plop),
      pour: run((sec = 1.6) => {
        // a long pour keeps its place until it ends
        if (this.placing) this.placing.seconds = Math.max(this.placing.seconds, sec + 1);
        this.pour(sec);
      }),
      crash: run(this.crash),
      potBreak: run(this.potBreak),
      busDoor: run(this.busDoor),
      carDoor: run(this.carDoor),
    };
  }

  /**
   * A place for a sound made elsewhere (another module's own nodes: an engine, a boat, a conductor's
   * call): connect into the result's input; it is heard from `where` and let go after `seconds`
   * (Infinity: until its stop()). Null before audio starts: connect to `fallback` (the master) then.
   */
  placeAt(where: Where, opts: { range?: number; seconds?: number; bus?: Sfx } = {}): Placed | null {
    if (!this.space || !this.ctx) return null;
    return this.space.place(where, opts.bus ? this.bus[opts.bus] : this.master, opts);
  }

  /** Where a sound being made goes: its bus, or (while placing) the placed input in front of that bus. */
  private out(target: AudioNode): AudioNode {
    const pl = this.placing;
    if (!pl || !this.space) return target;
    let c = pl.chains.get(target);
    if (!c) {
      c = this.space.place(pl.where, target, { range: pl.range, seconds: pl.seconds });
      pl.chains.set(target, c);
    }
    return c.input;
  }

  /** For sounds made elsewhere (the puja): the context, the master bus and the noise buffer, once audio has started. */
  raw(): { ctx: AudioContext; out: GainNode; noise: AudioBuffer } | null {
    return this.ctx ? { ctx: this.ctx, out: this.master, noise: this.noiseBuf } : null;
  }

  start() {
    if (this.ctx) {
      this.ctx.resume();
      return;
    }
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.6;
    const comp = ctx.createDynamicsCompressor();
    this.master.connect(comp).connect(ctx.destination);
    this.space = new WorldSound(ctx, this.panning);
    for (const k of Object.keys(this.sfx) as Sfx[]) {
      this.bus[k] = ctx.createGain();
      this.bus[k].gain.value = this.sfx[k];
      this.bus[k].connect(this.master);
    }

    // white noise buffer reused by many sounds
    this.noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    // ambient town: low traffic rumble + distant chatter band
    const n = ctx.createBufferSource();
    n.buffer = this.noiseBuf;
    n.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 380;
    this.trafficGain = ctx.createGain();
    this.trafficGain.gain.value = 0.08;
    // (heard from the nearest car's side: setTrafficLevel)
    this.trafficArea = this.space.area(this.bus.town);
    n.connect(lp).connect(this.trafficGain).connect(this.trafficArea.input);
    n.start();

    // engines of the nearest cars and autos (and ours)
    this.vehicles = new VehicleAudio(ctx, this.master, this.noiseBuf);
    this.radio = new Radio(ctx, this.bus.radio, this.noiseBuf);
    this.score = new Score(ctx, this.master);

    // birds / koel calls now and then, from a tree somewhere around Arjun (12-30 m off, up high)
    const koel = () => {
      if (!this.ctx) return;
      const e = this.space?.ears;
      if (e && this.space) {
        const a = Math.random() * Math.PI * 2;
        const r = 12 + Math.random() * 18;
        this.placing = { where: { x: e.x + Math.sin(a) * r, y: e.y + 6, z: e.z + Math.cos(a) * r }, range: 90, seconds: 3, chains: new Map() };
      }
      try {
        this.koel();
      } finally {
        this.placing = null;
      }
      setTimeout(koel, 9000 + Math.random() * 14000);
    };
    setTimeout(koel, 5000);
    this.initRiver();
    this.initWindSea();
  }

  // ---------------------------------------------------------------- wind and sea

  private windGain: GainNode | null = null;
  private windBand: BiquadFilterNode | null = null;
  private whistleGain: GainNode | null = null;
  private seaGain: GainNode | null = null;
  private seaHiss: GainNode | null = null;
  private seaLow: BiquadFilterNode | null = null;

  /** Wind: a broad, breathy rush whose colour rises with its strength, and a faint whistle in gusts.
   *  Sea: the low roar of surf with the hiss of a wave running up the sand and drawing back. */
  private initWindSea() {
    const ctx = this.ctx!;
    const src = (offset: number) => {
      const n = ctx.createBufferSource();
      n.buffer = this.noiseBuf;
      n.loop = true;
      n.start(0, offset);
      return n;
    };
    const filt = (type: BiquadFilterType, f: number, q: number) => {
      const b = ctx.createBiquadFilter();
      b.type = type;
      b.frequency.value = f;
      b.Q.value = q;
      return b;
    };
    this.windBand = filt("bandpass", 420, 0.6);
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    src(0.71).connect(filt("lowpass", 1800, 0.5)).connect(this.windBand).connect(this.windGain).connect(this.bus.water);
    this.whistleGain = ctx.createGain();
    this.whistleGain.gain.value = 0;
    src(1.37).connect(filt("bandpass", 1150, 14)).connect(this.whistleGain).connect(this.bus.water);

    this.seaLow = filt("lowpass", 420, 0.7);
    this.seaGain = ctx.createGain();
    this.seaGain.gain.value = 0;
    // the surf is heard from the shore's side (setSea's `at`)
    this.seaArea = this.space!.area(this.bus.water);
    src(0.19).connect(this.seaLow).connect(this.seaGain).connect(this.seaArea.input);
    this.seaHiss = ctx.createGain();
    this.seaHiss.gain.value = 0;
    src(1.83).connect(filt("highpass", 2400, 0.5)).connect(this.seaHiss).connect(this.seaArea.input);
  }

  /** gust 0..1; open 0 (sheltered, indoors) … 1 (open ground, the beach). */
  setWind(gust: number, open: number) {
    if (!this.ctx || !this.windGain) return;
    const g = gust * gust;
    this.windGain.gain.setTargetAtTime((0.012 + g * 0.16) * (0.35 + 0.65 * open), this.t, 0.3);
    this.windBand!.frequency.setTargetAtTime(300 + gust * 700, this.t, 0.4);
    this.whistleGain!.gain.setTargetAtTime(Math.max(0, gust - 0.62) * 0.05 * open, this.t, 0.5);
  }

  /** level 0..1 by nearness to the surf; phase 0..1 of the breaking-wave cycle; at: the nearest point of the shore. */
  setSea(level: number, phase: number, at: Vec3 | null = null) {
    if (!this.ctx || !this.seaGain) return;
    this.seaArea?.set(at);
    // the crash as a wave breaks, then the long hiss of the run-up and the backwash
    const crash = Math.pow(Math.max(0, Math.sin(phase * Math.PI * 2)), 2);
    const wash = Math.pow(Math.max(0, Math.sin((phase - 0.2) * Math.PI * 2)), 1.5);
    this.seaGain.gain.setTargetAtTime(level * (0.1 + crash * 0.42), this.t, 0.25);
    this.seaLow!.frequency.setTargetAtTime(280 + crash * 500, this.t, 0.25);
    this.seaHiss!.gain.setTargetAtTime(level * level * (0.012 + wash * 0.07), this.t, 0.3);
  }

  // ---------------------------------------------------------------- river

  /** Flowing water: a broadband rush, a slowly wandering gurgle, and bubble "bloops". Silent until near. */
  private initRiver() {
    const ctx = this.ctx!;
    const rg = ctx.createGain();
    rg.gain.value = 0;
    // the stream is heard from its nearest point (setRiverLevel's `at`)
    this.riverArea = this.space!.area(this.bus.water);
    rg.connect(this.riverArea.input);
    this.riverGain = rg;
    const n1 = ctx.createBufferSource();
    n1.buffer = this.noiseBuf;
    n1.loop = true;
    const bp1 = ctx.createBiquadFilter();
    bp1.type = "bandpass";
    bp1.frequency.value = 1500;
    bp1.Q.value = 0.55;
    const g1 = ctx.createGain();
    g1.gain.value = 0.45;
    n1.connect(bp1).connect(g1).connect(rg);
    n1.start(0, 0.37);
    const n2 = ctx.createBufferSource();
    n2.buffer = this.noiseBuf;
    n2.loop = true;
    const bp2 = ctx.createBiquadFilter();
    bp2.type = "bandpass";
    bp2.frequency.value = 520;
    bp2.Q.value = 3;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.6;
    const lfoAmt = ctx.createGain();
    lfoAmt.gain.value = 170;
    lfo.connect(lfoAmt).connect(bp2.frequency);
    const g2 = ctx.createGain();
    g2.gain.value = 0.35;
    const lfo2 = ctx.createOscillator();
    lfo2.frequency.value = 2.7;
    const lfo2Amt = ctx.createGain();
    lfo2Amt.gain.value = 0.22;
    lfo2.connect(lfo2Amt).connect(g2.gain);
    n2.connect(bp2).connect(g2).connect(rg);
    n2.start(0, 1.1);
    lfo.start();
    lfo2.start();
    const drip = () => {
      if (!this.ctx) return;
      if (this.riverLevel > 0.05) this.bloop(this.riverLevel * 0.7, this.riverArea?.input);
      setTimeout(drip, 70 + Math.random() * 320);
    };
    drip();
  }

  /** A single bubble: a short sine whose pitch flicks upward. */
  private bloop(level: number, dest: AudioNode = this.out(this.master)) {
    if (!this.ctx) return;
    const o = this.ctx.createOscillator();
    const f = 450 + Math.random() * 1100;
    o.frequency.setValueAtTime(f, this.t);
    o.frequency.exponentialRampToValueAtTime(f * (1.5 + Math.random() * 0.6), this.t + 0.05);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, this.t);
    g.gain.linearRampToValueAtTime(0.05 * level, this.t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, this.t + 0.07);
    o.connect(g).connect(dest);
    o.start();
    o.stop(this.t + 0.09);
  }

  /** 0 = far from the river, 1 = standing beside it; at: the nearest point of the water. */
  setRiverLevel(level: number, at: Vec3 | null = null) {
    this.riverLevel = level;
    this.riverArea?.set(at);
    if (this.riverGain && this.ctx) this.riverGain.gain.setTargetAtTime(level * 0.3, this.t, 0.25);
  }

  splash(vol = 1) {
    const out = this.ctx ? this.out(this.master) : undefined;
    this.burst(1900, 0.8, 0.28, 0.2 * vol, "bandpass", out);
    this.burst(450, 1, 0.2, 0.16 * vol, "lowpass", out);
    this.bloop(vol, out);
    setTimeout(() => this.bloop(vol * 0.7, out), 60);
  }

  /** Something small set gently on the water. */
  plop() {
    if (!this.ctx) return;
    const o = this.ctx.createOscillator();
    o.frequency.setValueAtTime(260, this.t);
    o.frequency.exponentialRampToValueAtTime(90, this.t + 0.14);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.18, this.t);
    g.gain.exponentialRampToValueAtTime(0.0001, this.t + 0.18);
    o.connect(g).connect(this.out(this.master));
    o.start();
    o.stop(this.t + 0.2);
    this.burst(1100, 1.5, 0.1, 0.06);
  }

  /** Pouring water (arghya): a narrow falling stream. */
  pour(seconds = 1.6) {
    if (!this.ctx) return;
    const s = this.ctx.createBufferSource();
    s.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.value = 2400;
    f.Q.value = 1.2;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, this.t);
    g.gain.linearRampToValueAtTime(0.16, this.t + 0.15);
    g.gain.setValueAtTime(0.16, this.t + seconds - 0.2);
    g.gain.exponentialRampToValueAtTime(0.0001, this.t + seconds);
    const out = this.out(this.master);
    s.connect(f).connect(g).connect(out);
    s.start(this.t, Math.random());
    s.stop(this.t + seconds + 0.05);
    for (let i = 0; i < 6; i++) setTimeout(() => this.bloop(0.8, out), 150 + i * seconds * 140);
  }

  private get t() {
    return this.ctx!.currentTime;
  }

  /** Temple bell: inharmonic partials with long decay. */
  bell(volume = 0.5, dest?: AudioNode) {
    if (!this.ctx) return;
    const out = dest ?? this.out(this.master);
    const partials = [
      [523, 1, 3.5],
      [1046 * 1.01, 0.5, 2.4],
      [1318, 0.35, 2.0],
      [1772, 0.25, 1.4],
      [2490, 0.15, 0.9],
      [3210, 0.08, 0.6],
    ];
    for (const [f, a, dur] of partials) {
      const o = this.ctx.createOscillator();
      o.type = "sine";
      o.frequency.value = f;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0, this.t);
      g.gain.linearRampToValueAtTime(a * volume, this.t + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, this.t + dur);
      o.connect(g).connect(out);
      o.start();
      o.stop(this.t + dur + 0.1);
    }
  }

  /** Car horn (two detuned square waves). */
  horn(volume = 0.25, dur = 0.45, pitch = 1) {
    if (!this.ctx) return;
    for (const f of [415 * pitch, 523 * pitch]) {
      const o = this.ctx.createOscillator();
      o.type = "square";
      o.frequency.value = f;
      const flt = this.ctx.createBiquadFilter();
      flt.type = "lowpass";
      flt.frequency.value = 1800;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0, this.t);
      g.gain.linearRampToValueAtTime(volume * 0.5, this.t + 0.02);
      g.gain.setValueAtTime(volume * 0.5, this.t + dur);
      g.gain.linearRampToValueAtTime(0, this.t + dur + 0.05);
      o.connect(flt).connect(g).connect(this.out(this.bus.horns));
      o.start();
      o.stop(this.t + dur + 0.1);
    }
  }

  /** A voiced, pitch-swept call through a formant filter (dog bark, crow caw). */
  private call(f0: number, f1: number, formant: number, dur: number, vol: number, delay = 0, type: OscillatorType = "sawtooth", bus: Sfx = "birds") {
    if (!this.ctx || vol < 0.002) return;
    const ctx = this.ctx;
    const t0 = this.t + delay;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t0);
    o.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = formant;
    bp.Q.value = 2.2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0005, t0 + dur);
    o.connect(bp).connect(g).connect(this.out(this.bus[bus]));
    o.start(t0);
    o.stop(t0 + dur + 0.02);
  }

  /** Street dog: one to three gruff "woof"s. */
  bark(volume = 0.2) {
    const n = 1 + Math.floor(Math.random() * 3);
    const p = 0.85 + Math.random() * 0.35;
    for (let i = 0; i < n; i++) {
      this.call(520 * p, 260 * p, 900 * p, 0.16, volume, i * 0.32, "sawtooth", "dogs");
      this.call(1040 * p, 520 * p, 1800 * p, 0.1, volume * 0.35, i * 0.32, "sawtooth", "dogs");
    }
  }

  /** House crow: a harsh "kaa-kaa". */
  caw(volume = 0.08) {
    const n = 1 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) this.call(820, 640, 1500, 0.24, volume, i * 0.38, "square");
  }

  /** Pigeons cooing: soft, low, rolling. */
  coo(volume = 0.05) {
    if (!this.ctx || volume < 0.002) return;
    for (let i = 0; i < 2; i++) this.call(330, 260, 420, 0.35, volume, i * 0.45, "triangle");
  }

  /** One hand clap (taali): a sharp crack with a body to it. */
  clap(volume = 0.25) {
    if (!this.ctx) return;
    this.burst(1900 + Math.random() * 400, 1.0, 0.05, volume);
    this.burst(950 + Math.random() * 150, 0.9, 0.035, volume * 0.6);
  }

  /** Wings clapping as a flock takes off. */
  flutter(volume = 0.12) {
    if (!this.ctx || volume < 0.002) return;
    const out = this.out(this.master);
    for (let i = 0; i < 7; i++) setTimeout(() => this.burst(1400 + Math.random() * 900, 0.9, 0.07, volume * (1 - i / 9), "bandpass", out), i * 55);
  }

  private burst(freq: number, q: number, dur: number, vol: number, type: BiquadFilterType = "bandpass", dest?: AudioNode) {
    if (!this.ctx) return;
    const s = this.ctx.createBufferSource();
    s.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, this.t);
    g.gain.exponentialRampToValueAtTime(0.0001, this.t + dur);
    s.connect(f).connect(g).connect(dest ?? this.out(this.master));
    s.start(this.t, Math.random());
    s.stop(this.t + dur + 0.05);
  }

  footsteps(dt: number, speed: number) {
    if (!this.ctx || speed < 0.3) return;
    this.stepTimer -= dt * (speed > 3 ? 2.6 : 1.7);
    if (this.stepTimer <= 0) {
      this.stepTimer = 1;
      this.burst(900 + Math.random() * 300, 1.2, 0.08, 0.12);
    }
  }

  /** A bus's air door: the hiss of its valve and the leaves meeting with a soft clunk. */
  busDoor() {
    if (!this.ctx) return;
    const town = this.out(this.bus.town);
    this.burst(4200, 0.7, 0.7, 0.1, "highpass", town);
    this.burst(1800, 1.2, 0.35, 0.05, "bandpass", town);
    this.burst(160, 1, 0.16, 0.22, "lowpass", town);
  }

  /** A car's or an auto's door shutting: a dull thunk and the latch. */
  carDoor() {
    if (!this.ctx) return;
    const town = this.out(this.bus.town);
    this.burst(210, 1, 0.14, 0.3, "lowpass", town);
    this.burst(1400, 2, 0.05, 0.06, "bandpass", town);
  }

  /**
   * A boat's motor across the water: a single-cylinder diesel's putt-putt (a low saw, its loudness pulsing at the
   * firing rate), heard from `where` to 70 m and panned. One runs at a time (the game moves it to the nearest boat
   * with a motor). `set(load)`: 0 idling at anchor .. 1 under way (faster and louder). Null before audio starts.
   */
  boatMotor(where: Where): { set(load: number): void; stop(): void } | null {
    if (!this.ctx || !this.space) return null;
    const ctx = this.ctx;
    const place = this.space.place(where, this.bus.water, { range: 70, seconds: Infinity });
    const level = ctx.createGain();
    level.gain.value = 0;
    const pulse = ctx.createGain();
    pulse.gain.value = 0.55;
    const saw = ctx.createOscillator();
    saw.type = "sawtooth";
    saw.frequency.value = 46;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 320;
    const fire = ctx.createOscillator(); // the putt: the pulse's gain swings with each firing
    fire.type = "square";
    fire.frequency.value = 6;
    const depth = ctx.createGain();
    depth.gain.value = 0.45;
    fire.connect(depth).connect(pulse.gain);
    saw.connect(lp).connect(pulse).connect(level).connect(place.input);
    saw.start();
    fire.start();
    return {
      set: (load: number) => {
        const t = ctx.currentTime;
        const k = Math.max(0, Math.min(1, load));
        level.gain.setTargetAtTime(0.05 + 0.1 * k, t, 0.4);
        fire.frequency.setTargetAtTime(5 + 4 * k, t, 0.6);
        saw.frequency.setTargetAtTime(42 + 14 * k, t, 0.6);
      },
      stop: () => {
        level.gain.setTargetAtTime(0, ctx.currentTime, 0.2);
        saw.stop(ctx.currentTime + 1);
        fire.stop(ctx.currentTime + 1);
        place.stop(1.2);
      },
    };
  }

  crash() {
    this.burst(300, 0.6, 0.5, 0.6, "lowpass");
    this.burst(2400, 0.8, 0.25, 0.3);
  }

  potBreak() {
    this.burst(1600, 2, 0.25, 0.4);
    this.burst(700, 3, 0.15, 0.3);
  }

  chime(up = true) {
    if (!this.ctx) return;
    const notes = up ? [659, 880, 1046] : [440, 349];
    notes.forEach((f, i) => {
      const o = this.ctx!.createOscillator();
      o.type = "triangle";
      o.frequency.value = f;
      const g = this.ctx!.createGain();
      const t0 = this.t + i * 0.09;
      g.gain.setValueAtTime(0, t0);
      g.gain.linearRampToValueAtTime(0.12, t0 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.6);
      o.connect(g).connect(this.master);
      o.start(t0);
      o.stop(t0 + 0.7);
    });
  }

  /** Change one kind of sound effect's volume live (admin page). */
  setSfx(kind: Sfx, v: number) {
    this.sfx[kind] = Math.max(0, v);
    if (this.ctx && this.bus[kind]) this.bus[kind].gain.setTargetAtTime(this.sfx[kind], this.t, 0.1);
  }

  /** Play one example of a kind of sound effect, to hear which it is (admin page). */
  sample(kind: Sfx) {
    if (!this.ctx) return;
    if (kind === "birds") this.koel();
    else if (kind === "dogs") this.bark(0.3);
    else if (kind === "horns") this.horn(0.25);
    else if (kind === "water") for (let i = 0; i < 8; i++) setTimeout(() => this.bloop(1), i * 120);
    else if (kind === "town") {
      const g = this.trafficGain.gain;
      g.setTargetAtTime(0.4, this.t, 0.1);
      setTimeout(() => this.ctx && g.setTargetAtTime(this.trafficLevel, this.t, 0.4), 1800);
    } else if (kind === "radio") this.radio?.preview();
  }

  private koel() {
    if (!this.ctx) return;
    for (let i = 0; i < 3; i++) {
      const o = this.ctx.createOscillator();
      o.type = "sine";
      const t0 = this.t + i * 0.55;
      o.frequency.setValueAtTime(700, t0);
      o.frequency.exponentialRampToValueAtTime(1150 + i * 60, t0 + 0.25);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0, t0);
      g.gain.linearRampToValueAtTime(0.03, t0 + 0.05);
      g.gain.linearRampToValueAtTime(0, t0 + 0.3);
      o.connect(g).connect(this.out(this.bus.birds));
      o.start(t0);
      o.stop(t0 + 0.35);
    }
  }

  private trafficLevel = 0.08;
  /** level 0..1 by nearness to the traffic; at: the nearest vehicle (the hum is heard from its side). */
  setTrafficLevel(level: number, at: Vec3 | null = null) {
    if (!this.ctx) return;
    this.trafficArea?.set(at);
    this.trafficLevel = 0.025 + level * 0.04;
    this.trafficGain.gain.setTargetAtTime(this.trafficLevel, this.t, 0.5);
  }

  /** Dhyana: a soft, slow tanpura drone (Sa-Pa-Sa) that fades in and out. */
  startDhyana() {
    if (!this.ctx || this.dhyana) return;
    const ctx = this.ctx;
    const out = ctx.createGain();
    out.gain.setValueAtTime(0, this.t);
    out.gain.linearRampToValueAtTime(0.2, this.t + 3); // soft: it sits under the breathing
    out.connect(this.master);
    const nodes: AudioScheduledSourceNode[] = [];
    const sa = 130.8;
    for (const [f, a] of [
      [sa * 0.5, 0.07],
      [sa, 0.05],
      [sa * 1.5, 0.035],
      [sa * 2, 0.025],
    ]) {
      const o = ctx.createOscillator();
      o.type = "triangle";
      o.frequency.value = f * (1 + (Math.random() - 0.5) * 0.003);
      const flt = ctx.createBiquadFilter();
      flt.type = "lowpass";
      flt.frequency.value = 700;
      const g = ctx.createGain();
      g.gain.value = a;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.07 + Math.random() * 0.1;
      const lg = ctx.createGain();
      lg.gain.value = a * 0.35;
      lfo.connect(lg).connect(g.gain);
      o.connect(flt).connect(g).connect(out);
      o.start();
      lfo.start();
      nodes.push(o, lfo);
    }
    this.dhyana = {
      stop: () => {
        out.gain.cancelScheduledValues(this.t);
        out.gain.setValueAtTime(out.gain.value, this.t);
        out.gain.linearRampToValueAtTime(0, this.t + 1.5);
        setTimeout(() => {
          for (const n of nodes) n.stop();
          out.disconnect();
        }, 1700);
      },
    };
  }

  private humming: { stop: () => void } | null = null;

  /** Someone humming to himself: an improvised tune in a raga scale (Bhupali / Yaman / Kafi
   *  picked at random), a closed-mouth "mmm" voice with a little vibrato and gliding meend
   *  between notes. Each call makes up a new tune; nothing pre-composed. */
  hum(seconds = 10) {
    if (!this.ctx || this.humming) return;
    const ctx = this.ctx;
    const SCALES = [
      [0, 2, 4, 7, 9, 12, 14], // Bhupali: Sa Re Ga Pa Dha
      [0, 2, 4, 6, 7, 9, 11, 12], // Yaman: tivra Ma
      [0, 2, 3, 5, 7, 9, 10, 12], // Kafi
    ];
    const sc = SCALES[Math.floor(Math.random() * SCALES.length)];
    const sa = 123 + Math.random() * 18; // a young man's Sa
    const t0 = this.t + 0.05;
    const out = ctx.createGain();
    out.gain.value = 0;
    out.connect(this.master);
    const o = ctx.createOscillator();
    o.type = "sawtooth";
    // closed mouth: strong low formant, the rest muffled
    const f1 = ctx.createBiquadFilter();
    f1.type = "lowpass";
    f1.frequency.value = 520;
    f1.Q.value = 3;
    const f2 = ctx.createBiquadFilter();
    f2.type = "lowpass";
    f2.frequency.value = 900;
    const vib = ctx.createOscillator();
    vib.frequency.value = 5.2;
    const vg = ctx.createGain();
    vg.gain.value = 2.2;
    vib.connect(vg).connect(o.frequency);
    o.connect(f1).connect(f2).connect(out);
    // phrases of 4-7 notes that wander by small steps and come home to Sa or Pa, with breaths
    let t = t0;
    let idx = Math.floor(sc.length / 2);
    const end = t0 + seconds;
    while (t < end - 1) {
      const n = 4 + Math.floor(Math.random() * 4);
      for (let i = 0; i < n && t < end - 0.6; i++) {
        const last = i === n - 1;
        if (last) idx = Math.random() < 0.6 ? 0 : sc.indexOf(7) >= 0 ? sc.indexOf(7) : 0;
        else idx = Math.max(0, Math.min(sc.length - 1, idx + [-2, -1, -1, 1, 1, 2, 0][Math.floor(Math.random() * 7)]));
        const f = sa * 2 ** (sc[idx] / 12);
        const d = (last ? 0.9 : [0.3, 0.45, 0.6][Math.floor(Math.random() * 3)]) * (0.9 + Math.random() * 0.2);
        o.frequency.setTargetAtTime(f, t, 0.035); // meend: a short glide into the note
        out.gain.setTargetAtTime(0.11, t, 0.04);
        out.gain.setTargetAtTime(0.085, t + d * 0.5, d * 0.4);
        t += d;
      }
      // breath between phrases
      out.gain.setTargetAtTime(0, t - 0.05, 0.06);
      t += 0.35 + Math.random() * 0.35;
    }
    out.gain.setTargetAtTime(0, Math.min(t, end), 0.1);
    o.start(t0);
    vib.start(t0);
    const stopAt = Math.max(t, end) + 0.6;
    o.stop(stopAt);
    vib.stop(stopAt);
    const timer = setTimeout(() => this.humming && this.humming.stop(), (stopAt - this.t) * 1000);
    this.humming = {
      stop: () => {
        clearTimeout(timer);
        out.gain.cancelScheduledValues(this.t);
        out.gain.setTargetAtTime(0, this.t, 0.08);
        setTimeout(() => out.disconnect(), 600);
        this.humming = null;
      },
    };
  }

  stopHum() {
    this.humming?.stop();
  }

  stopDhyana() {
    this.dhyana?.stop();
    this.dhyana = null;
  }

  /** A soft breath: filtered air rising (in) or falling (out). */
  breath(inhale: boolean, seconds: number) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const n = ctx.createBufferSource();
    n.buffer = this.noiseBuf;
    n.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.Q.value = 0.8;
    bp.frequency.setValueAtTime(inhale ? 500 : 900, this.t);
    bp.frequency.linearRampToValueAtTime(inhale ? 900 : 450, this.t + seconds);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, this.t);
    g.gain.linearRampToValueAtTime(0.035, this.t + seconds * 0.35);
    g.gain.linearRampToValueAtTime(0, this.t + seconds);
    n.connect(bp).connect(g).connect(this.master);
    n.start();
    n.stop(this.t + seconds + 0.1);
  }

  /** Aarti: tanpura-like drone (Sa-Pa), steady bell rhythm, conch swell at the start. Heard from `at` (the
   *  mandir: as loud as ever standing there, fading as Arjun walks away), or everywhere with no place. */
  startAarti(at?: Where) {
    if (!this.ctx || this.aarti) return;
    const ctx = this.ctx;
    const out = ctx.createGain();
    out.gain.setValueAtTime(0, this.t);
    out.gain.linearRampToValueAtTime(0.5, this.t + 2);
    // the aarti carries across the town (40 m), the bells and conch with it
    const place = at && this.space ? this.space.place(at, this.master, { range: 40, seconds: Infinity }) : null;
    out.connect(place ? place.input : this.master);
    const nodes: AudioScheduledSourceNode[] = [];
    const sa = 138.6; // C#3
    for (const [f, a] of [
      [sa, 0.06],
      [sa * 1.5, 0.045],
      [sa * 2, 0.04],
      [sa * 0.5, 0.05],
    ]) {
      const o = ctx.createOscillator();
      o.type = "sawtooth";
      o.frequency.value = f;
      const flt = ctx.createBiquadFilter();
      flt.type = "lowpass";
      flt.frequency.value = 900;
      const g = ctx.createGain();
      g.gain.value = a;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.15 + Math.random() * 0.2;
      const lg = ctx.createGain();
      lg.gain.value = a * 0.4;
      lfo.connect(lg).connect(g.gain);
      o.connect(flt).connect(g).connect(out);
      o.start();
      lfo.start();
      nodes.push(o, lfo);
    }
    // conch (shankh) swell
    const conch = ctx.createOscillator();
    conch.type = "sawtooth";
    conch.frequency.setValueAtTime(sa * 2, this.t);
    conch.frequency.linearRampToValueAtTime(sa * 2.02, this.t + 3);
    const cf = ctx.createBiquadFilter();
    cf.type = "bandpass";
    cf.frequency.value = 600;
    cf.Q.value = 2;
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(0, this.t);
    cg.gain.linearRampToValueAtTime(0.25, this.t + 1.2);
    cg.gain.linearRampToValueAtTime(0, this.t + 3.6);
    conch.connect(cf).connect(cg).connect(out);
    conch.start();
    conch.stop(this.t + 3.8);
    // bell rhythm
    let alive = true;
    const ring = () => {
      if (!alive) return;
      this.bell(0.22, place ? place.input : undefined);
      setTimeout(ring, 700);
    };
    setTimeout(ring, 1500);
    this.aarti = {
      stop: () => {
        alive = false;
        out.gain.linearRampToValueAtTime(0, this.t + 1.5);
        setTimeout(() => nodes.forEach((n) => n.stop()), 1600);
        place?.stop(4); // the last bell rings out
      },
    };
  }

  stopAarti() {
    this.aarti?.stop();
    this.aarti = null;
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.ctx) this.master.gain.value = m ? 0 : 0.6;
  }
}
