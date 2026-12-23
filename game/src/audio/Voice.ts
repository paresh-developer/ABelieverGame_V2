import { gujaratiToDevanagari, lang, voiceEnabled } from "../i18n/lang";
import CAST from "./voiceCast.json";
import RECORDED_LIST from "./voiceLines.json";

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

export class Voice {
  private voices: SpeechSynthesisVoice[] = [];
  private readonly ok = typeof window !== "undefined" && "speechSynthesis" in window;
  /** Plays the recorded lines (one at a time, like speech). */
  private readonly clip: HTMLAudioElement | null = typeof Audio !== "undefined" ? new Audio() : null;
  /** Ends the recorded line now playing (its onEnd). */
  private clipEnd: (() => void) | null = null;

  constructor() {
    if (this.clip) this.clip.preload = "auto";
    if (!this.ok && !this.clip) return;
    const load = () => (this.voices = speechSynthesis.getVoices());
    load();
    speechSynthesis.addEventListener("voiceschanged", load);
    // phones (iOS Safari above all) only let speech and sound start from a tap: say nothing, quietly,
    // and play a moment of silence on the recorded lines' element, which unlocks both for the lines
    // that come from the game loop later.
    // A finger's pointerdown is NOT a tap to the browser (only touchend / pointerup / click are): the
    // unlock used to run there, was refused (NotAllowedError) and never tried again, so on an iPhone
    // every recorded line (all the Hindi and Gujarati dialogue) was blocked. It now runs on the
    // finger's lift and keeps trying until the element has really played.
    const EVENTS = ["pointerdown", "pointerup", "touchend", "click", "keydown"] as const;
    let spoke = false;
    let blank = "";
    let trying = false; // one try at a time (pointerup, touchend and click all come from the same tap)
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
      if (!this.clip) return done();
      if (this.clipEnd) return done(); // a line is already playing: the element is unlocked
      if (trying) return;
      trying = true;
      blank ||= silence();
      this.clip.src = blank;
      this.clip.volume = 0;
      this.clip.play().then(done, () => {
        trying = false; // not counted as a tap: try again on the next one
      });
    };
    for (const t of EVENTS) window.addEventListener(t, unlock, true);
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
   * Speak a line (already translated). Calls onEnd when finished; if voice is off or missing,
   * onEnd fires after a reading-time estimate so mouths still stop moving.
   */
  speak(text: string, profile: VoiceProfile, onEnd: () => void, interrupt = true, volume = 1) {
    const fallback = () => setTimeout(onEnd, Math.min(5000, 600 + text.length * 55));
    if (!voiceEnabled()) return fallback();
    const key = profile.voice ? voiceKey(`${profile.voice}|${text}`) : "";
    if (this.clip && RECORDED.has(key)) {
      if (!interrupt && this.busy()) return fallback();
      this.stopClip();
      // cancelling when nothing is queued can swallow the next line on some phones
      if (this.ok && (speechSynthesis.speaking || speechSynthesis.pending)) speechSynthesis.cancel();
      return this.play(key, text, profile, onEnd, volume);
    }
    if (!this.ok) return fallback();
    const voice = this.pick(profile.female);
    // no voices listed yet (iOS fills the list late): still speak, in the language, and let the
    // device choose. Voices listed but none for this language: stay silent rather than read Hindi
    // in an English voice.
    if (!voice && this.voices.length > 0) return fallback();
    if (!interrupt && this.busy()) return fallback();
    this.stopClip();
    // cancelling when nothing is queued can swallow the next line on some phones
    if (speechSynthesis.speaking || speechSynthesis.pending) speechSynthesis.cancel();
    const spoken = (lang() === "gu" ? gujaratiToDevanagari(text) : text).replace(/[“”"…]/g, " ").replace(/₹\s?(\d+)/g, "$1 rupees");
    const u = new SpeechSynthesisUtterance(lang() === "en" ? spoken : spoken.replace(/(\d+) rupees/g, "$1 रुपये"));
    if (voice) u.voice = voice;
    u.lang = voice ? voice.lang : this.tag();
    u.pitch = profile.pitch;
    u.volume = Math.max(0, Math.min(1, volume));
    // the hi-IN voice (used for Hindi and Gujarati) speaks noticeably faster than the English ones
    u.rate = profile.rate * (u.lang.replace(/_/g, "-").toLowerCase().startsWith("hi") ? 0.85 : 1);
    let done = false;
    const end = () => {
      if (done) return;
      done = true;
      onEnd();
    };
    u.onend = end;
    u.onerror = end;
    // some engines never fire onend when cancelled: cap the wait
    setTimeout(end, 4000 + text.length * 140);
    speechSynthesis.speak(u);
  }

  /** Something is being said now (a recording or live speech). */
  private busy() {
    return !!this.clipEnd || (this.ok && speechSynthesis.speaking);
  }

  /** A recorded line; if it cannot play (missing file, blocked), the live voice says it instead. */
  private play(key: string, text: string, profile: VoiceProfile, onEnd: () => void, volume: number) {
    const clip = this.clip!;
    let done = false;
    const end = () => {
      if (done) return;
      done = true;
      clearTimeout(cap);
      if (this.clipEnd === end) this.clipEnd = null;
      clip.onended = clip.onerror = null;
      onEnd();
    };
    const instead = () => {
      if (done) return;
      done = true;
      clearTimeout(cap);
      if (this.clipEnd === end) this.clipEnd = null;
      clip.onended = clip.onerror = null;
      this.speak(text, { ...profile, voice: undefined }, onEnd, true, volume);
    };
    // a line is never longer than this: never leave a mouth moving
    const cap = setTimeout(end, 6000 + text.length * 160);
    this.clipEnd = end;
    clip.onended = end;
    clip.onerror = instead;
    clip.src = `voice/${key}.mp3`;
    clip.volume = Math.max(0, Math.min(1, volume));
    clip.currentTime = 0;
    void clip.play().catch(instead);
  }

  private stopClip() {
    if (!this.clipEnd || !this.clip) return;
    this.clip.pause();
    const end = this.clipEnd;
    this.clipEnd = null;
    end();
  }

  stop() {
    this.stopClip();
    if (this.ok) speechSynthesis.cancel();
  }
}
