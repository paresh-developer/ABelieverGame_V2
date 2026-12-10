import { gujaratiToDevanagari, lang, voiceEnabled } from "../i18n/lang";

/**
 * Spoken dialogue through the operating system's own speech voices (Web Speech API).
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

export function voiceProfile(name: string, female = false): VoiceProfile {
  if (PROFILES[name]) return PROFILES[name];
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return { female, pitch: 0.85 + (h % 40) / 100, rate: 0.95 + (h % 15) / 100 };
}

export class Voice {
  private voices: SpeechSynthesisVoice[] = [];
  private readonly ok = typeof window !== "undefined" && "speechSynthesis" in window;

  constructor() {
    if (!this.ok) return;
    const load = () => (this.voices = speechSynthesis.getVoices());
    load();
    speechSynthesis.addEventListener("voiceschanged", load);
    // phones (iOS Safari above all) only let speech start from a tap: say nothing, quietly, on the
    // first touch or click, which unlocks it for the lines that come from the game loop later
    const unlock = () => {
      window.removeEventListener("pointerdown", unlock, true);
      window.removeEventListener("touchend", unlock, true);
      window.removeEventListener("keydown", unlock, true);
      try {
        const u = new SpeechSynthesisUtterance(" ");
        u.volume = 0;
        speechSynthesis.speak(u);
      } catch {
        /* no speech here */
      }
      load();
    };
    window.addEventListener("pointerdown", unlock, true);
    window.addEventListener("touchend", unlock, true);
    window.addEventListener("keydown", unlock, true);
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
    if (!this.ok || !voiceEnabled()) return fallback();
    const voice = this.pick(profile.female);
    // no voices listed yet (iOS fills the list late): still speak, in the language, and let the
    // device choose. Voices listed but none for this language: stay silent rather than read Hindi
    // in an English voice.
    if (!voice && this.voices.length > 0) return fallback();
    if (!interrupt && speechSynthesis.speaking) return fallback();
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

  stop() {
    if (this.ok) speechSynthesis.cancel();
  }
}
