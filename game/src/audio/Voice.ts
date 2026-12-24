import { gujaratiToDevanagari, lang, voiceEnabled } from "../i18n/lang";
import CAST from "./voiceCast.json";
import RECORDED_LIST from "./voiceLines.json";
import { FADE_S, START_MIN, VoiceSpace, distance, lineGain, type ListenerPose, type Vec3, type VoiceChannel, type VoiceSource } from "./SpatialVoice";

/**
 * Spoken dialogue. Lines recorded ahead of time with local neural voices (scripts/voice/make_voices.py:
 * Piper, Hindi men's and women's voices; every person has their own voice, see voiceCast.json) are
 * played from public/voice/. Anything not recorded (English sentences, new lines) goes through the
 * operating system's own speech voices (Web Speech API).
 * The game itself sends nothing anywhere: voices installed on the device (localService) are
 * preferred; phones often list their built-in voices without that flag (Android), so when no such
 * voice exists for the language the device's own voices for it are used.
 * On this PC: Hindi (Hemant, Kalpana) and Indian English (Ravi, Heera). There is no Gujarati
 * voice, so Gujarati text is shifted into Devanagari letters and read by the Hindi voice.
 * Every line is placed where its speaker stands (SpatialVoice.ts): recorded lines are routed through
 * Web Audio (distance gain + panner, eased every frame); the device's voice gets the volume of its
 * distance as it starts (it cannot be panned).
 */
export interface VoiceProfile {
  female: boolean;
  pitch: number;
  rate: number;
  /** The recorded voice (a key of voiceCast.json "voices"); none: live speech only. */
  voice?: string;
}

const FEMALE_NAMES = /kalpana|heera|zira|hazel|susan|swara|female/i;

const PROFILES: Record<string, VoiceProfile> = {
  Arjun: { female: false, pitch: 1.1, rate: 1.02 },
  "Pandit-ji": { female: false, pitch: 0.82, rate: 0.9 },
  "Sadhu Baba": { female: false, pitch: 0.6, rate: 0.8 },
  Dadi: { female: true, pitch: 1.18, rate: 0.82 },
  "Mehta-bhai": { female: false, pitch: 0.95, rate: 1.0 },
  "Ramesh Chaiwala": { female: false, pitch: 1.05, rate: 1.1 },
  "Kamla-ben": { female: true, pitch: 1.05, rate: 1.0 },
  "Gopal-bhai": { female: false, pitch: 0.88, rate: 0.96 },
};

/** FNV-1a over UTF-16 code units: the recordings' file names (the same as fnv() in make_voices.py). */
export function voiceKey(s: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

const RECORDED = new Set<string>(RECORDED_LIST as string[]);

/** Which recorded voice a speaker has: named people, street-talk labels, then the crowd by name. */
function recordedVoice(name: string, female: boolean): string | undefined {
  const names = CAST.names as Record<string, string>;
  if (names[name]) return names[name];
  const bySex = (CAST.labelsBySex as Record<string, string[]>)[name];
  if (bySex) return bySex[female ? 1 : 0];
  for (const [prefix, pair] of Object.entries(CAST.prefixes as Record<string, string[]>)) if (name.startsWith(prefix)) return pair[female ? 1 : 0];
  // visitors from elsewhere speak English: the device's voice
  if (name.startsWith("Tourist") || name === "Traveller") return undefined;
  const crowd = female ? CAST.crowd.female : CAST.crowd.male;
  return crowd[parseInt(voiceKey(name).slice(-4), 16) % crowd.length];
}

export function voiceProfile(name: string, female = false): VoiceProfile {
  const voice = recordedVoice(name, PROFILES[name]?.female ?? female);
  if (PROFILES[name]) return { ...PROFILES[name], voice };
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return { female, pitch: 0.85 + (h % 40) / 100, rate: 0.95 + (h % 15) / 100, voice };
}

/** A moment of silence (WAV) to unlock the audio element on phones from the first tap. */
function silence() {
  const n = 800;
  const b = new DataView(new ArrayBuffer(44 + n * 2));
  const str = (o: number, t: string) => [...t].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF");
  b.setUint32(4, 36 + n * 2, true);
  str(8, "WAVEfmt ");
  b.setUint32(16, 16, true);
  b.setUint16(20, 1, true);
  b.setUint16(22, 1, true);
  b.setUint32(24, 8000, true);
  b.setUint32(28, 16000, true);
  b.setUint16(32, 2, true);
  b.setUint16(34, 16, true);
  str(36, "data");
  b.setUint32(40, n * 2, true);
  return URL.createObjectURL(new Blob([b.buffer], { type: "audio/wav" }));
}

/** What a Voice can be given instead of the browser's own (the tests use fakes). */
export interface VoiceOptions {
  /** Makes a player element for the recorded lines. */
  audio?: () => HTMLAudioElement;
  /** Whether a recording exists for a key (by default: the list in voiceLines.json). */
  recorded?: (key: string) => boolean;
}

/** Called when a line ends; `cut`: it was cut off (by a newer line, or stop), not said to its end. */
type Ended = (cut?: boolean) => void;

/** The line being said now. */
interface Line {
  text: string;
  src?: VoiceSource;
  base: number;
  /** Loudness now (0..1): the gain it is at, or (spoken by the device) the volume it started at. */
  gain: number;
  /** The distance it was last heard from (m), null: no place. */
  d: number | null;
  /** The recorded line's player (null: the device's own voice reads it). */
  el: HTMLAudioElement | null;
  ch: VoiceChannel | null;
  /** Ends it now (the mouth stops; a recorded line fades out). */
  cut: () => void;
}

export class Voice {
  private voices: SpeechSynthesisVoice[] = [];
  private readonly ok = typeof window !== "undefined" && "speechSynthesis" in window;
  /** Two players for the recorded lines, so a line that is cut off can fade out while the next begins. */
  private readonly clips: HTMLAudioElement[] = [];
  private readonly recorded: (key: string) => boolean;
  /** The line being said, if any. */
  private cur: Line | null = null;
  /** Players fading out, and the timer that pauses each. */
  private readonly fading = new Map<HTMLAudioElement, ReturnType<typeof setTimeout>>();
  /** The voices' Web Audio graph (null until the game's audio has started: lines then play straight from the element). */
  private space: VoiceSpace | null = null;
  private panning: PanningModelType = "HRTF";
  /** Where Arjun hears from (his head, or the car), set every frame. */
  private ears: Vec3 | null = null;

  constructor(opts: VoiceOptions = {}) {
    const make = opts.audio ?? (typeof Audio !== "undefined" ? () => new Audio() : null);
    if (make) for (let i = 0; i < 2; i++) this.clips.push(make());
    for (const c of this.clips) c.preload = "auto";
    this.recorded = opts.recorded ?? ((k) => RECORDED.has(k));
    if (typeof window === "undefined" || (!this.ok && !this.clips.length)) return;
    const load = () => (this.voices = this.ok ? speechSynthesis.getVoices() : []);
    load();
    if (this.ok) speechSynthesis.addEventListener("voiceschanged", load);
    // phones (iOS Safari above all) only let speech and sound start from a tap: say nothing, quietly,
    // and play a moment of silence on the recorded lines' elements, which unlocks them for the lines
    // that come from the game loop later.
    // A finger's pointerdown is NOT a tap to the browser (only touchend / pointerup / click are): the
    // unlock used to run there, was refused (NotAllowedError) and never tried again, so on an iPhone
    // every recorded line (all the Hindi and Gujarati dialogue) was blocked. It now runs on the
    // finger's lift and keeps trying until each element has really played.
    const EVENTS = ["pointerdown", "pointerup", "touchend", "click", "keydown"] as const;
    let spoke = false;
    let blank = "";
    let trying = false; // one try at a time (pointerup, touchend and click all come from the same tap)
    const unlocked = new Set<HTMLAudioElement>();
    const done = () => {
      for (const t of EVENTS) window.removeEventListener(t, unlock, true);
    };
    const unlock = (e: Event) => {
      if (e.type === "pointerdown" && (e as PointerEvent).pointerType !== "mouse") return;
      if (this.ok && !spoke) {
        spoke = true;
        try {
          const u = new SpeechSynthesisUtterance(" ");
          u.volume = 0;
          speechSynthesis.speak(u);
        } catch {
          /* no speech here */
        }
        load();
      }
      // a line already playing on an element means it is unlocked
      for (const c of this.clips) if (this.cur?.el === c || this.fading.has(c)) unlocked.add(c);
      const left = this.clips.filter((c) => !unlocked.has(c));
      if (!left.length) return done();
      if (trying) return;
      trying = true;
      blank ||= silence();
      void Promise.all(
        left.map((c) => {
          c.src = blank;
          c.volume = 0;
          return c.play().then(() => {
            unlocked.add(c);
          });
        }),
      ).then(
        () => {
          trying = false;
          if (unlocked.size === this.clips.length) done();
        },
        () => {
          trying = false; // not counted as a tap: try again on the next one
        },
      );
    };
    for (const t of EVENTS) window.addEventListener(t, unlock, true);
  }

  /**
   * Route the recorded lines through the game's audio context (once it has started, from the first
   * click): from then on they are placed in the world and panned.
   */
  attach(ctx: BaseAudioContext, dest: AudioNode = ctx.destination) {
    if (this.space) return;
    this.space = new VoiceSpace(ctx, dest, this.panning);
  }

  /** HRTF (desktop) or equal-power (low graphics, phones). */
  setPanning(m: PanningModelType) {
    this.panning = m;
    this.space?.setPanning(m);
  }

  /**
   * Every frame: the ears follow the camera, Arjun's head is where distance is measured from, and the
   * line being said is moved to its speaker and eased to its loudness (walking away, it fades).
   */
  update(listener: ListenerPose | null, ears: Vec3 | null) {
    this.ears = ears;
    if (listener) this.space?.setListener(listener);
    const c = this.cur;
    if (!c) return;
    // voices turned off mid-line: it fades out
    if (!voiceEnabled()) return this.stop();
    if (!c.el) return; // the device's own voice: its volume was set when it started
    const at = c.src?.at?.() ?? null;
    this.measure(c);
    if (c.ch && this.space) {
      this.space.place(c.ch, at);
      this.space.level(c.ch, c.gain);
    } else c.el.volume = c.gain;
  }

  /** What is being said and how loud (the gain node's live value when routed): for logs and the admin page. */
  debug() {
    const c = this.cur;
    if (!c) return null;
    return {
      text: c.text,
      own: !!c.src?.own,
      kind: c.el ? "recorded" : "speech",
      distance: c.d === null ? null : Math.round(c.d * 100) / 100,
      gain: Math.round(c.gain * 1000) / 1000,
      node: c.ch ? Math.round(c.ch.gain.gain.value * 1000) / 1000 : null,
      routed: !!c.ch,
    };
  }

  /** How loud a line from `src` at base volume `base` would be heard now. */
  heard(src: VoiceSource | undefined, base = 1) {
    const at = src?.at?.();
    return lineGain(at && this.ears ? distance(at, this.ears) : null, src, base);
  }

  private measure(c: Line) {
    const at = c.src?.at?.();
    c.d = at && this.ears ? distance(at, this.ears) : null;
    c.gain = lineGain(c.d, c.src, c.base);
  }

  /** True when a voice for the current language exists on this PC. */
  available() {
    return this.ok && !!this.pick(false);
  }

  /** BCP-47 tag the lines are spoken in. */
  private tag() {
    return lang() === "en" ? "en-IN" : "hi-IN";
  }

  private pick(female: boolean) {
    if (!this.voices.length) this.voices = speechSynthesis.getVoices();
    // Android reports "hi_IN" (and sometimes "hin-IND"); compare normalised
    const norm = (l: string) => l.replace(/_/g, "-").toLowerCase();
    const want = lang() === "en" ? ["en-in", "en-gb", "en-us", "en"] : ["hi-in", "hi"];
    for (const local of [true, false]) {
      for (const tag of want) {
        const list = this.voices.filter((v) => (!local || v.localService) && (norm(v.lang) === tag || norm(v.lang).startsWith(tag + "-") || (tag === "hi" && norm(v.lang).startsWith("hin"))));
        if (!list.length) continue;
        return list.find((v) => FEMALE_NAMES.test(v.name) === female) ?? list[0];
      }
    }
    return null;
  }

  /**
   * May a new line start now? Arjun's own conversation (interrupt) always may; a passing line only when
   * it can be heard at all, and never over Arjun's conversation; over another passing line only when
   * it is clearly louder (a nearer voice takes over from a faraway one).
   */
  private mayStart(interrupt: boolean, src: VoiceSource | undefined, gain: number) {
    if (interrupt) return true;
    if (src?.at && !src.own && gain < START_MIN) return false;
    const c = this.cur;
    if (!c) return !(this.ok && speechSynthesis.speaking);
    if (c.src?.own || !c.src?.at) return false;
    return gain > c.gain + 0.1;
  }

  /** Whether this exact line has a recording in the speaker's own voice (a mantra is then passed in Devanagari). */
  has(text: string, profile: VoiceProfile) {
    return !!profile.voice && this.clips.length > 0 && this.recorded(voiceKey(`${profile.voice}|${text}`));
  }

  /**
   * A line recorded in pieces (the sankalpa, which is made from today's date): the pieces are said one after another
   * as one line, and a newer line (or stop) cuts off the rest. When any piece has no recording, the device's voice
   * reads `whole` instead.
   */
  speakParts(parts: string[], whole: string, profile: VoiceProfile, onEnd: () => void, interrupt = true, volume = 1, src?: VoiceSource) {
    if (!voiceEnabled() || !parts.length || !parts.every((p) => this.has(p, profile))) return this.speak(whole, profile, onEnd, interrupt, volume, src);
    let i = 0;
    const next: Ended = (cut) => {
      if (cut || i >= parts.length) return onEnd();
      const part = parts[i++];
      this.speak(part, profile, next, i === 1 ? interrupt : true, volume, src);
    };
    next();
  }

  /**
   * Speak a line (already translated). Calls onEnd when finished; if voice is off or missing,
   * onEnd fires after a reading-time estimate so mouths still stop moving.
   * `src` places it: where the speaker is (read every frame) and whether Arjun is in the conversation.
   */
  speak(text: string, profile: VoiceProfile, onEnd: Ended, interrupt = true, volume = 1, src?: VoiceSource) {
    const fallback = () => setTimeout(() => onEnd(), Math.min(5000, 600 + text.length * 55));
    if (!voiceEnabled()) return fallback();
    const gain = this.heard(src, volume);
    const key = profile.voice ? voiceKey(`${profile.voice}|${text}`) : "";
    if (this.clips.length && this.recorded(key)) {
      if (!this.mayStart(interrupt, src, gain)) return fallback();
      this.cutCurrent();
      // cancelling when nothing is queued can swallow the next line on some phones
      if (this.ok && (speechSynthesis.speaking || speechSynthesis.pending)) speechSynthesis.cancel();
      return this.play(key, text, profile, onEnd, volume, src);
    }
    if (!this.ok) return fallback();
    const voice = this.pick(profile.female);
    // no voices listed yet (iOS fills the list late): still speak, in the language, and let the
    // device choose. Voices listed but none for this language: stay silent rather than read Hindi
    // in an English voice.
    if (!voice && this.voices.length > 0) return fallback();
    if (!this.mayStart(interrupt, src, gain)) return fallback();
    this.cutCurrent();
    // cancelling when nothing is queued can swallow the next line on some phones
    if (speechSynthesis.speaking || speechSynthesis.pending) speechSynthesis.cancel();
    const spoken = (lang() === "gu" ? gujaratiToDevanagari(text) : text).replace(/[“”"…]/g, " ").replace(/₹\s?(\d+)/g, "$1 rupees");
    const u = new SpeechSynthesisUtterance(lang() === "en" ? spoken : spoken.replace(/(\d+) rupees/g, "$1 रुपये"));
    if (voice) u.voice = voice;
    u.lang = voice ? voice.lang : this.tag();
    u.pitch = profile.pitch;
    // the device's voice cannot be panned or faded: it is given the loudness of its distance as it starts
    u.volume = gain;
    // the hi-IN voice (used for Hindi and Gujarati) speaks noticeably faster than the English ones
    u.rate = profile.rate * (u.lang.replace(/_/g, "-").toLowerCase().startsWith("hi") ? 0.85 : 1);
    let done = false;
    const line: Line = { text, src, base: volume, gain, d: null, el: null, ch: null, cut: () => end(true) };
    this.measure(line);
    line.gain = gain;
    const end = (cut = false) => {
      if (done) return;
      done = true;
      if (this.cur === line) this.cur = null;
      onEnd(cut);
    };
    u.onend = () => end();
    u.onerror = () => end();
    // some engines never fire onend when cancelled: cap the wait
    setTimeout(() => end(), 4000 + text.length * 140);
    this.cur = line;
    speechSynthesis.speak(u);
  }

  /** A free player: one not fading out (or, both busy, the one that has faded longest, stopped now). */
  private freeClip() {
    const el = this.clips.find((c) => !this.fading.has(c) && c !== this.cur?.el) ?? this.clips.find((c) => c !== this.cur?.el) ?? this.clips[0];
    const t = this.fading.get(el);
    if (t !== undefined) {
      clearTimeout(t);
      this.fading.delete(el);
      el.pause();
    }
    return el;
  }

  /** A recorded line; if it cannot play (missing file, blocked), the live voice says it instead. */
  private play(key: string, text: string, profile: VoiceProfile, onEnd: Ended, volume: number, src?: VoiceSource) {
    const clip = this.freeClip();
    let done = false;
    const line: Line = { text, src, base: volume, gain: 0, d: null, el: clip, ch: null, cut: () => {} };
    const release = () => {
      done = true;
      clearTimeout(cap);
      if (this.cur === line) this.cur = null;
      clip.onended = clip.onerror = null;
    };
    const end = (cut = false) => {
      if (done) return;
      release();
      onEnd(cut);
    };
    const instead = () => {
      if (done) return;
      release();
      this.speak(text, { ...profile, voice: undefined }, onEnd, true, volume, src);
    };
    // cut off by a newer line or by turning voices off: the mouth stops now, the sound fades out
    line.cut = () => {
      if (done) return;
      end(true);
      this.fadeOut(clip, line.ch);
    };
    // a line is never longer than this: never leave a mouth moving
    const cap = setTimeout(() => end(), 6000 + text.length * 160);
    clip.onended = () => end();
    clip.onerror = instead;
    clip.src = `voice/${key}.mp3`;
    this.measure(line);
    if (this.space) {
      try {
        line.ch = this.space.channel(clip);
      } catch {
        line.ch = null; // this element cannot be routed: it plays as it is
      }
    }
    if (line.ch && this.space) {
      clip.volume = 1;
      this.space.place(line.ch, src?.at?.() ?? null);
      this.space.snap(line.ch, line.gain);
    } else clip.volume = line.gain;
    clip.currentTime = 0;
    this.cur = line;
    const p = clip.play();
    if (p) void p.catch(instead);
  }

  /** Fade a player out and pause it once silent. */
  private fadeOut(el: HTMLAudioElement, ch: VoiceChannel | null) {
    if (!ch || !this.space) {
      el.pause();
      return;
    }
    this.space.level(ch, 0, FADE_S / 4);
    const old = this.fading.get(el);
    if (old !== undefined) clearTimeout(old);
    this.fading.set(
      el,
      setTimeout(() => {
        this.fading.delete(el);
        el.pause();
      }, FADE_S * 1000),
    );
  }

  private cutCurrent() {
    this.cur?.cut();
    this.cur = null;
  }

  stop() {
    const speech = this.cur && !this.cur.el;
    this.cutCurrent();
    if (this.ok && (speech || speechSynthesis.speaking || speechSynthesis.pending)) speechSynthesis.cancel();
  }
}
