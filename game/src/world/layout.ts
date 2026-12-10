import { Vector3 } from "@babylonjs/core";

/**
 * Ratnapur district layout (metres). +Z is north, +X is east. Y is up.
 *
 *   outer buildings
 *   ┌──────────── ring road (centre line at ±RING) ────────────┐
 *   │  park (W)      temple compound (centre)     homes (E)     │
 *   │                plaza + parked car (S of compound)         │
 *   └───────────────────────┬──── junction ────────────────────┘
 *                           │ market street (south): chai, flowers, dairy, cow
 */
export const RING = 50;
export const ROAD_W = 9;
export const WALK_W = 3;
export const WORLD = 100;

export const INNER = RING - ROAD_W / 2; // 45.5: inner kerb
export const OUTER = RING + ROAD_W / 2; // 54.5: outer kerb

export const MARKET = { halfW: ROAD_W / 2, zStart: -OUTER, zEnd: -98 };

export const TEMPLE = {
  compound: { x0: -22, x1: 22, z0: -14, z1: 34 },
  gateHalf: 4,
  platform: { x0: -7, x1: 7, z0: 4, z1: 26, h: 1.2 },
  /** Sanctum zone where shoes matter. */
  sanctum: { x0: -7, x1: 7, z0: 1.5, z1: 26 },
};

export const POI = {
  spawn: new Vector3(0, 0.1, -26),
  spawnYaw: 0,
  priest: new Vector3(2.6, TEMPLE.platform.h, 6.2),
  bell: new Vector3(0, TEMPLE.platform.h + 2.9, 5.2),
  shoeStand: new Vector3(-5.5, 0, -11.5),
  peepal: new Vector3(-14, 0, 9),
  sadhu: new Vector3(-12.3, 0.06, 7.2), // on the courtyard paving (top at 0.06)
  /** Dhyana asana on the peepal chabutro (top at 0.45), facing the temple to the east. */
  dhyana: new Vector3(-12.55, 0.45, 9.7),
  dhyanaYaw: Math.PI / 2,
  car: new Vector3(9, 0.6, -31),
  carYaw: Math.PI,
  dadiStart: new Vector3(-2, 0.1, -44.5),
  dadiEnd: new Vector3(-2, 0.1, -57.5),
  /** Shopkeepers stand behind their counters (shop fronts at |x| = 11, counters at |x| = 9.4). */
  chai: new Vector3(-10.4, 0.05, -61),
  flowers: new Vector3(-10.4, 0.05, -73),
  dairy: new Vector3(10.4, 0.05, -85),
  cow: new Vector3(2.5, 0, -68),
  walletManStart: new Vector3(6, 0.1, -58),
  walletManEnd: new Vector3(6, 0.1, -95),
  aartiView: new Vector3(0, 1.2, 2.5),
  /** Gujarati chabutro (bird-feeding tower) on the plaza, home of the plaza's pigeon flock. */
  chabutro: new Vector3(-8, 0, -33),
};

export const inRect = (p: Vector3, r: { x0: number; x1: number; z0: number; z1: number }, pad = 0) =>
  p.x >= r.x0 - pad && p.x <= r.x1 + pad && p.z >= r.z0 - pad && p.z <= r.z1 + pad;

/** Rounded-rectangle loop (for traffic lanes and sidewalk paths), clockwise seen from above. */
export function loopPath(half: number, corner: number, stepsPerCorner = 6): Vector3[] {
  const pts: Vector3[] = [];
  const c = half - corner;
  const corners = [
    [c, c, 0], // NE: north edge -> east edge
    [c, -c, Math.PI / 2], // SE: east -> south
    [-c, -c, Math.PI], // SW: south -> west
    [-c, c, (3 * Math.PI) / 2], // NW: west -> north
  ];
  for (const [cx, cz, a0] of corners) {
    for (let i = 0; i <= stepsPerCorner; i++) {
      const a = a0 + (Math.PI / 2) * (i / stepsPerCorner);
      pts.push(new Vector3(cx + Math.sin(a) * corner, 0, cz + Math.cos(a) * corner));
    }
  }
  return pts;
}

/** Sample a closed polyline by distance. Returns position and heading (yaw). */
export class LoopSampler {
  readonly length: number;
  private cum: number[] = [];
  constructor(readonly pts: Vector3[], readonly reverse = false) {
    if (reverse) this.pts = [...pts].reverse();
    let L = 0;
    for (let i = 0; i < this.pts.length; i++) {
      this.cum.push(L);
      L += Vector3.Distance(this.pts[i], this.pts[(i + 1) % this.pts.length]);
    }
    this.length = L;
  }
  sample(d: number, out = new Vector3()): { pos: Vector3; yaw: number } {
    d = ((d % this.length) + this.length) % this.length;
    let i = 0;
    while (i < this.cum.length - 1 && this.cum[i + 1] <= d) i++;
    const a = this.pts[i];
    const b = this.pts[(i + 1) % this.pts.length];
    const seg = Vector3.Distance(a, b) || 1;
    const t = (d - this.cum[i]) / seg;
    Vector3.LerpToRef(a, b, t, out);
    return { pos: out, yaw: Math.atan2(b.x - a.x, b.z - a.z) };
  }
}
