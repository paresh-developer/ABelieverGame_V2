/**
 * Settings made on the admin page (admin.html), saved in this browser and read by the game as it
 * starts. Anything not saved falls back to the built-in values below (the shipped game).
 */
export interface AdminSettings {
  /** Everyone's relaxed open hand (see REST_HAND in PersonModel). */
  hands: { c: number; fs: number; wt: number; t: number; i: number; wf: number; wd: number };
  /** The hand that holds someone's hand (Arjun walking Dadi across): curl, thumb, spread, wrist turn. */
  grip: { c: number; t: number; fs: number; wt: number };
  /** The hand on a run: a loose fist (curl, thumb, spread, wrist bend, turn). */
  run: { c: number; t: number; fs: number; wf: number; wt: number };
  /** Arjun's skin shift on his baked texture: tone -1 lighter .. +1 darker, warm -1 cooler .. +1 warmer. */
  skin: { tone: number; warm: number };
  /** Background music loudness (1 = as shipped). */
  music: number;
  /** Tracks (file names without the extension) left out of the playlist. */
  musicOff: string[];
  /** Volume of each kind of sound effect (1 = as made, 0 = off). */
  sfx: { birds: number; dogs: number; horns: number; radio: number; town: number; water: number };
}

/** The shipped values: hands tuned with the user against a standing reference photo. */
export const BUILT_IN: AdminSettings = {
  hands: { c: -0.05, fs: -0.98, wt: -0.47, t: 0.3, i: 0, wf: 0.08, wd: -0.45 },
  grip: { c: 0.62, t: 0.55, fs: -0.98, wt: -0.4 },
  // run: a closed fist, thumb wrapped over the fingers, the wrist turned (wt 0.6) so the thumb is on
  // top and the palm faces in, as a runner holds it (at -0.32 the fist faced forward, fingers showing)
  run: { c: 1.3, t: 0.95, fs: -0.98, wf: 0.15, wt: 0.6 },
  skin: { tone: 0, warm: 0 },
  music: 1,
  musicOff: [],
  sfx: { birds: 1, dogs: 1, horns: 1, radio: 1, town: 1, water: 1 },
};

const KEY = "aBeliever.admin";

function stored(): Partial<AdminSettings> {
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    return raw ? (JSON.parse(raw) as Partial<AdminSettings>) : {};
  } catch {
    return {};
  }
}

/** The settings in force: saved ones over the built-in values. */
export function adminSettings(): AdminSettings {
  const s = stored();
  return {
    hands: { ...BUILT_IN.hands, ...s.hands },
    grip: { ...BUILT_IN.grip, ...s.grip },
    run: { ...BUILT_IN.run, ...s.run },
    skin: { ...BUILT_IN.skin, ...s.skin },
    music: typeof s.music === "number" ? s.music : BUILT_IN.music,
    musicOff: Array.isArray(s.musicOff) ? s.musicOff : [],
    sfx: { ...BUILT_IN.sfx, ...s.sfx },
  };
}

export function saveAdminSettings(s: AdminSettings) {
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(s));
  } catch {
    /* private mode: nothing saved */
  }
}

export function clearAdminSettings() {
  try {
    globalThis.localStorage?.removeItem(KEY);
  } catch {
    /* nothing to clear */
  }
}
