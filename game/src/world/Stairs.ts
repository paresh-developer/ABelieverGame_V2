/**
 * Where the flights of steps are, so a walking body can put each foot on a tread (PersonModel's stair gait) instead
 * of gliding up the walkable ramp the physics uses. A flight runs along x or z from its foot (a0, at height y0)
 * to its top (a1); step i covers [i, i+1) of n equal treads and its top is at y0 + (y1 - y0)(i + 1)/n, so the last
 * tread is level with the landing. Off every flight `at` gives null (level ground: the body's own height).
 */
export interface Flight {
  axis: "x" | "z";
  /** the foot and the top of the flight, along the axis (either order) */
  a0: number;
  a1: number;
  /** the flight's width, across the axis */
  c0: number;
  c1: number;
  /** the ground at the foot and the landing at the top */
  y0: number;
  y1: number;
  n: number;
}

export class Stairs {
  static flights: Flight[] = [];

  static add(f: Flight) {
    Stairs.flights.push(f);
  }

  /** Take a flight away (a bus's door steps when it pulls out). */
  static remove(f: Flight) {
    const i = Stairs.flights.indexOf(f);
    if (i >= 0) Stairs.flights.splice(i, 1);
  }

  static clear() {
    Stairs.flights = [];
  }

  /** The height of the tread under (x, z), or null off every flight. */
  static at(x: number, z: number): number | null {
    for (const f of Stairs.flights) {
      const a = f.axis === "z" ? z : x;
      const c = f.axis === "z" ? x : z;
      if (c < Math.min(f.c0, f.c1) || c > Math.max(f.c0, f.c1)) continue;
      const t = (a - f.a0) / (f.a1 - f.a0);
      if (t < 0 || t >= 1) continue;
      const i = Math.floor(t * f.n);
      return f.y0 + ((f.y1 - f.y0) * (i + 1)) / f.n;
    }
    return null;
  }

  /** Where (x, z) is along a flight it is on or within `margin` of: t (0 at the foot, 1 at the top, outside 0..1 in
   *  the margins) and the flight. Null elsewhere. */
  private static along(x: number, z: number, margin: number): { t: number; f: Flight } | null {
    for (const f of Stairs.flights) {
      const a = f.axis === "z" ? z : x;
      const c = f.axis === "z" ? x : z;
      if (c < Math.min(f.c0, f.c1) - 0.1 || c > Math.max(f.c0, f.c1) + 0.1) continue;
      const t = (a - f.a0) / (f.a1 - f.a0);
      const m = margin / Math.abs(f.a1 - f.a0);
      if (t > -m && t < 1 + m) return { t, f };
    }
    return null;
  }

  /** The ground a foot stands on at (x, z) on or near a flight: the tread there, or the ground at its foot or the
   *  landing at its top in the margins. Null away from every flight. */
  static ground(x: number, z: number, margin = 0.6): number | null {
    const h = Stairs.along(x, z, margin);
    if (!h) return null;
    const { t, f } = h;
    if (t < 0) return f.y0;
    if (t >= 1) return f.y1;
    return f.y0 + ((f.y1 - f.y0) * (Math.floor(t * f.n) + 1)) / f.n;
  }

  /** The flight's even slope at (x, z) (as the physics ramp over it), clamped to its foot and top in the margins:
   *  where a body walking up or down is carried while its feet find the treads. Null away from every flight. */
  static slope(x: number, z: number, margin = 0.6): number | null {
    const h = Stairs.along(x, z, margin);
    if (!h) return null;
    const { t, f } = h;
    return f.y0 + (f.y1 - f.y0) * Math.max(0, Math.min(1, t));
  }

  /** For a stride locked to the treads: where (x, z) is along a flight it is on or near, counted in treads from the
   *  foot (u; tread k covers [k, k+1)), the tread's depth, and the way up the flight (ux, uz). Null elsewhere. */
  static step(x: number, z: number, margin = 0.8): { u: number; tread: number; ux: number; uz: number } | null {
    const h = Stairs.along(x, z, margin);
    if (!h) return null;
    const { t, f } = h;
    const sgn = Math.sign(f.a1 - f.a0);
    return { u: t * f.n, tread: Math.abs(f.a1 - f.a0) / f.n, ux: f.axis === "x" ? sgn : 0, uz: f.axis === "z" ? sgn : 0 };
  }

  /** Is (x, z) on a flight (or just at its foot or top)? */
  static on(x: number, z: number): boolean {
    return Stairs.along(x, z, 0.25) !== null;
  }

  /** Is (x, z) on or within `margin` of a flight? (the stair gait eases in and out there) */
  static near(x: number, z: number, margin = 0.6): boolean {
    for (const f of Stairs.flights) {
      const a = f.axis === "z" ? z : x;
      const c = f.axis === "z" ? x : z;
      if (c < Math.min(f.c0, f.c1) - 0.1 || c > Math.max(f.c0, f.c1) + 0.1) continue;
      if (a > Math.min(f.a0, f.a1) - margin && a < Math.max(f.a0, f.a1) + margin) return true;
    }
    return false;
  }
}
