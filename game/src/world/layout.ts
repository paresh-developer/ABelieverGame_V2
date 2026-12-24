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

/** A town bench's seat top over the floor it is built on (District.bench: 8 cm slats on 0.35 m legs: a park bench's
 *  43 cm, the knees at the seat's height for a grown man, the soles flat on the floor), and how far in front of its
 *  middle the backrest's face stands (its local +z: the backrest is 0.21 m behind).
 *  (Its slats were 53 cm up, built on the ground under a footpath: 43 cm over the footpaths, but 49 in the park and 53
 *  on the tekri, where a grown man's feet hung 6-9 cm off the ground.) */
export const BENCH_TOP = 0.43;
export const BENCH_BACK = 0.21;

export const MARKET = { halfW: ROAD_W / 2, zStart: -OUTER, zEnd: -98 };

export const TEMPLE = {
  compound: { x0: -22, x1: 22, z0: -14, z1: 34 },
  gateHalf: 4,
  platform: { x0: -7, x1: 7, z0: 4, z1: 26, h: 1.2 },
  /** The garbhagriha: walls z0..z1 (outer faces), w wide, walls `wall` thick; its floor lies
   *  `drop` m below the mandapa's (three steps down from the threshold). */
  garbha: { z0: 14, z1: 23, w: 8.4, wall: 0.6, drop: 0.45 },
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
  chai: new Vector3(-10.08, 0.05, -61),
  flowers: new Vector3(-10.08, 0.05, -73),
  dairy: new Vector3(10.08, 0.05, -85),
  cow: new Vector3(2.5, 0, -68),
  walletManStart: new Vector3(6, 0.1, -58),
  walletManEnd: new Vector3(6, 0.1, -95),
  aartiView: new Vector3(0, 1.2, 2.5),
  /** Gujarati chabutro (bird-feeding tower) on the plaza, home of the plaza's pigeon flock. */
  chabutro: new Vector3(-8, 0, -33),
};

/**
 * The S.T. bus stand on the south side, east of the bazaar: a long shelter on the footpath with
 * benches and the route board, the depot yard and office behind it (no shops built on x0..x1).
 * The S.T. bus pulls up at the kerb with its middle at `stopX` (outer lane, heading west).
 */
export const BUS_STAND = { x0: 18, x1: 46, z0: -(OUTER + WALK_W), z1: -76, stopX: 31, shelterX0: 21.5, shelterX1: 40.5 };
/** The bus stand's platform paving: its top (the footpath carried back under the shelter; NewTown). */
export const BUS_PLATFORM_Y = 0.1;

/** Where the school bus lets children down: its middle at x on the north road (outer lane, heading east, its door
 *  to the north footpath), and the brother and sister's home, the flats behind the shops there. */
export const SCHOOL_STOP = { x: 6, home: new Vector3(1.6, 0.1, OUTER + WALK_W - 0.45) };

/** Shared between the traffic and the crowd: is the S.T. bus standing at the stand, and where is its door. */
export const BUS = { dwelling: false, door: new Vector3(26.9, 0.1, -(OUTER + 0.4)), arrivals: 0 };

export type TowerKind = "flats" | "office" | "mall";
/**
 * The new town round the old one: apartment blocks of 5-12 storeys, an office tower and a mall,
 * in a second row behind the shops on the north, east and south (the west stays low, so the view
 * from Ratna Tekri runs over it). face: which way the front looks (towards town).
 * `low`: also built on phones.
 */
export const TOWERS: { x: number; z: number; w: number; d: number; floors: number; face: "n" | "s" | "e" | "w"; kind: TowerKind; low?: boolean }[] = [
  // (the rows of shops fill |x| or |z| 58-76 out to 92 along each side, so the towers stand
  // behind them, in the corners beyond them, and clear of the bazaar and the lane to the beach)
  // north, facing south over the shops
  { x: -86, z: 87, w: 12, d: 12, floors: 7, face: "s", kind: "flats" },
  { x: -47, z: 88, w: 12, d: 12, floors: 12, face: "s", kind: "flats", low: true },
  { x: -21, z: 87, w: 24, d: 16, floors: 4, face: "s", kind: "mall", low: true },
  { x: 8, z: 88, w: 14, d: 12, floors: 8, face: "s", kind: "flats" },
  { x: 30, z: 89, w: 12, d: 12, floors: 11, face: "s", kind: "flats", low: true },
  { x: 48, z: 87, w: 16, d: 14, floors: 10, face: "s", kind: "office", low: true },
  { x: 86, z: 86, w: 12, d: 12, floors: 9, face: "s", kind: "flats" },
  // east, facing west
  { x: 88, z: 40, w: 12, d: 12, floors: 9, face: "w", kind: "flats" },
  { x: 88, z: 22, w: 12, d: 12, floors: 6, face: "w", kind: "flats", low: true },
  { x: 88, z: -22, w: 14, d: 12, floors: 10, face: "w", kind: "flats" },
  { x: 88, z: -44, w: 12, d: 12, floors: 8, face: "w", kind: "flats", low: true },
  { x: 86, z: -86, w: 12, d: 12, floors: 12, face: "w", kind: "flats" },
  // south, facing north
  { x: -86, z: -86, w: 12, d: 12, floors: 7, face: "n", kind: "flats" },
  { x: -50, z: -88, w: 12, d: 12, floors: 11, face: "n", kind: "flats", low: true },
  { x: -36, z: -87, w: 10, d: 12, floors: 5, face: "n", kind: "flats" },
  { x: 40, z: -88, w: 12, d: 12, floors: 9, face: "n", kind: "flats", low: true },
];

/** Inside a tower's footprint (with a margin)? */
export const inTower = (x: number, z: number, pad = 2) =>
  TOWERS.some((t) => {
    const ns = t.face === "n" || t.face === "s";
    const hw = (ns ? t.w : t.d) / 2 + pad;
    const hd = (ns ? t.d : t.w) / 2 + pad;
    return Math.abs(x - t.x) < hw && Math.abs(z - t.z) < hd;
  });

export const inRect =(p: Vector3, r: { x0: number; x1: number; z0: number; z1: number }, pad = 0) =>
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
