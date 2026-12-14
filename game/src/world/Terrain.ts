import { Vector3 } from "@babylonjs/core";
import { rng } from "../core/helpers";

/**
 * The ground beyond the town, as plain height functions (no meshes): the ring of rocky hills
 * (Landscape draws it) and Ratna Tekri, the picnic hill to the north-west, with the footpath that
 * winds up round it to the viewpoint on top. District (props, trees), Greenery (tree belts) and
 * Landscape (the meshes and the walkable ground) all read the same numbers.
 */

// ------------------------------------------------------------------ noise

export function hash(x: number, y: number) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
export function vnoise(x: number, y: number) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy);
  const b = hash(ix + 1, iy);
  const c = hash(ix, iy + 1);
  const d = hash(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}
/** Ridged multifractal: sharp crests, worn valleys. */
export function ridged(x: number, y: number) {
  let v = 0;
  let amp = 0.55;
  let w = 1;
  for (let i = 0; i < 6; i++) {
    let n = 1 - Math.abs(vnoise(x, y) * 2 - 1);
    n = n * n * w;
    w = Math.min(1, n * 1.8);
    v += n * amp;
    x = x * 2.03 + 17.3;
    y = y * 2.03 + 5.1;
    amp *= 0.5;
  }
  return v;
}

export const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// ------------------------------------------------------------------ the ring of hills

/** The hills open to the sea on the east: they end in headlands this far either side of +x (radians). */
export const HILL_GAP = 0.62;
const SEED = rng(311)() * 100;

/** Height of the ring of hills at (x, z): just below the town's ground near it, high ridges far off. */
export function hillsY(x: number, z: number) {
  const r = Math.hypot(x, z);
  let a = Math.atan2(z, x);
  if (a < 0) a += Math.PI * 2;
  const gap = HILL_GAP;
  // how far round from the sea: 0 at the headlands, 1 on the far side
  const away = smooth(gap, gap + 0.7, a) * smooth(gap, gap + 0.7, Math.PI * 2 - a);
  // the valley floor near town stays just below the ground; the hills rise behind it
  const env = smooth(135, 300, r) * (0.55 + 0.45 * smooth(250, 600, r));
  const n = ridged(x * 0.0072 + SEED, z * 0.0072 - SEED);
  const big = 0.35 + 0.65 * vnoise(x * 0.0022 + 3, z * 0.0022 - 7);
  let y = -0.35 + env * (n * 190 * big + 8) * (0.3 + 0.7 * away);
  // at the headlands, drop below the sea so the hill mesh ends underwater
  if (away < 0.08 && r > 120) y = Math.min(y, -3 + away * 40);
  return y;
}

// ------------------------------------------------------------------ Ratna Tekri (the picnic hill)

/**
 * A round hill north-west of town, 26 m high, with a flat terrace on top (radius `top`), its foot
 * `r` from the top. Walls keep you within `wall` of the top.
 */
export const HILL = { x: -150, z: 72, h: 26, r: 60, top: 9, wall: 64 };
/** The lane west out of town to the foot of the tekri (centre line, z). */
export const WEST_LANE_Z = 40;
/** Where the lane meets the start of the footpath. */
export const LANE_END_X = -101.5;

/** A wide linear slope with eased ends (C1): 0 → 1 as u goes 0 → 1. */
function ease(u: number) {
  const e = 0.15;
  if (u <= 0) return 0;
  if (u >= 1) return 1;
  if (u < e) return (u * u) / (2 * e * (1 - e));
  if (u > 1 - e) return 1 - ((1 - u) * (1 - u)) / (2 * e * (1 - e));
  return (u - e / 2) / (1 - e);
}

/** The hill's smooth profile at distance d from the top. */
function profile(d: number) {
  const u = Math.max(0, (d - HILL.top) / (HILL.r - HILL.top));
  return HILL.h * (1 - ease(u));
}

/** The hill's own shape at (x, z), with lumps on its slopes (no footpath cut). */
export function tekriY(x: number, z: number) {
  const d = Math.hypot(x - HILL.x, z - HILL.z);
  if (d >= HILL.r) return 0;
  const f = profile(d) / HILL.h;
  const u = Math.max(0, (d - HILL.top) / (HILL.r - HILL.top));
  const lump = (Math.sin(x * 0.11 + z * 0.07) * Math.cos(z * 0.09 - x * 0.05) + (vnoise(x * 0.06, z * 0.06) - 0.5)) * 2.4 * f * (1 - f) * 4 * smooth(0.05, 0.3, u);
  return HILL.h * f + lump;
}

/**
 * The footpath: it leaves the lane at the hill's foot (south-east, towards town) and winds round
 * the hill clockwise, most of a turn, to come onto the top terrace from the north-east. Never
 * steeper than about 1 in 4. Points every ~1.5 m, with the path's height.
 */
export const TRAIL: Vector3[] = (() => {
  const th0 = Math.atan2(WEST_LANE_Z - HILL.z, LANE_END_X - HILL.x);
  const r0 = Math.hypot(WEST_LANE_Z - HILL.z, LANE_END_X - HILL.x);
  const r1 = HILL.top - 2.5;
  const sweep = -1.75 * Math.PI;
  const pts: Vector3[] = [];
  const N = 130;
  for (let i = 0; i <= N; i++) {
    const s = i / N;
    const th = th0 + sweep * s;
    const r = r0 + (r1 - r0) * s;
    pts.push(new Vector3(HILL.x + Math.cos(th) * r, Math.max(0, profile(r)), HILL.z + Math.sin(th) * r));
  }
  return pts;
})();
/** Half the width of the trodden path, and how far its cut blends back into the hillside. */
export const TRAIL_HALF = 1.6;
const TRAIL_BLEND = 2.4;

/** The nearest point of the footpath to (x, z): distance across, its height, and how far along (0..1). */
export function nearTrail(x: number, z: number): { d: number; y: number; s: number } {
  let best = Infinity;
  let by = 0;
  let bs = 0;
  for (let i = 0; i < TRAIL.length - 1; i++) {
    const a = TRAIL[i];
    const b = TRAIL[i + 1];
    const ex = b.x - a.x;
    const ez = b.z - a.z;
    const L2 = ex * ex + ez * ez;
    let t = ((x - a.x) * ex + (z - a.z) * ez) / L2;
    t = Math.max(0, Math.min(1, t));
    const px = a.x + ex * t - x;
    const pz = a.z + ez * t - z;
    const d2 = px * px + pz * pz;
    if (d2 < best) {
      best = d2;
      by = a.y + (b.y - a.y) * t;
      bs = (i + t) / (TRAIL.length - 1);
    }
  }
  return { d: Math.sqrt(best), y: by, s: bs };
}

/**
 * The walkable ground out here: the hills, the tekri and the path cut into its side
 * (flat across, blended back into the slope above and below).
 */
export function terrainY(x: number, z: number) {
  const nat = Math.max(hillsY(x, z), tekriY(x, z));
  const dp = Math.hypot(x - HILL.x, z - HILL.z);
  if (dp > HILL.r + 6) return nat;
  const t = nearTrail(x, z);
  const k = smooth(TRAIL_HALF, TRAIL_HALF + TRAIL_BLEND, t.d);
  return t.y + (nat - t.y) * k;
}

/** A point on the footpath, `s` of the way up (0 at the lane, 1 on the top). */
export function trailAt(s: number): Vector3 {
  const f = Math.max(0, Math.min(1, s)) * (TRAIL.length - 1);
  const i = Math.min(TRAIL.length - 2, Math.floor(f));
  return Vector3.Lerp(TRAIL[i], TRAIL[i + 1], f - i);
}
