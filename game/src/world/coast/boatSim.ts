/**
 * The boats off Ratnapur Chowpatty, as numbers only (no Babylon, so the headless tests run the same water traffic
 * the game draws; Boats.ts puts hulls and crews on these):
 * - wooden fishing boats (hodi) with outboards: moored off the beach, they go out to the fishing grounds, drift there
 *   while the man at the bow casts the net, and come home again; after dark they stay on their moorings;
 * - small rowing boats near the shore: rowed from spot to spot, then anchored with a hand line over the side;
 * - dhow-style sailing boats (vahan) far out, sailing slowly along the horizon;
 * - the tourist launch, on its round from the jetty head out across the bay and back, waiting at the jetty between.
 *
 * Every boat is a capsule (its length and beam). They steer for their marks, give way to whatever is ahead (both
 * turning to starboard, the rule of the road) and slow behind it; then a hard pass pushes apart any two capsules that
 * still touch and pushes any boat off the jetty and out of water too shallow for it, so no boat ever passes through
 * another or the jetty, whatever the steering did. Boat-local frame: +z forward (the bow), +x starboard, +y up from
 * the waterline; yaw as Babylon's rotation.y (forward = (sin yaw, cos yaw)).
 */
import { FERRY_BERTH, JETTY, JETTY_RECTS, ROCKS, depthAt, seaHeight, shoreX } from "./shoreline";

export type BoatKind = "fishing" | "dhow" | "row" | "ferry";
/** What a person aboard is doing: sitting, rowing, casting the net (standing), at the helm or tiller. */
export type Act = "sit" | "row" | "net" | "helm" | "line";

export interface Seat {
  /** boat-local hip point (m): x starboard, y above the waterline, z forward */
  x: number;
  y: number;
  z: number;
  /** facing, relative to the bow */
  yaw: number;
  /** what whoever sits here does by default */
  act: Act;
  /** always taken (the helmsman, the rower) */
  crew?: boolean;
}

export interface KindSpec {
  len: number;
  beam: number;
  /** how deep the hull sits: the boat keeps to water deeper than this */
  draft: number;
  /** cruising speed (m/s) and turn rate (rad/s) */
  cruise: number;
  turn: number;
  accel: number;
  seats: Seat[];
}

const ferrySeats = (): Seat[] => {
  const s: Seat[] = [{ x: 0.5, y: 1.25, z: 2.35, yaw: 0, act: "helm", crew: true }];
  for (let i = 0; i < 6; i++) {
    const z = -4.6 + i * 1.3;
    s.push({ x: -1.35, y: 1.2, z, yaw: Math.PI / 2, act: "sit" }, { x: 1.35, y: 1.2, z, yaw: -Math.PI / 2, act: "sit" });
  }
  return s;
};

export const KINDS: Record<BoatKind, KindSpec> = {
  fishing: {
    len: 9,
    beam: 2.4,
    draft: 0.7,
    cruise: 3.6,
    turn: 0.35,
    accel: 0.6,
    seats: [
      { x: 0.25, y: 0.62, z: -3.55, yaw: 0, act: "helm", crew: true },
      { x: -0.35, y: 0.6, z: -0.6, yaw: 0.4, act: "sit", crew: true },
      { x: 0.05, y: 0.62, z: 2.55, yaw: 0, act: "sit" },
    ],
  },
  row: {
    len: 4.4,
    beam: 1.4,
    draft: 0.3,
    cruise: 1.1,
    turn: 0.5,
    accel: 0.35,
    seats: [
      // the rower faces the stern and pulls the boat bow-first
      { x: 0, y: 0.36, z: 0.15, yaw: Math.PI, act: "row", crew: true },
      { x: 0, y: 0.36, z: -1.35, yaw: 0, act: "sit" },
    ],
  },
  dhow: {
    len: 17,
    beam: 4.6,
    draft: 1.6,
    cruise: 2.4,
    turn: 0.12,
    accel: 0.15,
    seats: [
      { x: 0, y: 1.75, z: -7.2, yaw: 0, act: "helm", crew: true },
      { x: -1.1, y: 1.55, z: -2.4, yaw: 1.2, act: "sit", crew: true },
      { x: 1.0, y: 1.55, z: 2.6, yaw: -2.2, act: "sit" },
    ],
  },
  ferry: { len: 14, beam: 4.2, draft: 1.1, cruise: 4.4, turn: 0.22, accel: 0.5, seats: ferrySeats() },
};

export interface P {
  x: number;
  z: number;
}

type Mode = "go" | "anchor" | "fish" | "dock" | "sail";

export interface Boat {
  id: number;
  kind: BoatKind;
  spec: KindSpec;
  x: number;
  z: number;
  yaw: number;
  speed: number;
  mode: Mode;
  /** where it is heading now, and the marks after it */
  target: P;
  legs: P[];
  /** seconds left at anchor / fishing / at the jetty */
  wait: number;
  /** a fishing boat's mooring and grounds; a rowing boat's anchorage; a dhow's lane (x) */
  home: P;
  ground: P;
  /** which seats are taken, and what each is doing now; arm swing (rad, + forward) and its cycle */
  taken: boolean[];
  act: Act[];
  arm: number[];
  phase: number;
  /** the water under it, for drawing: heave (y of the waterline), pitch (+ bow down) and roll (+ starboard side up) */
  y: number;
  pitch: number;
  roll: number;
  /** 0..1: how big a wake it leaves */
  wake: number;
  /** a lantern after dark */
  lamp: boolean;
  /** seconds spent under way without getting any nearer the mark (it gives up on that mark after a while), and the
   *  nearest it has been */
  stuck: number;
  best: number;
}

export interface SimConfig {
  fishing: number;
  row: number;
  dhow: number;
  ferry: number;
  /** share of the launch's passenger seats taken */
  ferryFull: number;
}

export const CONFIG_HIGH: SimConfig = { fishing: 7, row: 5, dhow: 4, ferry: 1, ferryFull: 0.85 };
export const CONFIG_LOW: SimConfig = { fishing: 3, row: 2, dhow: 2, ferry: 1, ferryFull: 0.5 };

/** The launch's round: out from the jetty head, across the bay to the north, back round to the south, home. */
const FERRY_ROUTE: P[] = [
  { x: JETTY.x2 + 22, z: JETTY.z + 26 },
  { x: 250, z: JETTY.z + 120 },
  { x: 300, z: JETTY.z + 10 },
  { x: 250, z: JETTY.z - 110 },
  { x: JETTY.x2 + 30, z: JETTY.z - 30 },
  { x: JETTY.x2 + 40, z: FERRY_BERTH.z + 6 },
  // lined up with the berth, coming in along the head's north face
  { x: JETTY.x2 + 22, z: FERRY_BERTH.z },
];

/** A seeded random, so the bay is the same every run. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const wrapA = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Half-length of a boat's capsule spine and its radius. */
export function capsule(b: Boat) {
  const r = b.spec.beam / 2;
  return { r, h: Math.max(0, b.spec.len / 2 - r) };
}

/** Closest distance between segments p1-q1 and p2-q2 (2D), and the closest points. */
function segSeg(p1x: number, p1z: number, q1x: number, q1z: number, p2x: number, p2z: number, q2x: number, q2z: number) {
  const d1x = q1x - p1x, d1z = q1z - p1z;
  const d2x = q2x - p2x, d2z = q2z - p2z;
  const rx = p1x - p2x, rz = p1z - p2z;
  const a = d1x * d1x + d1z * d1z;
  const e = d2x * d2x + d2z * d2z;
  const f = d2x * rx + d2z * rz;
  let s = 0;
  let t = 0;
  if (a < 1e-9 && e < 1e-9) {
    s = t = 0;
  } else if (a < 1e-9) {
    t = Math.min(1, Math.max(0, f / e));
  } else {
    const c = d1x * rx + d1z * rz;
    if (e < 1e-9) {
      s = Math.min(1, Math.max(0, -c / a));
    } else {
      const b = d1x * d2x + d1z * d2z;
      const den = a * e - b * b;
      s = den > 1e-9 ? Math.min(1, Math.max(0, (b * f - c * e) / den)) : 0;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = Math.min(1, Math.max(0, -c / a));
      } else if (t > 1) {
        t = 1;
        s = Math.min(1, Math.max(0, (b - c) / a));
      }
    }
  }
  const c1x = p1x + d1x * s, c1z = p1z + d1z * s;
  const c2x = p2x + d2x * t, c2z = p2z + d2z * t;
  return { d: Math.hypot(c1x - c2x, c1z - c2z), c1x, c1z, c2x, c2z };
}

/** The two ends of a boat's capsule spine. */
function spine(b: Boat) {
  const { h } = capsule(b);
  const fx = Math.sin(b.yaw), fz = Math.cos(b.yaw);
  return { ax: b.x - fx * h, az: b.z - fz * h, bx: b.x + fx * h, bz: b.z + fz * h };
}

/** Gap between two boats' hulls (negative when they overlap). */
export function hullGap(a: Boat, b: Boat) {
  const sa = spine(a), sb = spine(b);
  const r = segSeg(sa.ax, sa.az, sa.bx, sa.bz, sb.ax, sb.az, sb.bx, sb.bz);
  return r.d - capsule(a).r - capsule(b).r;
}

/** Closest point of a rectangle to (x, z). */
function rectClosest(R: { x0: number; x1: number; z0: number; z1: number }, x: number, z: number) {
  return { x: Math.min(R.x1, Math.max(R.x0, x)), z: Math.min(R.z1, Math.max(R.z0, z)) };
}

/** Gap between a boat's hull and the jetty (negative when it is in it): sampled along its spine. */
export function jettyGap(b: Boat) {
  const s = spine(b);
  const { r } = capsule(b);
  let best = Infinity;
  for (const R of JETTY_RECTS) {
    for (let i = 0; i <= 8; i++) {
      const u = i / 8;
      const x = s.ax + (s.bx - s.ax) * u, z = s.az + (s.bz - s.az) * u;
      const inside = x > R.x0 && x < R.x1 && z > R.z0 && z < R.z1;
      const c = rectClosest(R, x, z);
      const d = inside ? -Math.min(x - R.x0, R.x1 - x, z - R.z0, R.z1 - z) : Math.hypot(x - c.x, z - c.z);
      best = Math.min(best, d - r);
    }
  }
  return best;
}

/** Does the straight run from a to b cross the jetty (grown by pad)? */
function crossesJetty(ax: number, az: number, bx: number, bz: number, pad: number) {
  for (const R of JETTY_RECTS) {
    const x0 = R.x0 - pad, x1 = R.x1 + pad, z0 = R.z0 - pad, z1 = R.z1 + pad;
    // slab test
    let t0 = 0, t1 = 1;
    const dx = bx - ax, dz = bz - az;
    for (const [p, d, lo, hi] of [[ax, dx, x0, x1], [az, dz, z0, z1]] as const) {
      if (Math.abs(d) < 1e-9) {
        if (p < lo || p > hi) {
          t0 = 2;
          break;
        }
      } else {
        let ta = (lo - p) / d, tb = (hi - p) / d;
        if (ta > tb) [ta, tb] = [tb, ta];
        t0 = Math.max(t0, ta);
        t1 = Math.min(t1, tb);
      }
    }
    if (t0 <= t1) return true;
  }
  return false;
}

/** Near the groyne's rocks (only the rowing boats come in that close). */
function nearRocks(x: number, z: number, pad: number) {
  for (const [rx, rz, rr] of ROCKS) if (Math.hypot(x - rx, z - rz) < rr + pad) return true;
  return false;
}

export class BoatSim {
  readonly boats: Boat[] = [];
  /** seconds since the start (the bob and the crews' movements) */
  time = 0;
  /** 0 by day … 1 after dark: the fishing boats come home and stay; lanterns are lit */
  dark = 0;
  /** the sea's own clock (Landscape.time) and the breeze, for the bob; set each frame by the game */
  seaT = 0;
  gust = 0.4;
  private R: () => number;

  constructor(readonly config: SimConfig = CONFIG_HIGH, seed = 9137) {
    this.R = rng(seed);
    const R = this.R;
    let id = 0;
    const mk = (kind: BoatKind, x: number, z: number, yaw: number, mode: Mode, fill = 0.6): Boat => {
      const spec = KINDS[kind];
      const taken = spec.seats.map((s) => !!s.crew || R() < fill);
      const b: Boat = {
        id: id++, kind, spec, x, z, yaw, speed: 0, mode, target: { x, z }, legs: [], wait: 0, home: { x, z }, ground: { x, z },
        taken, act: spec.seats.map((s) => s.act), arm: spec.seats.map(() => 0), phase: R() * 10, y: 0, pitch: 0, roll: 0, wake: 0, lamp: false, stuck: 0, best: Infinity,
      };
      this.boats.push(b);
      return b;
    };

    // the launch, at the jetty to begin with
    for (let i = 0; i < config.ferry; i++) {
      const b = mk("ferry", FERRY_BERTH.x, FERRY_BERTH.z, FERRY_BERTH.yaw, "dock", config.ferryFull);
      b.wait = 6 + R() * 10;
    }

    // fishing boats: moorings strung along the beach (clear of the jetty and the groyne), grounds far out
    const moorZ: number[] = [];
    for (let z = -150; z <= 160 && moorZ.length < 40; z += 17) {
      if (Math.abs(z - JETTY.z) < 22 || Math.abs(z - ROCKS[0][1]) < 16) continue;
      moorZ.push(z);
    }
    // spread the boats over the moorings
    const step = moorZ.length / Math.max(1, config.fishing);
    for (let i = 0; i < config.fishing; i++) {
      const z = moorZ[Math.floor(i * step + step / 2) % moorZ.length] + (R() - 0.5) * 4;
      const home = { x: shoreX(z) + 26 + R() * 10, z };
      const ground = { x: 230 + R() * 110, z: (R() - 0.5) * 420 };
      // some out at the grounds, some on the way, the rest at home
      const r = i % 3;
      const at = r === 0 ? ground : r === 1 ? { x: (home.x + ground.x) / 2, z: (home.z + ground.z) / 2 } : home;
      const b = mk("fishing", at.x, at.z, Math.PI / 2 + (R() - 0.5), r === 0 ? "fish" : r === 1 ? "go" : "anchor", 0.7);
      b.home = home;
      b.ground = ground;
      b.wait = 10 + R() * 50;
      if (r === 1) b.target = R() < 0.5 ? { ...ground } : { ...home };
    }

    // rowing boats: anchorages in the shallows, spread along the beach either side of the jetty
    for (let i = 0; i < config.row; i++) {
      const p = this.rowSpot(i);
      const b = mk("row", p.x, p.z, R() * Math.PI * 2, i % 2 ? "go" : "anchor", 0.55);
      b.home = p;
      b.wait = 8 + R() * 30;
      b.target = i % 2 ? this.rowSpot(i + 7) : p;
    }

    // dhows far out, in lanes, sailing up and down the coast
    for (let i = 0; i < config.dhow; i++) {
      const x = 330 + (i % 4) * 28 + R() * 8;
      const dir = i % 2 ? 1 : -1;
      const b = mk("dhow", x, (R() - 0.5) * 900, dir > 0 ? 0 : Math.PI, "sail", 0.6);
      b.home = { x, z: 0 };
      b.speed = b.spec.cruise * (0.8 + R() * 0.3);
    }
  }

  /** A spot for a rowing boat: in the shallows (8..38 m out), clear of the jetty and the rocks. */
  private rowSpot(i: number): P {
    const R = this.R;
    for (let k = 0; k < 40; k++) {
      const side = (i + k) % 2 ? 1 : -1;
      const z = JETTY.z + side * (20 + R() * 110);
      const x = shoreX(z) + 9 + R() * 30;
      if (Math.abs(z - JETTY.z) < 16 && x < JETTY.x2 + 12) continue;
      if (nearRocks(x, z, 8)) continue;
      if (depthAt(x, z) < KINDS.row.draft + 0.2) continue;
      if (this.boats.some((b) => Math.hypot(b.home.x - x, b.home.z - z) < 10)) continue;
      return { x, z };
    }
    return { x: shoreX(-20) + 20, z: -20 + i * 9 };
  }

  /** What comes next once a boat has reached its mark or finished waiting. */
  private nextLeg(b: Boat) {
    const R = this.R;
    switch (b.kind) {
      case "ferry":
        if (b.mode === "dock") {
          b.mode = "go";
          b.legs = FERRY_ROUTE.map((p) => ({ ...p }));
          b.target = b.legs.shift()!;
        } else if (b.legs.length) {
          b.target = b.legs.shift()!;
        } else if (b.target.x !== FERRY_BERTH.x || b.target.z !== FERRY_BERTH.z) {
          b.target = { x: FERRY_BERTH.x, z: FERRY_BERTH.z };
        } else {
          b.mode = "dock";
          b.wait = 25 + R() * 15;
        }
        break;
      case "fishing": {
        const atHome = Math.hypot(b.x - b.home.x, b.z - b.home.z) < 6;
        if (b.mode === "go") {
          if (atHome) {
            b.mode = "anchor";
            b.wait = 30 + R() * 40;
          } else {
            b.mode = "fish";
            b.wait = 45 + R() * 50;
          }
        } else if (b.mode === "anchor") {
          if (this.dark > 0.5) {
            b.wait = 20; // after dark they stay in
            break;
          }
          b.mode = "go";
          b.ground = { x: 230 + R() * 110, z: (R() - 0.5) * 420 };
          b.target = { ...b.ground };
        } else {
          b.mode = "go";
          b.target = { ...b.home };
        }
        break;
      }
      case "row":
        if (b.mode === "go") {
          b.mode = "anchor";
          b.wait = 20 + R() * 35;
        } else {
          b.mode = "go";
          b.target = this.rowSpot(Math.floor(R() * 100));
        }
        break;
      case "dhow":
        break;
    }
  }

  /** One step of everyone's steering, then the hard pass that keeps hulls apart and off the jetty. */
  step(dt: number) {
    this.time += dt;
    for (const b of this.boats) this.steer(b, dt);
    for (let it = 0; it < 3; it++) this.resolve();
    for (const b of this.boats) this.pose(b);
  }

  private steer(b: Boat, dt: number) {
    const s = b.spec;
    // ---- what it wants to do
    let wantSpeed = 0;
    let wantYaw = b.yaw;
    if (b.mode === "sail") {
      // dhows: along their lane, turning about at the ends of the coast
      const dir = Math.cos(b.yaw) >= 0 ? 1 : -1;
      if (b.z * dir > 650) {
        // far out of sight in the haze: come back in from the other end
        b.z = -650 * dir;
      }
      wantYaw = dir > 0 ? 0 : Math.PI;
      wantYaw += (b.home.x - b.x) * 0.02;
      wantSpeed = s.cruise;
    } else if (b.mode === "anchor" || b.mode === "dock" || b.mode === "fish") {
      b.wait -= dt;
      // lying to the anchor head to wind (the breeze comes from the east: bow to the east, swinging a little)
      if (b.mode === "anchor") wantYaw = Math.PI / 2 + 0.35 * Math.sin(this.time * 0.07 + b.id);
      if (b.mode === "dock") {
        // held alongside: ease onto the berth exactly
        wantYaw = FERRY_BERTH.yaw;
        b.x += (FERRY_BERTH.x - b.x) * Math.min(1, dt * 0.8);
        b.z += (FERRY_BERTH.z - b.z) * Math.min(1, dt * 0.8);
      }
      if (b.mode === "fish") {
        // drifting with the net out, turning slowly
        wantYaw = b.yaw + 0.05;
        wantSpeed = 0.25;
      }
      if (this.dark > 0.5 && b.kind === "fishing" && b.mode === "fish") b.wait = Math.min(b.wait, 0);
      if (b.wait <= 0) this.nextLeg(b);
    } else {
      // going to a mark: round the jetty head if the jetty is in the way
      let tx = b.target.x, tz = b.target.z;
      const docking = b.kind === "ferry" && b.legs.length === 0 && tx === FERRY_BERTH.x && tz === FERRY_BERTH.z;
      // the launch comes in along the berth line (a point running ahead of it on the line), not straight at the berth
      if (docking) tx = Math.min(b.x, FERRY_BERTH.x + 30) - 14;
      const pad = s.beam / 2 + 2.5;
      if (!docking && crossesJetty(b.x, b.z, tx, tz, s.beam / 2 + 0.1)) {
        // out to the corner of the head on its own side; once past the end of the head, to the corner on the
        // mark's side (from there the way is clear)
        const past = b.x > JETTY.x2 + pad * 0.5;
        const side = (past ? tz : b.z) > JETTY.z ? 1 : -1;
        tx = JETTY.x2 + pad + s.len / 2;
        tz = JETTY.z + side * (JETTY.headW / 2 + pad + s.len / 2);
      }
      const dx = tx - b.x, dz = tz - b.z;
      const toMark = Math.hypot(b.target.x - b.x, b.target.z - b.z);
      const dist = docking ? toMark : Math.hypot(dx, dz);
      wantYaw = Math.atan2(dx, dz);
      const arrive = docking ? 1.2 : Math.max(2.5, s.len * 0.7);
      wantSpeed = Math.min(s.cruise, 0.3 + dist * (b.kind === "ferry" ? 0.25 : 0.35));
      // held up (boxed in, or pressed against something) and getting no nearer: after a while, take the mark as reached
      if (toMark < b.best - 0.5) {
        b.best = toMark;
        b.stuck = 0;
      } else b.stuck += dt;
      const alongside = docking && b.x - FERRY_BERTH.x < 1.5 && Math.abs(b.z - FERRY_BERTH.z) < 2;
      if ((tx === b.target.x && tz === b.target.z && dist < arrive) || alongside || b.stuck > 25) {
        b.stuck = 0;
        b.best = Infinity;
        this.nextLeg(b);
        wantSpeed = 0;
      }
    }
    if (this.dark > 0.5 && b.kind === "fishing" && b.mode === "go" && (b.target.x !== b.home.x || b.target.z !== b.home.z)) {
      b.target = { ...b.home }; // the light is going: head home
    }

    // ---- give way: anything close ahead, turn to starboard and slow
    const fx = Math.sin(b.yaw), fz = Math.cos(b.yaw);
    const rx = fz, rz = -fx; // starboard
    let steer = 0;
    let slow = 1;
    const look = s.len * 1.6 + b.speed * 4;
    for (const o of this.boats) {
      if (o === b) continue;
      const ox = o.x - b.x, oz = o.z - b.z;
      const reach = look + o.spec.len / 2;
      if (ox * ox + oz * oz > reach * reach) continue;
      const f = ox * fx + oz * fz;
      const l = ox * rx + oz * rz;
      const clear = s.beam / 2 + o.spec.beam / 2 + o.spec.len / 2 * Math.abs(Math.sin(o.yaw - b.yaw)) + 2;
      if (f > -s.len * 0.3 && f < reach && Math.abs(l) < clear) {
        const k = 1 - Math.max(0, f) / reach;
        // starboard unless it lies well to starboard already: then pass behind or to port
        steer += (l > clear * 0.35 ? -1 : 1) * k;
        const gap = hullGap(b, o);
        slow = Math.min(slow, Math.max(0, Math.min(1, (gap - 1.2) / (look * 0.5))));
      }
    }
    // the moored, docked and fishing boats keep still; the rest steer round
    if (b.mode === "go" || b.mode === "sail") wantYaw += Math.max(-1, Math.min(1, steer)) * 0.9;
    wantSpeed *= b.mode === "go" || b.mode === "sail" ? 0.25 + 0.75 * slow : 1;

    // ---- turn and speed up / slow down
    const turn = s.turn * (0.6 + 0.4 * Math.min(1, b.speed / Math.max(0.5, s.cruise * 0.4)));
    const da = wrapA(wantYaw - b.yaw);
    // a mark off to the side or behind: ease off and come round on a tight turn rather than circling it
    if (b.mode === "go") wantSpeed *= Math.max(0.3, Math.cos(Math.min(Math.PI / 2, Math.abs(da))));
    const canTurn = b.mode === "dock" ? 0.4 : b.mode === "anchor" ? 0.05 : turn;
    b.yaw = wrapA(b.yaw + Math.max(-canTurn * dt, Math.min(canTurn * dt, da)));
    // rowing: the boat surges on each stroke
    if (b.kind === "row" && b.mode === "go") wantSpeed *= 0.75 + 0.5 * Math.max(0, Math.sin(this.time * 2.6 + b.phase));
    const dv = wantSpeed - b.speed;
    b.speed += Math.max(-s.accel * 1.5 * dt, Math.min(s.accel * dt, dv));
    if (Math.abs(da) > 1.2) b.speed *= 1 - Math.min(1, dt * 0.6); // a sharp turn bleeds speed
    b.x += Math.sin(b.yaw) * b.speed * dt;
    b.z += Math.cos(b.yaw) * b.speed * dt;

    // ---- the people aboard
    this.crew(b);
    b.wake = Math.min(1, b.speed / Math.max(1, s.cruise)) * (b.kind === "row" ? 0.45 : 1);
    b.lamp = this.dark > 0.35 && b.kind !== "row";
  }

  /** What each person aboard is doing now, and their arms (Boats draws it). */
  private crew(b: Boat) {
    const t = this.time + b.phase;
    b.spec.seats.forEach((seat, i) => {
      let act: Act = seat.act;
      let arm = 0.35; // hands on the knees
      if (b.kind === "row" && seat.act === "row") {
        if (b.mode === "go") {
          act = "row";
          // reach forward, catch, pull back to the chest
          const u = (t * 2.6) / (Math.PI * 2);
          const ph = u - Math.floor(u);
          arm = ph < 0.55 ? 1.25 - (ph / 0.55) * 1.15 : 0.1 + ((ph - 0.55) / 0.45) * 1.15;
        } else {
          act = "line"; // a hand line over the side
          arm = 0.9 + 0.08 * Math.sin(t * 0.9);
        }
      } else if (b.kind === "fishing" && i === 2) {
        if (b.mode === "fish") {
          act = "net";
          // a cast every 9 s: gather, swing up, throw out, haul in
          const u = (t / 9) % 1;
          arm = u < 0.25 ? 0.2 + u * 2 : u < 0.35 ? 0.7 + (u - 0.25) * 17 : u < 0.5 ? 2.4 - (u - 0.35) * 6 : 1.5 - (u - 0.5) * 2.4;
        } else act = "sit";
      } else if (seat.act === "helm") {
        arm = 0.75 + 0.05 * Math.sin(t * 0.7);
      } else if (seat.act === "line" || (b.kind === "row" && b.mode !== "go" && i === 1)) {
        act = "line";
        arm = 0.9;
      } else {
        // sitting: now and then a hand goes up (pointing out, shading the eyes)
        arm = 0.35 + 0.4 * Math.max(0, Math.sin(t * 0.23 + i * 1.7)) ** 8;
      }
      b.act[i] = act;
      b.arm[i] = arm;
    });
  }

  /** Push apart any two hulls that touch, push boats off the jetty and out of the shallows. */
  private resolve() {
    const B = this.boats;
    // out of the shallows first: seaward, where the water is deep enough for the hull
    for (const b of B) for (let k = 0; k < 6 && depthAt(b.x, b.z) < b.spec.draft + 0.1; k++) b.x += 0.5;
    const fixed = (b: Boat) => b.mode === "dock" || b.mode === "anchor";
    for (let i = 0; i < B.length; i++)
      for (let j = i + 1; j < B.length; j++) {
        const a = B[i], b = B[j];
        const reach = a.spec.len / 2 + b.spec.len / 2 + 1;
        const dx = b.x - a.x, dz = b.z - a.z;
        if (dx * dx + dz * dz > reach * reach) continue;
        const sa = spine(a), sb = spine(b);
        const r = segSeg(sa.ax, sa.az, sa.bx, sa.bz, sb.ax, sb.az, sb.bx, sb.bz);
        const want = capsule(a).r + capsule(b).r + 0.35;
        if (r.d >= want) continue;
        let nx = r.c2x - r.c1x, nz = r.c2z - r.c1z;
        let n = Math.hypot(nx, nz);
        if (n < 1e-6) {
          nx = dx || 1;
          nz = dz;
          n = Math.hypot(nx, nz);
        }
        nx /= n;
        nz /= n;
        const push = want - r.d;
        // who moves: the one under way gives way to the moored one; two alike share it
        const fa = fixed(a), fb = fixed(b);
        const ka = fa && !fb ? 0 : !fa && fb ? 1 : 0.5;
        a.x -= nx * push * ka;
        a.z -= nz * push * ka;
        b.x += nx * push * (1 - ka);
        b.z += nz * push * (1 - ka);
      }
    for (const b of B) {
      // off the jetty
      for (let k = 0; k < 2; k++) {
        const g = jettyGap(b);
        if (g >= 0.3) break;
        const s = spine(b);
        let best = { d: Infinity, nx: 0, nz: 0 };
        for (const R of JETTY_RECTS)
          for (let i = 0; i <= 8; i++) {
            const u = i / 8;
            const x = s.ax + (s.bx - s.ax) * u, z = s.az + (s.bz - s.az) * u;
            const c = rectClosest(R, x, z);
            const inside = x > R.x0 && x < R.x1 && z > R.z0 && z < R.z1;
            let nx: number, nz: number, d: number;
            if (inside) {
              const m = Math.min(x - R.x0, R.x1 - x, z - R.z0, R.z1 - z);
              d = -m;
              nx = m === x - R.x0 ? -1 : m === R.x1 - x ? 1 : 0;
              nz = nx !== 0 ? 0 : m === z - R.z0 ? -1 : 1;
            } else {
              d = Math.hypot(x - c.x, z - c.z);
              nx = (x - c.x) / (d || 1);
              nz = (z - c.z) / (d || 1);
            }
            if (d < best.d) best = { d, nx, nz };
          }
        const push = 0.3 - g;
        b.x += best.nx * push;
        b.z += best.nz * push;
      }
    }
  }

  /** The bob, pitch and roll from the swell under the hull (and a bit of squat when it goes fast). */
  private pose(b: Boat) {
    const { len, beam } = b.spec;
    const fx = Math.sin(b.yaw), fz = Math.cos(b.yaw);
    const t = this.seaT, g = this.gust;
    const hb = seaHeight(b.x + fx * len * 0.4, b.z + fz * len * 0.4, t, g);
    const hs = seaHeight(b.x - fx * len * 0.4, b.z - fz * len * 0.4, t, g);
    const hp = seaHeight(b.x - fz * beam * 0.5, b.z + fx * beam * 0.5, t, g);
    const hr = seaHeight(b.x + fz * beam * 0.5, b.z - fx * beam * 0.5, t, g);
    const hc = seaHeight(b.x, b.z, t, g);
    // a heavy hull rides through the short chop: average, and damp the angles by size
    const damp = 1 / (1 + len * 0.06);
    b.y = (hb + hs + hp + hr + hc * 2) / 6;
    const sp = b.speed / Math.max(1, b.spec.cruise);
    b.pitch = Math.atan2(hs - hb, len * 0.8) * damp - sp * 0.05;
    b.roll = Math.atan2(hr - hp, beam) * damp * 1.4 + 0.03 * Math.sin(this.time * 0.9 + b.id * 2.1) * (b.kind === "row" ? 1.6 : 1);
  }
}
