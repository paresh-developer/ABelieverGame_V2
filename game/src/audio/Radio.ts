/**
 * A loud FM radio in an auto-rickshaw, made up as it plays. Mostly today's Bollywood sounds:
 * a Punjabi-pop party number (bhangra dhol chaal over a four-on-the-floor kick, 808 bass, claps,
 * a riser into the drop and a synth hook), a romantic ballad (piano and guitar arpeggios, a sung
 * lead with long vibrato), a desi hip-hop track (trap hats, sliding 808, chopped chords); now and
 * then an old filmi song (dholak, harmonium, shehnai). Each modern song has an intro, verses, a
 * build and a chorus that comes back. Original tunes, not real film songs. Between songs a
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
  private hp!: BiquadFilterNode;
  private lp!: BiquadFilterNode;
  /** The station playing (one per radio vehicle) and where each station is in its playlist. */
  private station = -1;
  private stations = new Map<number, { songs: Song[]; at: number }>();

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
    const hp = (this.hp = ctx.createBiquadFilter());
    hp.type = "highpass";
    hp.frequency.value = 190;
    const lp = (this.lp = ctx.createBiquadFilter());
    lp.type = "lowpass";
    lp.frequency.value = 4800;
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

  /**
   * Tune to the radio of the vehicle that is nearest now. Each vehicle has its own station: a
   * playlist of 5-10 songs made from its number (the same songs every time you meet it), which
   * goes on from where it was. An auto has a cheap, honky speaker; a car stereo is fuller.
   */
  tune(station: number, stereo: "auto" | "car") {
    if (station === this.station) return;
    const t = this.ctx.currentTime;
    // leave the old station where it was: its next song plays when we come back
    if (this.station >= 0 && this.song) {
      const st = this.stations.get(this.station);
      if (st) st.at = (st.at + 1) % st.songs.length;
    }
    this.station = station;
    let st = this.stations.get(station);
    if (!st) {
      const R = seeded(station * 7919 + 13);
      const n = 5 + Math.floor(R() * 6);
      st = { songs: Array.from({ length: n }, () => makeSong(R)), at: Math.floor(R() * n) };
      this.stations.set(station, st);
    }
    this.song = st.songs[st.at];
    this.beat = 0;
    this.lastLead = 0;
    this.talkUntil = 0;
    this.hp.frequency.setTargetAtTime(stereo === "car" ? 70 : 190, t, 0.05);
    this.lp.frequency.setTargetAtTime(stereo === "car" ? 7500 : 4800, t, 0.05);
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
      if (!this.song) {
        const st = this.stations.get(this.station);
        if (st) {
          st.at = (st.at + 1) % st.songs.length;
          this.song = st.songs[st.at];
        } else this.song = makeSong(Math.random);
      }
      const s = this.song;
      if (s.style === "classic") this.playBeat(s, this.beat, this.next);
      else this.playModern(s, this.beat, this.next);
      this.beat++;
      this.next += 60 / s.bpm / 2; // eighth notes
      if (this.beat >= (s.style === "classic" ? s.bars : s.sections.length) * 8) {
        // song over: the RJ talks a while, a jingle, then the next song
        this.song = null;
        this.beat = 0;
        this.lastLead = 0;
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

  // ------------------------------------------------------------------ today's Bollywood

  private lastLead = 0;

  private kick(t: number, vol: number) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(160, t);
    o.frequency.exponentialRampToValueAtTime(48, t + 0.12);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.32);
    o.connect(g).connect(this.bus);
    o.start(t);
    o.stop(t + 0.34);
    this.hit(t, 3500, 1, 0.012, vol * 0.25); // the beater's click
  }

  private clap(t: number, vol: number) {
    for (let i = 0; i < 3; i++) this.hit(t + i * 0.011, 1500, 1.2, i === 2 ? 0.14 : 0.02, vol);
  }

  private snare(t: number, vol: number) {
    this.hit(t, 1900, 0.9, 0.16, vol);
    const o = this.ctx.createOscillator();
    o.frequency.setValueAtTime(220, t);
    o.frequency.exponentialRampToValueAtTime(170, t + 0.08);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol * 0.5, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
    o.connect(g).connect(this.bus);
    o.start(t);
    o.stop(t + 0.12);
  }

  private hat(t: number, vol: number, open = false) {
    this.hit(t, 8500, 0.8, open ? 0.16 : 0.03, vol);
  }

  /** An 808: a long sine bass that slides into its note. */
  private sub(f: number, t: number, dur: number, vol: number, from = 0) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(from || f, t);
    if (from) o.frequency.exponentialRampToValueAtTime(f, t + 0.09);
    const o2 = ctx.createOscillator(); // an octave up, so a small speaker still sounds it
    o2.type = "triangle";
    o2.frequency.setValueAtTime((from || f) * 2, t);
    if (from) o2.frequency.exponentialRampToValueAtTime(f * 2, t + 0.09);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.01);
    g.gain.setTargetAtTime(vol * 0.6, t + 0.08, dur * 0.5);
    g.gain.setTargetAtTime(0, t + dur, 0.05);
    const g2 = ctx.createGain();
    g2.gain.value = 0.45;
    o.connect(g);
    o2.connect(g2).connect(g);
    g.connect(this.bus);
    for (const x of [o, o2]) {
      x.start(t);
      x.stop(t + dur + 0.3);
    }
  }

  /** A synth pluck: bright attack, the filter closing fast. */
  private pluck(f: number, t: number, vol: number, dur = 0.22) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = "sawtooth";
    o.frequency.value = f;
    const o2 = ctx.createOscillator();
    o2.type = "sawtooth";
    o2.frequency.value = f * 1.006;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.Q.value = 3;
    lp.frequency.setValueAtTime(4200, t);
    lp.frequency.exponentialRampToValueAtTime(500, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur + 0.1);
    o.connect(lp);
    o2.connect(lp);
    lp.connect(g).connect(this.bus);
    for (const x of [o, o2]) {
      x.start(t);
      x.stop(t + dur + 0.15);
    }
  }

  /** Piano / guitar: a soft tone that rings down. */
  private keys(f: number, t: number, vol: number, dur = 0.9) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = "triangle";
    o.frequency.value = f;
    const o2 = ctx.createOscillator();
    o2.frequency.value = f * 2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    const g2 = ctx.createGain();
    g2.gain.value = 0.25;
    o.connect(g);
    o2.connect(g2).connect(g);
    g.connect(this.bus);
    for (const x of [o, o2]) {
      x.start(t);
      x.stop(t + dur + 0.05);
    }
  }

  /** The singer: a voice-like tone ("aa"), sliding from the last note, vibrato on long notes. */
  private sing(f: number, t: number, dur: number, vol: number, snap: boolean) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = "sawtooth";
    const from = this.lastLead || f;
    o.frequency.setValueAtTime(from, t);
    // auto-tuned pop snaps to the note; a ballad singer glides
    o.frequency.exponentialRampToValueAtTime(f, t + (snap ? 0.035 : 0.12));
    this.lastLead = f;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.04);
    g.gain.setTargetAtTime(vol * 0.8, t + 0.1, 0.3);
    g.gain.setTargetAtTime(0, t + dur, 0.06);
    const out = ctx.createGain();
    out.gain.value = 1;
    for (const [fq, q, a] of [[750, 5, 1], [1180, 7, 0.7], [2600, 9, 0.25]]) {
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = fq;
      bp.Q.value = q;
      const ga = ctx.createGain();
      ga.gain.value = a * 3;
      o.connect(bp).connect(ga).connect(out);
    }
    out.connect(g).connect(this.bus);
    if (dur > 0.35) {
      const l = ctx.createOscillator();
      l.frequency.value = 5.4;
      const lg = ctx.createGain();
      lg.gain.setValueAtTime(0, t);
      lg.gain.linearRampToValueAtTime(f * 0.018, t + Math.min(0.5, dur * 0.6));
      l.connect(lg).connect(o.frequency);
      l.start(t);
      l.stop(t + dur + 0.3);
    }
    o.start(t);
    o.stop(t + dur + 0.3);
  }

  /** The DJ's air horn: three blasts, the last one long. */
  private airHorn(t: number, beat: number) {
    const ctx = this.ctx;
    [[0, 0.12], [beat * 0.5, 0.12], [beat, 0.5]].forEach(([dt, len]) => {
      for (const fq of [466, 587, 698]) {
        const o = ctx.createOscillator();
        o.type = "square";
        o.frequency.setValueAtTime(fq * 0.94, t + dt);
        o.frequency.linearRampToValueAtTime(fq, t + dt + 0.04);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, t + dt);
        g.gain.linearRampToValueAtTime(0.05, t + dt + 0.015);
        g.gain.setTargetAtTime(0, t + dt + len, 0.03);
        o.connect(g).connect(this.bus);
        o.start(t + dt);
        o.stop(t + dt + len + 0.2);
      }
    });
  }

  /** The build before a chorus: rising noise, then a snare roll. */
  private riser(t: number, len: number) {
    const ctx = this.ctx;
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.Q.value = 2;
    bp.frequency.setValueAtTime(400, t);
    bp.frequency.exponentialRampToValueAtTime(6500, t + len);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.35, t + len);
    g.gain.setTargetAtTime(0, t + len, 0.05);
    s.connect(bp).connect(g).connect(this.bus);
    s.start(t);
    s.stop(t + len + 0.3);
  }

  private playModern(s: Song, b: number, t: number) {
    const step = b % 8;
    const bar = Math.floor(b / 8);
    const sec = s.sections[bar];
    let inSec = 0; // bars since this section began
    while (bar - inSec - 1 >= 0 && s.sections[bar - inSec - 1] === sec) inSec++;
    const chord = s.chords[bar % s.chords.length];
    const sa = s.sa;
    const f = (deg: number, oct = 0) => sa * 2 ** ((s.scale[((deg % 7) + 7) % 7] + 12 * (oct + Math.floor(deg / 7))) / 12);
    const beatLen = 60 / s.bpm / 2;
    const chorus = sec === "c";
    const full = chorus || sec === "v";
    const sw = s.style === "hiphop" && step % 2 ? beatLen * 0.12 : 0;

    // ---- drums
    if (s.style === "dj") {
      // a DJ remix: four on the floor, open hats on the off-beats, claps, the dhol riding on top
      if (sec !== "b" && step % 2 === 0) this.kick(t, chorus ? 0.8 : 0.62);
      if (sec !== "i" && step % 2 === 1) this.hat(t, chorus ? 0.14 : 0.1, true);
      if (sec !== "i" && (step === 2 || step === 6)) this.clap(t, 0.36);
      if (chorus && "D.TD.TDT"[step] === "D") this.hit(t, 0, 0, 0.26, 0.45, sa / 2);
      if (chorus && "D.TD.TDT"[step] === "T") this.hit(t, 2400, 3, 0.07, 0.3);
    } else if (s.style === "party") {
      if (sec !== "i" && sec !== "b" && step % 2 === 0) this.kick(t, chorus ? 0.75 : 0.6);
      if (sec === "i" && step === 0) this.kick(t, 0.5);
      if (full && (step === 2 || step === 6)) this.clap(t, 0.35);
      if (full) this.hat(t + beatLen * 0.5, 0.12, step % 2 === 1);
      // the dhol's chaal: dha on 1, the "ta" just before 2, dha on the and of 2...
      const chaal = "D.TD.TDT";
      if (sec !== "o") {
        if (chaal[step] === "D") this.hit(t, 0, 0, 0.3, chorus ? 0.55 : 0.42, sa / 2);
        if (chaal[step] === "T") this.hit(t, 2400, 3, 0.08, chorus ? 0.38 : 0.3);
      }
    } else if (s.style === "hiphop") {
      if (sec !== "b" && sec !== "i" && (step === 0 || step === 3 || (step === 5 && bar % 2))) this.kick(t, 0.7);
      if (sec !== "i" && sec !== "b" && step === 4) this.snare(t, 0.4);
      if (sec !== "i") {
        // trap hats: eighths, with rolls into the bar line
        this.hat(t + sw, 0.11);
        if (step === 7 || (chorus && step === 3)) for (let k = 1; k < 4; k++) this.hat(t + (beatLen * k) / 4, 0.08);
      }
    } else {
      // romantic: a soft kick and rim, brushes; nothing in the intro
      if (sec !== "i" && sec !== "o") {
        if (step === 0 || (chorus && step === 5)) this.kick(t, 0.45);
        if (step === 4) chorus ? this.snare(t, 0.22) : this.hit(t, 3200, 4, 0.05, 0.22);
        if (step % 2 === 1) this.hat(t, 0.05);
      }
    }
    // builds: a rising wash, a snare roll in the last bar, then a beat of silence before the drop
    if (sec === "b") {
      if (inSec === 0 && step === 0) this.riser(t, beatLen * 8 * s.buildBars);
      const lastBar = inSec === s.buildBars - 1;
      if (lastBar && step < 7) for (let k = 0; k < (step < 4 ? 2 : 4); k++) this.snare(t + (beatLen * k) / (step < 4 ? 2 : 4), 0.12 + step * 0.03);
      else if (!lastBar && step % 2 === 0) this.kick(t, 0.35 + inSec * 0.08);
    }
    if (chorus && inSec === 0 && step === 0) {
      this.hit(t, 6000, 0.5, 1.2, 0.3); // crash
      if (s.style === "party" || s.style === "dj") this.sing(f(4, 1), t + beatLen * 0.5, 0.18, 0.16, true); // "Hey!"
      if (s.style === "dj") this.airHorn(t + beatLen * 2, beatLen);
    }

    // ---- bass
    if (sec !== "i" && sec !== "b" && sec !== "o") {
      if (s.style === "romantic") {
        if (step === 0) this.tone(f(chord, -2), t, beatLen * 7, 0.24, "triangle", 700);
      } else if (s.style === "dj") {
        if (step % 2 === 1) this.sub(f(chord, -1), t, beatLen * 0.8, 0.32);
      } else if (step === 0 || (s.style === "party" && step === 3) || (s.style === "hiphop" && step === 3)) {
        const prev = s.chords[(bar + s.chords.length - 1) % s.chords.length];
        this.sub(f(chord, -2), t, step === 0 ? beatLen * 2.6 : beatLen * 1.6, 0.4, s.style === "hiphop" && step === 0 ? f(prev, -2) : 0);
      }
    }

    // ---- chords
    if (s.style === "romantic") {
      // arpeggio up the chord, a note every eighth
      const arp = [0, 2, 4, 7, 9, 7, 4, 2];
      if (sec !== "o" || inSec === 0) this.keys(f(chord + arp[step] - (arp[step] >= 7 ? 0 : 0)), t, 0.1, 1.0);
    } else if (sec !== "b" || inSec < s.buildBars - 1) {
      // off-beat stabs (they pump against the kick)
      const on = s.style === "party" || s.style === "dj" ? step % 2 === 1 : step === 2 || step === 6;
      if (on && sec !== "i") for (const d of [0, 2, 4]) this.pluck(f(chord + d), t + sw, chorus ? 0.05 : 0.035, 0.12);
      if (sec === "i" && step % 4 === 0) for (const d of [0, 2, 4]) this.keys(f(chord + d), t, 0.06, 1.4);
    }

    // ---- melody
    const phrase = chorus ? s.chorusHook : s.verseHook;
    const deg = phrase[(inSec % 4) * 8 + step];
    if (deg !== undefined && deg > -99) {
      const next = phrase[(inSec % 4) * 8 + step + 1];
      const long = next === -99 || next === undefined || (chorus && step % 4 === 0);
      const dur = long ? beatLen * 1.8 : beatLen * 0.9;
      if (sec === "v" || chorus) this.sing(f(deg, chorus ? 1 : 0) * (chorus ? 1 : 2), t + sw, dur, chorus ? 0.12 : 0.1, s.style !== "romantic");
      // the hook doubled on a pluck in the chorus (and teased in the intro)
      if ((chorus && s.style !== "romantic") || (sec === "i" && inSec >= 2)) this.pluck(f(deg, 2), t + sw, 0.06, 0.2);
    }
    // the ballad's chorus answers itself on the piano, high up
    if (s.style === "romantic" && chorus && step === 6) this.keys(f(chord + 4, 2), t, 0.08, 0.8);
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
  style: "classic" | "party" | "romantic" | "hiphop" | "dj";
  /** One letter per bar: i intro, v verse, b build, c chorus, o outro (modern songs). */
  sections: string[];
  buildBars: number;
  verseHook: number[];
  chorusHook: number[];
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

/** A melody of 4 bars (32 eighths): a 1-bar motif, repeated, varied, answered; -99 a rest. */
function motif(R: () => number, lo: number, hi: number, busy: number, held: number): number[] {
  const bar = (start: number) => {
    const out: number[] = [];
    let d = start;
    for (let i = 0; i < 8; i++) {
      if (R() > busy && i % 2 === 1) out.push(-99);
      else {
        d += [-1, -1, 0, 1, 1, 2, -2][Math.floor(R() * 7)];
        d = Math.max(lo, Math.min(hi, d));
        out.push(d);
      }
    }
    // land on a held note
    if (R() < held) {
      out[6] = -99;
      out[7] = -99;
    }
    return out;
  };
  const a = bar(lo + 2);
  const b = bar(lo + 3);
  const a2 = a.slice(0, 5).concat(bar(a[4] > -99 ? a[4] : lo + 2).slice(5));
  return [...a, ...b, ...a2, ...bar(lo + 1)];
}

/** A repeatable random stream (a station's playlist is the same every time). */
function seeded(seed: number) {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) / 4294967296;
  };
}

/** Makes up a new song. Mostly today's styles (party, DJ remix, romantic, hip-hop); one in seven an old filmi number. */
function makeSong(R: () => number): Song {
  const roll = R();
  if (roll > 0.14) {
    const style = roll > 0.68 ? "party" : roll > 0.5 ? "dj" : roll > 0.3 ? "romantic" : "hiphop";
    const minor = [0, 2, 3, 5, 7, 8, 10];
    const desi = [0, 1, 3, 5, 7, 8, 10]; // a Bhairavi colour for the filmi touch
    const major = [0, 2, 4, 5, 7, 9, 11];
    const scale = style === "romantic" ? (R() < 0.5 ? major : minor) : R() < 0.3 ? desi : minor;
    const loops = scale === major ? [[0, 4, 5, 3], [5, 3, 0, 4], [0, 5, 3, 4]] : [[0, 5, 2, 6], [0, 3, 6, 2], [5, 6, 0, 0], [0, 6, 5, 6]];
    const buildBars = style === "romantic" ? 2 : style === "dj" ? 8 : 4;
    const sec = (c: string, n: number) => Array(n).fill(c) as string[];
    const sections =
      style === "romantic"
        ? [...sec("i", 4), ...sec("v", 8), ...sec("b", 2), ...sec("c", 8), ...sec("v", 8), ...sec("b", 2), ...sec("c", 8), ...sec("o", 4)]
        : style === "dj"
          ? [...sec("i", 8), ...sec("b", 8), ...sec("c", 16), ...sec("v", 8), ...sec("b", 8), ...sec("c", 16), ...sec("o", 4)]
          : [...sec("i", 4), ...sec("v", 8), ...sec("b", 4), ...sec("c", 8), ...sec("v", 4), ...sec("b", 4), ...sec("c", 8), ...sec("o", 2)];
    return {
      style,
      sections,
      buildBars,
      verseHook: motif(R, -1, 4, style === "hiphop" ? 0.9 : 0.6, 0.3),
      chorusHook: motif(R, 1, 7, style === "romantic" ? 0.4 : 0.55, 0.6),
      bpm: style === "dj" ? 122 + Math.floor(R() * 8) : style === "party" ? 98 + Math.floor(R() * 8) : style === "hiphop" ? 86 + Math.floor(R() * 8) : 78 + Math.floor(R() * 12),
      sa: 185 + R() * 50,
      scale,
      chords: loops[Math.floor(R() * loops.length)],
      groove: "",
      hook: [],
      lift: 0,
      leadEvery: 1,
      leadType: "sawtooth",
      bars: sections.length,
    };
  }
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
    style: "classic",
    sections: [],
    buildBars: 0,
    verseHook: [],
    chorusHook: [],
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
