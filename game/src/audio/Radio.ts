/**
 * A loud FM radio in an auto-rickshaw, made up as it plays: a filmi-style song (dholak groove,
 * bass, chords and a shehnai / harmonium lead improvising in a raga scale), and between songs a
 * presenter babbling (formant-shaped noise, no real words), a station jingle and a tabla
 * flourish. Everything goes through a cheap speaker: band-limited, a little overdriven, with
 * FM hiss. Nothing is pre-composed and nothing is loaded. Notes are only scheduled while
 * someone can hear it.
 */
export class Radio {
  private out: GainNode;
  private pan: StereoPannerNode;
  private bus: GainNode;
  private hiss: AudioBufferSourceNode;
  private level = 0;
  private next = 0; // ctx time the next beat is due
  private beat = 0;
  private song: Song | null = null;
  private talkUntil = 0;
  private timer: number;

  constructor(
    private ctx: AudioContext,
    dest: AudioNode,
    private noise: AudioBuffer,
  ) {
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.pan = ctx.createStereoPanner();
    this.out.connect(this.pan).connect(dest);
    // the speaker: no lows, no highs, a honky mid bump, gently clipped
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 320;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 3600;
    const mid = ctx.createBiquadFilter();
    mid.type = "peaking";
    mid.frequency.value = 1500;
    mid.gain.value = 6;
    mid.Q.value = 0.8;
    const drive = ctx.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      const x = (i / 255) * 2 - 1;
      curve[i] = Math.tanh(x * 2.2);
    }
    drive.curve = curve;
    this.bus = ctx.createGain();
    this.bus.gain.value = 0.55;
    this.bus.connect(hp).connect(mid).connect(lp).connect(drive).connect(this.out);
    // FM hiss under everything
    this.hiss = ctx.createBufferSource();
    this.hiss.buffer = noise;
    this.hiss.loop = true;
    const hg = ctx.createGain();
    hg.gain.value = 0.025;
    this.hiss.connect(hg).connect(hp);
    this.hiss.start();
    this.timer = window.setInterval(() => this.schedule(), 90);
  }

  /** How loud it is where the listener is (0..1), and from which side (-1..1). */
  set(level: number, pan: number) {
    const t = this.ctx.currentTime;
    if (performance.now() < this.previewUntil) {
      level = Math.max(level, 0.6);
      pan = 0;
    }
    this.out.gain.setTargetAtTime(level * 0.5, t, 0.15);
    this.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), t, 0.15);
    this.level = level;
  }

  private previewUntil = 0;
  /** Play a few seconds as if an auto stood beside you (admin page: hear what this sound is). */
  preview() {
    this.previewUntil = performance.now() + 5000;
    this.set(this.level, 0);
  }

  dispose() {
    clearInterval(this.timer);
    this.hiss.stop();
    this.out.disconnect();
  }

  private schedule() {
    const ctx = this.ctx;
    const now = ctx.currentTime;
    if (this.level < 0.01) {
      // out of earshot: keep the clock moving, schedule nothing
      this.next = now + 0.1;
      return;
    }
    if (this.next < now) this.next = now + 0.05;
    while (this.next < now + 0.35) {
      if (this.next < this.talkUntil) {
        this.presenter(this.next);
        this.next += 0.5;
        continue;
      }
      if (!this.song) this.song = makeSong();
      const s = this.song;
      this.playBeat(s, this.beat, this.next);
      this.beat++;
      this.next += 60 / s.bpm / 2; // eighth notes
      if (this.beat >= s.bars * 8) {
        // song over: the RJ talks a while, a jingle, then the next song
        this.song = null;
        this.beat = 0;
        this.talkUntil = this.next + 4 + Math.random() * 4;
        this.jingle(this.talkUntil - 1.2);
      }
    }
  }

  private tone(f: number, t: number, dur: number, vol: number, type: OscillatorType, filt = 2400, glide = 0, vib = 0) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f * (glide ? 2 ** (-glide / 12) : 1), t);
    if (glide) o.frequency.exponentialRampToValueAtTime(f, t + 0.06);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.012);
    g.gain.setTargetAtTime(vol * 0.7, t + 0.05, dur * 0.4);
    g.gain.setTargetAtTime(0, t + dur, 0.04);
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = filt;
    o.connect(lp).connect(g).connect(this.bus);
    if (vib) {
      const l = ctx.createOscillator();
      l.frequency.value = 5.6;
      const lg = ctx.createGain();
      lg.gain.value = f * vib;
      l.connect(lg).connect(o.frequency);
      l.start(t);
      l.stop(t + dur + 0.25);
    }
    o.start(t);
    o.stop(t + dur + 0.25);
  }

  private hit(t: number, freq: number, q: number, dur: number, vol: number, pitch = 0) {
    const ctx = this.ctx;
    if (pitch) {
      // dholak bass head: a pitched thump that bends down
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(pitch * 1.6, t);
      o.frequency.exponentialRampToValueAtTime(pitch, t + 0.05);
      const g = ctx.createGain();
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(g).connect(this.bus);
      o.start(t);
      o.stop(t + dur + 0.02);
      return;
    }
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = freq;
    bp.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(bp).connect(g).connect(this.bus);
    s.start(t, Math.random() * 1.5, dur + 0.02);
  }

  private playBeat(s: Song, b: number, t: number) {
    const step = b % 8; // eighths in a 4/4 bar
    const bar = Math.floor(b / 8);
    const chord = s.chords[bar % s.chords.length];
    const sa = s.sa;
    const f = (deg: number, oct = 0) => sa * 2 ** ((s.scale[((deg % s.scale.length) + s.scale.length) % s.scale.length] + 12 * (oct + Math.floor(deg / s.scale.length))) / 12);
    // dholak: kaherwa-like groove, dha on 1 and the "and" of 2, ta slaps, a little swing
    const sw = step % 2 ? 0.018 : 0;
    const groove = s.groove;
    if (groove[step] === "D") this.hit(t + sw, 0, 0, 0.28, 0.5, sa / 2);
    if (groove[step] === "T") this.hit(t + sw, 2600, 3, 0.09, 0.35);
    if (groove[step] === "N") this.hit(t + sw, 1300, 6, 0.12, 0.28);
    this.hit(t + sw, 7000, 1, 0.03, 0.07); // shaker on every eighth
    // bass: root on 1, fifth on 3, walking into the next chord
    if (step === 0) this.tone(f(chord, -2), t, 0.35, 0.3, "triangle", 900);
    if (step === 4) this.tone(f(chord + 4, -2), t, 0.3, 0.25, "triangle", 900);
    if (step === 7 && Math.random() < 0.5) this.tone(f(chord + 1, -2), t + sw, 0.15, 0.2, "triangle", 900);
    // chords: harmonium stabs on the off-beats
    if (step % 4 === 2) for (const d of [0, 2, 4]) this.tone(f(chord + d), t + sw, 0.18, 0.06, "sawtooth", 1800);
    // lead: phrases of 2 bars, answer and call; long notes ornamented with meend and vibrato
    const phraseBar = bar % 4;
    const singing = phraseBar < 3 && (s.hook[(bar * 8 + step) % s.hook.length] ?? -99) > -99;
    if (singing && step % s.leadEvery === 0) {
      const deg = s.hook[(bar * 8 + step) % s.hook.length] + (bar % 8 >= 4 ? s.lift : 0);
      const long = step % 4 === 0 && Math.random() < 0.5;
      this.tone(f(deg, 1), t + sw, long ? 0.55 : 0.22, 0.16, s.leadType, 2600, Math.random() < 0.4 ? 1 : 0, long ? 0.012 : 0.004);
    }
    // a fill at the end of every fourth bar
    if (bar % 4 === 3 && step >= 6) {
      this.hit(t + 0.06, 2600, 3, 0.07, 0.3);
      this.hit(t + 0.12, 1300, 6, 0.07, 0.3);
    }
  }

  /** The RJ's chatter: bursts of formant-shaped noise with a talking rhythm and pitch. */
  private presenter(t: number) {
    const ctx = this.ctx;
    for (let k = 0; k < 3; k++) {
      const st = t + k * 0.16 + Math.random() * 0.04;
      const o = ctx.createOscillator();
      o.type = "sawtooth";
      const p = 150 + Math.random() * 60;
      o.frequency.setValueAtTime(p, st);
      o.frequency.linearRampToValueAtTime(p * (0.85 + Math.random() * 0.3), st + 0.14);
      const f1 = ctx.createBiquadFilter();
      f1.type = "bandpass";
      f1.frequency.value = 500 + Math.random() * 500;
      f1.Q.value = 4;
      const f2 = ctx.createBiquadFilter();
      f2.type = "bandpass";
      f2.frequency.value = 1300 + Math.random() * 1000;
      f2.Q.value = 5;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, st);
      g.gain.linearRampToValueAtTime(0.5, st + 0.025);
      g.gain.setTargetAtTime(0, st + 0.09 + Math.random() * 0.05, 0.03);
      o.connect(f1).connect(g);
      o.connect(f2).connect(g);
      g.connect(this.bus);
      o.start(st);
      o.stop(st + 0.3);
    }
  }

  private jingle(t: number) {
    const sa = 220;
    [0, 4, 7, 12, 7, 12].forEach((s, i) => this.tone(sa * 2 ** (s / 12), t + i * 0.11, 0.16, 0.13, "square", 3000));
    for (let i = 0; i < 6; i++) this.hit(t + 0.7 + i * 0.07, i % 2 ? 2600 : 1300, 4, 0.06, 0.3);
  }
}

interface Song {
  bpm: number;
  sa: number;
  scale: number[];
  chords: number[];
  groove: string;
  hook: number[];
  lift: number;
  leadEvery: number;
  leadType: OscillatorType;
  bars: number;
}

/** Makes up a new song: tempo, raga-flavoured scale, chord loop, groove and a hook. */
function makeSong(): Song {
  const R = Math.random;
  const SCALES = [
    [0, 2, 4, 5, 7, 9, 11], // Bilawal (major)
    [0, 2, 3, 5, 7, 9, 10], // Kafi
    [0, 1, 4, 5, 7, 8, 11], // Bhairav
    [0, 2, 4, 5, 7, 9, 10], // Khamaj
  ];
  const scale = SCALES[Math.floor(R() * SCALES.length)];
  const loops = [
    [0, 5, 3, 4],
    [0, 3, 4, 0],
    [5, 3, 0, 4],
    [0, 4, 5, 3],
  ];
  const grooves = ["D.TNDNT.", "D.N.DTN.", "DNT.D.TN"];
  // a hook: 16 eighths, stepwise with a leap or two, rests marked as -99
  const hook: number[] = [];
  let d = Math.floor(R() * 3);
  for (let i = 0; i < 16; i++) {
    if (R() < 0.18) hook.push(-99);
    else {
      d += [-1, -1, 0, 1, 1, 2, -2][Math.floor(R() * 7)];
      d = Math.max(-2, Math.min(7, d));
      hook.push(d);
    }
  }
  return {
    bpm: 92 + Math.floor(R() * 26),
    sa: 196 + R() * 60,
    scale,
    chords: loops[Math.floor(R() * loops.length)],
    groove: grooves[Math.floor(R() * grooves.length)],
    hook,
    lift: R() < 0.5 ? 2 : 0,
    leadEvery: R() < 0.5 ? 1 : 2,
    leadType: R() < 0.5 ? "sawtooth" : "square",
    bars: 16 + Math.floor(R() * 3) * 8,
  };
}
