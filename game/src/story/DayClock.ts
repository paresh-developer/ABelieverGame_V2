/**
 * Ratnapur's days (story plan S1): a clock that runs dawn, day, dusk and night, and counts the days.
 *
 * The first evening is Mission 1's: twelve minutes of golden hour into the aarti dusk. Once that
 * mission is done the clock takes over from 7:30 pm that night. A game hour passes in a real minute
 * by day; the late night passes three times faster, so it never drags; sleeping at home skips to the
 * morning. The sun climbs in the east, stands in the south at noon and sets in the west.
 */

/** Real seconds per game minute: one game hour a real minute by day. */
const DAY_RATE = 1;
const NIGHT_RATE = 3;

export const SUNRISE = 6.6; // 6:36 am
export const SUNSET = 18.4; // 6:24 pm
/** Noon sun height in degrees (Gujarat, winter). */
const NOON_ELEV = 48;

export interface ClockState {
  day: number;
  /** Minutes since midnight, 0..1440. */
  min: number;
}

export type DayPart = "night" | "dawn" | "morning" | "noon" | "afternoon" | "dusk";

export class DayClock {
  day = 1;
  min = 19.5 * 60;
  /** Off during Mission 1 (its own dusk clock runs the sky). */
  running = false;

  get hour() {
    return this.min / 60;
  }

  /** Real seconds pass; the clock moves on (faster deep in the night). */
  tick(dt: number) {
    if (!this.running) return;
    const h = this.hour;
    const rate = h >= 22 || h < 4.5 ? NIGHT_RATE : DAY_RATE;
    this.min += dt * rate;
    if (this.min >= 1440) {
      this.min -= 1440;
      this.day++;
    }
  }

  /** Sleep until the given hour (the next one coming: tomorrow if it has passed today). */
  sleepUntil(hour: number) {
    const target = hour * 60;
    if (this.min >= target - 1) this.day++;
    this.min = target;
  }

  /** Jump to an hour today (story scenes). */
  setHour(hour: number) {
    this.min = hour * 60;
  }

  /** "Day 2 · 5:10 am" */
  label(): string {
    return `Day ${this.day} · ${clockText(this.min)}`;
  }

  get part(): DayPart {
    return dayPart(this.hour);
  }

  save(): ClockState {
    return { day: this.day, min: Math.round(this.min * 10) / 10 };
  }

  load(s: ClockState | undefined) {
    if (!s) return;
    this.day = Math.max(1, Math.floor(s.day || 1));
    this.min = ((s.min % 1440) + 1440) % 1440;
  }
}

export function clockText(min: number): string {
  const h24 = Math.floor(min / 60) % 24;
  const m = Math.floor(min % 60);
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${h24 < 12 ? "am" : "pm"}`;
}

export function dayPart(h: number): DayPart {
  if (h < 4.75 || h >= 20) return "night";
  if (h < SUNRISE + 0.5) return "dawn";
  if (h < 11.5) return "morning";
  if (h < 14) return "noon";
  if (h < SUNSET - 0.6) return "afternoon";
  return "dusk";
}

/**
 * Where the sun is at an hour: elevation and azimuth in degrees (azimuth from north through east,
 * so 90 east, 180 south, 270 west). Below the horizon at night, lowest at midnight.
 */
export function sunAt(h: number): { elev: number; az: number } {
  const dayLen = SUNSET - SUNRISE;
  if (h >= SUNRISE && h <= SUNSET) {
    const u = (h - SUNRISE) / dayLen; // 0 sunrise .. 1 sunset
    return { elev: Math.sin(u * Math.PI) * NOON_ELEV, az: 112 + u * 136 };
  }
  // night: the sun runs on under the horizon, down to -40° at midnight
  const nightLen = 24 - dayLen;
  const since = (h - SUNSET + 24) % 24; // hours since sunset
  const u = since / nightLen;
  return { elev: -Math.sin(u * Math.PI) * 40, az: 248 + u * (360 - 136) };
}

/**
 * The sky's two old dials from the sun's height, so the whole day reuses the golden-hour palette:
 * `p` 0 is the clear afternoon light, 1 the sun just down (warm dusk or dawn), and `night` blends
 * into moonlight below the horizon.
 */
export function skyDials(elev: number): { p: number; night: number } {
  const p = Math.max(0, Math.min(1, (22 - elev) / 26));
  const night = Math.max(0, Math.min(1, (-4 - elev) / 9));
  return { p, night };
}
