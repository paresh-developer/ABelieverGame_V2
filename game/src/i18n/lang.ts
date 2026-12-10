import { STRINGS } from "./strings";

/** Dialogue language. UI chrome stays in English; everything characters say is translated. */
export type Lang = "en" | "hi" | "gu";

const KEY = "aBeliever.lang";
const VOICE_KEY = "aBeliever.voice";
const MUSIC_KEY = "aBeliever.music";
const NIGHT_KEY = "aBeliever.night";

export const LANG_LABEL: Record<Lang, string> = {
  en: "English",
  hi: "हिन्दी",
  gu: "ગુજરાતી",
};

let current: Lang = (() => {
  try {
    const v = localStorage.getItem(KEY);
    return v === "hi" || v === "gu" ? v : "en";
  } catch {
    return "en";
  }
})();

let voiceOn: boolean = (() => {
  try {
    return localStorage.getItem(VOICE_KEY) !== "off";
  } catch {
    return true;
  }
})();

export function lang(): Lang {
  return current;
}

export function setLang(l: Lang) {
  current = l;
  try {
    localStorage.setItem(KEY, l);
  } catch {
    /* private mode */
  }
}

export function cycleLang(): Lang {
  const order: Lang[] = ["en", "hi", "gu"];
  setLang(order[(order.indexOf(current) + 1) % order.length]);
  return current;
}

let musicOn: boolean = (() => {
  try {
    return localStorage.getItem(MUSIC_KEY) !== "off";
  } catch {
    return true;
  }
})();

/** The background score (the radio and temple music are part of the world and stay on). */
export function musicEnabled() {
  return musicOn;
}

export function setMusicEnabled(v: boolean) {
  musicOn = v;
  try {
    localStorage.setItem(MUSIC_KEY, v ? "on" : "off");
  } catch {
    /* private mode */
  }
}

export function voiceEnabled() {
  return voiceOn;
}

export function setVoiceEnabled(v: boolean) {
  voiceOn = v;
  try {
    localStorage.setItem(VOICE_KEY, v ? "on" : "off");
  } catch {
    /* private mode */
  }
}

/**
 * Translate an English source string. Strings with ₹ amounts or other numbers are matched
 * with the number replaced by {n}, so "Pay ₹10" and "Pay ₹20" share one entry.
 */
export function tr(en: string, l: Lang = current): string {
  if (l === "en") return en;
  const hit = STRINGS[en];
  if (hit) return hit[l];
  const nums = en.match(/\d+/g);
  if (nums) {
    const key = en.replace(/\d+/g, "{n}");
    const t = STRINGS[key];
    if (t) {
      let i = 0;
      return t[l].replace(/\{n\}/g, () => nums[i++] ?? "");
    }
  }
  return en;
}

/** Gujarati and Devanagari are parallel Unicode blocks, so a Hindi voice can read Gujarati after this shift. */
export function gujaratiToDevanagari(s: string) {
  return s.replace(/[઀-૿]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x180));
}

let nightOn: boolean = (() => {
  try {
    return localStorage.getItem(NIGHT_KEY) === "on";
  } catch {
    return false;
  }
})();

/** Night mode: moonlight, stars and the street lamps on (off: golden hour into dusk). */
export function nightEnabled() {
  return nightOn;
}

export function setNightEnabled(v: boolean) {
  nightOn = v;
  try {
    localStorage.setItem(NIGHT_KEY, v ? "on" : "off");
  } catch {
    /* private mode */
  }
}
