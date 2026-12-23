import type { KarmaState } from "../karma/KarmaSystem";

export interface SaveData {
  version: 1;
  karma: KarmaState;
  money: number;
  health: number;
  missionStep: number;
  flags: Record<string, boolean | number>;
  player: { x: number; y: number; z: number; yaw: number };
  clock: number;
  /** The story after Mission 1: the day clock, the chapters and the Seva Diary. */
  story?: unknown;
  savedAt: string;
}

// ?test in the URL uses a separate save slot (for automated playtests)
const KEY = typeof location !== "undefined" && new URLSearchParams(location.search).has("test") ? "aBeliever.save.test" : "aBeliever.save.v1";

/** Browser localStorage save (stays on this PC). */
export const SaveSystem = {
  has(): boolean {
    try {
      return !!localStorage.getItem(KEY);
    } catch {
      return false;
    }
  },
  load(): SaveData | null {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return null;
      const d = JSON.parse(raw) as SaveData;
      return d.version === 1 ? d : null;
    } catch {
      return null;
    }
  },
  save(d: Omit<SaveData, "version" | "savedAt">) {
    try {
      localStorage.setItem(KEY, JSON.stringify({ ...d, version: 1, savedAt: new Date().toISOString() }));
    } catch {
      /* storage full or disabled: ignore */
    }
  },
  clear() {
    try {
      localStorage.removeItem(KEY);
    } catch {
      /* ignore */
    }
  },
};
