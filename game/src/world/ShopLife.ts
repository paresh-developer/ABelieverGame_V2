import { Color3, Mesh, MeshBuilder, Quaternion, StandardMaterial, TransformNode, Vector3, type AbstractMesh, type Scene } from "@babylonjs/core";
import { angleDiff, atlasPlane, mat, rng } from "../core/helpers";
import { schoolKid } from "../npc/Folk";
import { Npc } from "../npc/Npc";
import { type PersonModel, type PersonSpec, randomTownsperson, skinTone, SKIN } from "../npc/PersonModel";
import { PujaRig, type HandShape } from "../puja/PujaRig";
import {
  type Act, Bazaar, COUNTER, CRATE, type CustomerBody, type Customer, type Gesture, HOLD, type Held, PEOPLE, ROOM_D, SACK_H, SHOPS,
  type Shop, type ShopKind, SPOT_U, STRIP_U, WALL, crateIn, crateOut, outYaw, serveV, toLocal,
} from "./bazaar";
import { paintShutter } from "./ShopFronts";
import { ShopPools, setShopGlow } from "./shopGlow";

/**
 * The bazaar's people and moving things (bazaar.ts is the brain; ShopFronts.ts the shops' static dressing).
 *
 * The keepers are Npcs whose arms the act in hand drives through PujaRig: the palm is put on the point the brain names
 * (the sack, the shelf, the scale, the calculator, the customer's open hand) by the same small solver the puja uses,
 * the hand closes into the shape what it takes needs (a fist round a scoop's handle, a pinch on a note, a flat palm
 * under a parcel), and what is held is seated on the real fingers every frame (the fist's hollow, the pinch, the
 * palm's middle and its normal): the hand carries it. PersonModel eases every joint toward what is asked, so one act
 * flows into the next without a snap; the brain's chains never leave him without a next step.
 *
 * Customers come down from the stair doors as Npcs in the town's bodies, a cloth thela on the left arm; they point,
 * browse, pay (a note pinched out, coins on the palm, the phone held up to the QR card) and take what they bought on
 * the palm before it goes in the bag. Kantilal-bhai's helper boy runs his errands.
 *
 * Phones: Shree Ganesh Sweets and Laxmi Textiles stay shut (their keepers' bodies are not loaded), three customers,
 * no helper boy, no agarbatti smoke; arms are solved only within 22 m of Arjun.
 */

const ease = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
/** in, hold, out: 0 -> 1 by `a`, 1 until `b`, back to 0 by 1 */
const env = (p: number, a = 0.35, b = 0.7) => (p < a ? ease(p / a) : p < b ? 1 : 1 - ease((p - b) / (1 - b)));

/** Hand shape for a hold. */
const TRAY = { c: -0.06, t: -0.05, wt: -1.5, wf: -0.3 };
/** The cutting glass at the lips: the fingers come up round it a little. */
const TRAY_SIP = { c: 0.12, t: 0.2, wt: -1.5, wf: -0.3 };
const SHAPE_OF: Record<string, HandShape> = { fist: "fist", palm: "flat", pinch: "pinch", both: "flat", none: "relax" };

/** The keepers who are not the mission's: their looks (Blender bodies the town already loads). */
const KEEPER_SPECS: Partial<Record<ShopKind, PersonSpec>> = {
  kirana: {
    name: "Kantilal-bhai", glb: "shop_halfshirt", skin: SKIN.brown, top: "#e8e2d2", lower: "#4a4a4a", lowerStyle: "pants", hair: "short",
    hairColour: "#2a2420", beard: "#2a2420", beardStyle: "moustache", belly: 0.4, build: 1.05, extras: ["tilak", "kalava"], accent: "#c0392b",
  },
  sweets: {
    name: "Haridas-bhai", glb: "shop_kurta", skin: skinTone(0.45, 0.1), top: "#f4f1ea", lower: "#f4f1ea", lowerStyle: "pants", hair: "short",
    hairColour: "#8a8580", beard: "#9a958d", beardStyle: "moustache", belly: 0.6, build: 1.1, extras: ["tilak", "glasses"], accent: "#a93226",
  },
  mobile: {
    name: "Raju", glb: "young_man", skin: skinTone(0.55, 0.0), top: "#1abc9c", lower: "#2c3e50", lowerStyle: "pants", hair: "short",
    hairColour: "#141210", beard: "#141210", beardStyle: "stubble", extras: ["kalava"], accent: "#1abc9c",
  },
  medical: {
    name: "Patel-saheb", glb: "biz_tie", skin: skinTone(0.35, 0.1), top: "#fdfefe", lower: "#34495e", lowerStyle: "pants", hair: "short",
    hairColour: "#2a2420", extras: ["glasses"], accent: "#27ae60",
  },
  hardware: {
    name: "Shantilal-kaka", glb: "biz_bundi", skin: skinTone(0.4, 0.15), top: "#d5d8dc", lower: "#f4f1ea", lowerStyle: "dhoti", hair: "short",
    hairColour: "#c9c5bd", beard: "#c9c5bd", beardStyle: "moustache", stoop: 0.05, extras: ["tilak", "glasses"], accent: "#7d3c98",
  },
};

// ---------------------------------------------------------------- bodies

/** A person the bazaar moves: an Npc, as the brain drives it (like the sabzi lane's). */
class NpcBody implements CustomerBody {
  g: Gesture = "none";
  gT = 0;
  private wantYaw: number | null = null;
  /** Npc stops within 0.25 m of a target: it is sent a little past the point and the last steps are taken here */
  private goal: Vector3 | null = null;
  constructor(
    readonly npc: Npc,
    private park: Vector3,
  ) {}
  get x() {
    return this.npc.position.x;
  }
  get z() {
    return this.npc.position.z;
  }
  get visible() {
    return this.npc.model.root.isEnabled();
  }
  walkTo(x: number, z: number) {
    const p = this.npc.position;
    const d = Math.hypot(x - p.x, z - p.z);
    this.goal = new Vector3(x, 0.05, z);
    if (d < 0.03) {
      this.npc.target = null;
      return;
    }
    this.npc.walkTo(this.goal.add(new Vector3((x - p.x) / d, 0, (z - p.z) / d).scaleInPlace(0.24)));
  }
  arrived() {
    return this.npc.target === null && !this.npc.leaping && this.goal === null;
  }
  finish(dt: number) {
    const g = this.goal;
    if (!g || this.npc.target || this.npc.leaping || this.npc.fallenTimer > 0) return;
    const p = this.npc.position;
    const d = Math.hypot(g.x - p.x, g.z - p.z);
    if (d < 0.02) {
      this.goal = null;
      return;
    }
    const step = Math.min(d, this.npc.walkSpeed * 0.6 * dt);
    p.x += ((g.x - p.x) / d) * step;
    p.z += ((g.z - p.z) / d) * step;
  }
  appear(x: number, z: number, yaw: number) {
    this.npc.model.root.setEnabled(true);
    this.npc.target = null;
    this.goal = null;
    this.npc.place(new Vector3(x, 0.05, z), yaw);
  }
  vanish() {
    this.npc.target = null;
    this.goal = null;
    this.npc.model.root.setEnabled(false);
    this.npc.model.tune = null;
    this.npc.place(this.park);
  }
  face(x: number, z: number) {
    const p = this.npc.position;
    const want = Math.atan2(x - p.x, z - p.z);
    if (Math.abs(angleDiff(this.npc.yaw, want)) < 0.12) return;
    if (this.wantYaw !== null && Math.abs(angleDiff(this.wantYaw, want)) < 0.08) return;
    this.wantYaw = want;
    void this.npc.turnTo(new Vector3(x, 0, z)).then(() => (this.wantYaw = null));
  }
  say(text: string, secs: number) {
    if (this.visible) this.npc.say(text, secs);
  }
  gesture(g: Gesture) {
    if (g === this.g) return;
    this.g = g;
    this.gT = 0;
  }
}

// ---------------------------------------------------------------- held things

/** A held thing's shape: boxes, cylinders (about y) and rings, each placed in the thing's own frame (the handle's
 *  middle at the origin for a fist, the base's middle for a palm, the pinch point for a pinch). The contact test builds
 *  its distance fields from the same table (tests/shopHands.test.ts). */
export type PropPart =
  | { k: "box"; w: number; h: number; d: number; x?: number; y?: number; z?: number }
  | { k: "cyl"; dT: number; dB: number; h: number; x?: number; y?: number; z?: number; axis?: "x" | "z" }
  | { k: "ring"; R: number; r: number; y?: number };
export type PropName = Exclude<Held, "none" | "crate">;
export const PROPS: Record<PropName, { col: string; parts: PropPart[] }> = {
  // round a fist's hollow: rods about y (the way through the fist), the rest of the thing beyond the index's edge
  scoop: { col: "#c8ccd0", parts: [{ k: "cyl", dT: 0.018, dB: 0.018, h: 0.15 }, { k: "cyl", dT: 0.09, dB: 0.07, h: 0.07, y: 0.12 }] },
  kettle: { col: "#b0b0b0", parts: [{ k: "cyl", dT: 0.02, dB: 0.02, h: 0.1 }, { k: "cyl", dT: 0.12, dB: 0.15, h: 0.15, x: 0.11, y: 0.0 }] },
  cloth: { col: "#f4d03f", parts: [{ k: "cyl", dT: 0.022, dB: 0.026, h: 0.14 }] },
  // on the palm: standing on it (y out of the palm, z along the fingers)
  phone: { col: "#1d1f24", parts: [{ k: "box", w: 0.07, h: 0.009, d: 0.145, y: 0.0045 }] },
  packet: { col: "#e67e22", parts: [{ k: "box", w: 0.11, h: 0.035, d: 0.16, y: 0.0175 }] },
  parcel: { col: "#d8d2bf", parts: [{ k: "box", w: 0.11, h: 0.06, d: 0.16, y: 0.03 }] },
  box: { col: "#f5b7b1", parts: [{ k: "box", w: 0.15, h: 0.05, d: 0.15, y: 0.025 }] },
  jar: { col: "#c0392b", parts: [{ k: "cyl", dT: 0.06, dB: 0.06, h: 0.13, y: 0.065 }] },
  tin: { col: "#f4d03f", parts: [{ k: "cyl", dT: 0.1, dB: 0.1, h: 0.13, y: 0.065 }] },
  pouch: { col: "#5dade2", parts: [{ k: "box", w: 0.12, h: 0.03, d: 0.17, y: 0.015 }] },
  // (a haar coiled on the palm as it is handed over)
  garland: { col: "#f39c12", parts: [{ k: "ring", R: 0.045, r: 0.02, y: 0.02 }] },
  cone: { col: "#d8d2bf", parts: [{ k: "cyl", dT: 0.09, dB: 0.03, h: 0.11, y: 0.055 }] },
  glass: { col: "#c58b3a", parts: [{ k: "cyl", dT: 0.055, dB: 0.045, h: 0.08, y: 0.04 }] },
  leaf: { col: "#3f7f2a", parts: [{ k: "box", w: 0.06, h: 0.02, d: 0.06, y: 0.01 }] },
  fold: { col: "#c0392b", parts: [{ k: "box", w: 0.2, h: 0.05, d: 0.18, y: 0.025 }] },
  tiffin: { col: "#c8ccd0", parts: [{ k: "cyl", dT: 0.12, dB: 0.12, h: 0.15, y: 0.075 }] },
  coins: { col: "#cfc6a0", parts: [{ k: "cyl", dT: 0.024, dB: 0.024, h: 0.006, y: 0.003 }, { k: "cyl", dT: 0.024, dB: 0.024, h: 0.004, x: 0.012, y: 0.008 }] },
  // in a pinch: thin things across the pinch (y along the fingers, back toward the wrist)
  note: { col: "#a58fc7", parts: [{ k: "box", w: 0.003, h: 0.066, d: 0.135, y: 0.02 }] },
  toffee: { col: "#e74c3c", parts: [{ k: "box", w: 0.012, h: 0.035, d: 0.02 }] },
  strip: { col: "#1f618d", parts: [{ k: "box", w: 0.004, h: 0.2, d: 0.06, y: 0.09 }] },
  pen: { col: "#1f618d", parts: [{ k: "cyl", dT: 0.008, dB: 0.008, h: 0.13, y: 0.03 }] },
  agarbatti: { col: "#5d4037", parts: [{ k: "cyl", dT: 0.004, dB: 0.004, h: 0.22, y: 0.07 }] },
};

/** The small things that pass through hands, built from PROPS (shared materials), one set per person. */
function makeProps(scene: Scene, tag: string): Record<PropName, Mesh> {
  const out = {} as Record<PropName, Mesh>;
  for (const [name, spec] of Object.entries(PROPS) as [PropName, (typeof PROPS)[PropName]][]) {
    const parts = spec.parts.map((p) => {
      let m: Mesh;
      if (p.k === "box") m = MeshBuilder.CreateBox("p", { width: p.w, height: p.h, depth: p.d }, scene);
      else if (p.k === "cyl") {
        m = MeshBuilder.CreateCylinder("p", { diameterTop: p.dT, diameterBottom: p.dB, height: p.h, tessellation: 8 }, scene);
        if (p.axis === "x") m.rotation.z = Math.PI / 2;
        if (p.axis === "z") m.rotation.x = Math.PI / 2;
      } else m = MeshBuilder.CreateTorus("p", { diameter: 2 * p.R, thickness: 2 * p.r, tessellation: 10 }, scene);
      m.position.set(p.k === "ring" ? 0 : p.x ?? 0, p.y ?? 0, p.k === "ring" ? 0 : p.z ?? 0);
      return m;
    });
    const m = parts.length > 1 ? Mesh.MergeMeshes(parts, true)! : parts[0];
    if (parts.length === 1) m.bakeCurrentTransformIntoVertices();
    m.name = `${name}_${tag}`;
    m.material = mat(scene, spec.col);
    m.isPickable = false;
    m.setEnabled(false);
    m.rotationQuaternion = Quaternion.Identity();
    out[name] = m;
  }
  return out;
}

/** Where a hand holds things, now (world). */
interface HandFrame {
  pos: Vector3;
  /** for a fist: the way through it (little finger to index); for a palm: its normal (out of the palm) */
  axis: Vector3;
  /** the way the fingers point (along the hand) */
  along: Vector3;
  /** across the knuckles, little finger to index */
  across?: Vector3;
}

const tmpQ = new Quaternion();
/** The hand's frame for holding something: fist, palm or pinch. Null without finger bones (stand-in bodies). */
export function handFrame(m: PersonModel, side: 0 | 1, how: "fist" | "palm" | "pinch"): HandFrame | null {
  const sk = m.skin;
  if (!sk) return null;
  const B = sk.handBasis(side, tmpQ);
  if (!B) return null;
  const X = Vector3.Right().rotateByQuaternionToRef(B, new Vector3());
  const Y = Vector3.Up().rotateByQuaternionToRef(B, new Vector3());
  const Z = Vector3.Forward().rotateByQuaternionToRef(B, new Vector3());
  if (how === "fist") {
    const g = sk.grip(side)!;
    return { pos: g.pos.clone(), axis: g.axis.clone(), along: Y };
  }
  if (how === "pinch") {
    const p = sk.pinch(side)!;
    return { pos: p.pos.clone(), axis: X, along: Y };
  }
  // (the palm's side: -z of the hand's basis on the right, +z on the left)
  const n = side ? Z.scale(-1) : Z;
  const c = sk.palmCentre(side, new Vector3())!;
  return { pos: c, axis: n, along: Y, across: X };
}

/** How far out of the palm centre (inside the hand, between its bones) a thing's base sits: a flat thing rests on the
 *  high points of an open hand, the thumb's ball and the finger pads, not in its hollow (measured, tests/shopHands). */
export const PALM_LIFT = 0.034;
/** ...and toward the little finger: the thumb's root stands up out of the palm, so a hand balances a parcel a little
 *  off it, on the palm's outer half. */
export const PALM_SHIFT = 0.014;

/** Seat a prop in a hand: a fist's prop with its handle (local y) along the grip's axis; a palm's standing on the
 *  palm (local y along the normal, local z along the fingers); a pinch's in the pinch. */
export function seat(prop: TransformNode, f: HandFrame, how: "fist" | "palm" | "pinch") {
  const q = prop.rotationQuaternion ?? (prop.rotationQuaternion = new Quaternion());
  if (how === "fist") {
    prop.position.copyFrom(f.pos);
    // y along the axis, z along the fingers (made square to it)
    const y = f.axis;
    const z = f.along.subtract(y.scale(Vector3.Dot(f.along, y))).normalize();
    Quaternion.RotationQuaternionFromAxisToRef(Vector3.Cross(y, z), y, z, q);
    return;
  }
  if (how === "palm") {
    prop.position.copyFrom(f.pos).addInPlace(f.axis.scale(PALM_LIFT));
    if (f.across) prop.position.addInPlace(f.across.scale(-PALM_SHIFT));
    const y = f.axis;
    const z = f.along.subtract(y.scale(Vector3.Dot(f.along, y))).normalize();
    Quaternion.RotationQuaternionFromAxisToRef(Vector3.Cross(y, z), y, z, q);
    return;
  }
  prop.position.copyFrom(f.pos);
  const y = f.along.scale(-1);
  const z = f.axis.subtract(y.scale(Vector3.Dot(f.axis, y))).normalize();
  Quaternion.RotationQuaternionFromAxisToRef(Vector3.Cross(y, z), y, z, q);
}

// ---------------------------------------------------------------- the keeper's hands

/** A keeper's view: his body, his arms' solver, his things. */
interface Keeper {
  s: Shop;
  npc: Npc;
  body: NpcBody;
  rig: PujaRig;
  /** driven (updated) here: not the mission's */
  own: boolean;
  props: ReturnType<typeof makeProps>;
  shown: Mesh | null;
  /** the cloth merchant's cane mudha */
  stool: Mesh | null;
  stoolK: number;
}

/** A flat thing on the palm: the hand open and flat under it, the thumb laid out beside it, and the palm turned up
 *  (the forearm's twist, then the wrist learning the rest, as it keeps a lota upright in the puja). */
function trayHand(rig: PujaRig, m: PersonModel, side: 0 | 1, dt: number, up = true) {
  rig.shape(side, "flat", TRAY);
  if (!up) return;
  const B = m.skin?.handBasis(side, tmpQ);
  if (!B) return;
  const z = Vector3.Forward().rotateByQuaternionToRef(B, new Vector3());
  rig.steady(side, side ? z.scaleInPlace(-1) : z, Vector3.Up(), dt);
}

/** Each keeper's two hand targets, eased: a critically damped spring (no hand starts or stops at once). */
interface Spring {
  p: [Vector3, Vector3];
  v: [Vector3, Vector3];
  on: [boolean, boolean];
  /** the palm where it was last seen (its speed, for a hand taken up while moving) */
  last: [Vector3, Vector3];
  seen: [boolean, boolean];
}
const springs = new WeakMap<object, Spring>();
function springOf(s: object): Spring {
  let sp = springs.get(s);
  if (!sp) springs.set(s, (sp = { p: [new Vector3(), new Vector3()], v: [new Vector3(), new Vector3()], on: [false, false], last: [new Vector3(), new Vector3()], seen: [false, false] }));
  return sp;
}
/** How quickly a hand's target settles on where it is wanted (1/s): about a seventh of a second behind it. */
const HAND_W = 14;
/** One step of a critically damped spring toward `to`, solved exactly (steady at any frame time). */
function springStep(p: Vector3, v: Vector3, to: Vector3, dt: number) {
  const e = Math.exp(-HAND_W * dt);
  const c1 = p.subtract(to);
  const c2 = v.add(c1.scale(HAND_W));
  p.copyFrom(to).addInPlace(c1.add(c2.scale(dt)).scaleInPlace(e));
  v.copyFrom(c2.subtract(c1.add(c2.scale(dt)).scaleInPlace(HAND_W)).scaleInPlace(e));
}

/** Each hand's target through its spring (it starts from where the palm is, at the speed it is going, whenever the
 *  hand takes up a reach); a hand not wanted is given back to the body's own pose. */
function springHands(rig: PujaRig, m: PersonModel, key: object, want: [Vector3 | null, Vector3 | null], dt: number) {
  const sp = springOf(key);
  for (const side of [0, 1] as const) {
    const w = want[side];
    const pn = side ? m.palmR : m.palmL;
    pn.computeWorldMatrix(true);
    const now = pn.getAbsolutePosition();
    const fresh = sp.seen[side] && dt > 0 && dt <= 0.25;
    const vel = fresh ? now.subtract(sp.last[side]).scaleInPlace(1 / dt) : Vector3.Zero();
    sp.last[side].copyFrom(now);
    sp.seen[side] = true;
    if (!w) {
      sp.on[side] = false;
      continue;
    }
    if (!sp.on[side] || !fresh) {
      sp.p[side].copyFrom(now);
      sp.v[side].copyFrom(vel);
      sp.on[side] = true;
    }
    springStep(sp.p[side], sp.v[side], w, dt);
    rig.reach(side, sp.p[side]);
  }
}

/** Where a thing changes hands across a shop's counter: the keeper and whoever he serves both reach for it. */
export function meetPoint(s: Shop) {
  return W(s, SPOT_U - 0.25, serveV(s.def), 1.05);
}

/** A step from the counter toward whoever stands at it (world), `d` metres (less than 0: over the counter), and a little down. */
function towards(s: Shop, d: number) {
  const a = s.w(SPOT_U, 0), b = s.w(SPOT_U + 1, 0);
  return new Vector3((b.x - a.x) * d, -0.03, (b.z - a.z) * d);
}

/** Arjun's body at a counter: what has been put in his hand, since when. */
export interface ArjunAtCounter {
  m: PersonModel;
  rig: PujaRig;
  has: Held;
  hasT: number;
}

/** Arjun's hands while a keeper serves him, from the keeper's step: the hand out to meet his for the parcel (it is on
 *  his palm as the keeper lets go, into the jhola after a moment), the note pinched out to him, the phone up at the
 *  QR, the cutting chai sipped while the next lot boils and the glass held out for him to take back. Between
 *  rig.begin() and rig.commit(); returns what is in Arjun's right hand. */
export function arjunHands(A: ArjunAtCounter, s: Shop, dt: number): Held {
  const { m, rig } = A;
  const a = s.act;
  const p = a.t < 1e8 ? clamp01(s.actT / a.t) : 0;
  m.root.computeWorldMatrix(true);
  const yaw = m.root.rotation.y;
  const fwd = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
  const right = new Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  const hs = m.height / 1.72;
  const base = m.root.position;
  const front = (f: number, r: number, y: number) => base.add(fwd.scale(f)).add(right.scale(r)).addInPlace(new Vector3(0, y * hs, 0));
  const meet = meetPoint(s).addInPlace(towards(s, -0.2));
  const chest = front(0.28, 0.12, 1.04);
  if (s.arjunHas !== A.has) {
    A.has = s.arjunHas;
    A.hasT = 0;
  }
  A.hasT += dt;
  let held: Held = A.has;
  // (what was handed over goes into his jhola after a moment; the chai glass stays until it goes back)
  if (held !== "glass" && A.hasT > 1.6) held = "none";
  const want: [Vector3 | null, Vector3 | null] = [null, null];
  const tray = (up = true) => trayHand(rig, m, 1, dt, up);
  if (a.kind === "handover") {
    want[1] = Vector3.Lerp(chest, meet, env(p, 0.42, 0.76));
    if (p > 0.7) held = s.held;
    if (held === "note" || held === "toffee") rig.shape(1, "pinch");
    else tray();
  } else if (a.kind === "takeMoney") {
    held = p < 0.5 ? "note" : "none";
    want[1] = Vector3.Lerp(chest, meet, p < 0.6 ? ease(p / 0.3) : 1 - ease((p - 0.6) / 0.4));
    rig.shape(1, "pinch");
  } else if (a.kind === "checkUpi") {
    held = "phone";
    want[1] = Vector3.Lerp(chest, front(0.36, 0.06, 1.24), env(p, 0.2, 0.8));
    tray(false);
  } else if (held === "glass" && a.kind === "takeGlass") {
    if (p > 0.5) held = "none";
    want[1] = Vector3.Lerp(chest, meet, p < 0.6 ? ease(p / 0.35) : 1 - ease((p - 0.6) / 0.4));
    tray();
  } else if (held === "glass") {
    // sipping while he stirs the next lot
    const c = (A.hasT % 3.4) / 3.4;
    const k = a.kind === "boil" ? (c < 0.3 ? ease(c / 0.3) : c < 0.6 ? 1 : 1 - ease((c - 0.6) / 0.25)) : 0;
    want[1] = Vector3.Lerp(chest, sipAt(m, fwd), k);
    sipHand(rig, m, fwd, k, dt);
  } else if (held !== "none") {
    want[1] = chest;
    tray();
  }
  if (s.body) rig.look(new Vector3(s.body.x, 1.55, s.body.z), 0.8);
  springHands(rig, m, A, want, dt);
  return held;
}

/** Where a cutting glass is held to drink from: just under and in front of the lips. */
function sipAt(m: PersonModel, fwd: Vector3) {
  return m.mouthPoint(new Vector3()).add(fwd.scale(0.07)).addInPlace(new Vector3(0, -0.06, 0));
}

/** The glass on the fingers, tipped toward the lips by k (0 held level at the chest, 1 drinking). */
function sipHand(rig: PujaRig, m: PersonModel, fwd: Vector3, k: number, dt: number) {
  rig.shape(1, "flat", TRAY_SIP);
  const B = m.skin?.handBasis(1, tmpQ);
  if (B) rig.steady(1, Vector3.Forward().rotateByQuaternionToRef(B, new Vector3()).scaleInPlace(-1), new Vector3(0, 1, 0).addInPlace(fwd.scale(-0.75 * k)).normalize(), dt);
  rig.set({ hd: -0.12 * k });
}

/** The world point of a shop-frame point. */
function W(s: Shop, u: number, v: number, h: number) {
  const p = s.w(u, v);
  return new Vector3(p.x, h, p.z);
}

/**
 * The keeper's arms, hands, head and lean for the act in hand, `t` seconds into it: written into the rig (begin()
 * already called). Returns the pose the body should be in, and which hand holds (for the prop).
 */
export function keeperHands(k: { s: Shop; rig: PujaRig; npc: { position: Vector3; yaw: number; model: PersonModel } }, a: Act, t: number, dt = 1 / 60): { pose: "none" | "squat" | "sit"; hand: 0 | 1 | 2 } {
  const { s, rig } = k;
  const m = k.npc.model;
  const p = a.t < 1e8 ? clamp01(t / a.t) : 0;
  const at = a.at ? W(s, a.at.u, a.at.v, a.at.h) : null;
  const yaw = k.npc.yaw;
  const fwd = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
  const right = new Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  const base = k.npc.position;
  const hs = m.height / 1.72;
  /** a point in front of the body: `f` forward, `r` right, `y` up from the ground */
  const front = (f: number, r: number, y: number) => base.add(fwd.scale(f)).add(right.scale(r)).addInPlace(new Vector3(0, y * hs, 0));
  const held = s.held;
  const hold = HOLD[held];
  /** A flat thing carried on the palm: the fingers straight under it and the thumb laid out beside it, so it rests on
   *  the finger pads and the thumb's ball (a curled thumb would go into a parcel wider than the palm). */
  const tray = (side: 0 | 1) => trayHand(rig, m, side, dt);
  const shapeHeld = (side: 0 | 1) => (hold === "palm" ? tray(side) : rig.shape(side, SHAPE_OF[hold] ?? "relax"));
  /** reach toward a point from a resting place in front, by `g` (0 rest .. 1 there) */
  const want: [Vector3 | null, Vector3 | null] = [null, null];
  const toward = (side: 0 | 1, pt: Vector3, g: number) => {
    const rest = front(0.32, side ? 0.16 : -0.16, 0.95);
    want[side] = soft(side, Vector3.Lerp(rest, pt, g));
  };
  /** A point past the arm's reach is drawn in softly (the arm slows as it straightens, and never stops dead against
   *  the elbow's limit, which a hand moving at speed would show as a jolt). */
  const soft = (side: 0 | 1, pt: Vector3) => {
    const r = m.rig();
    const sh = (side ? r.shR : r.shL).getAbsolutePosition();
    const d = Vector3.Distance(pt, sh);
    const L = 0.6 * hs, k = 0.78 * L, room = 0.16 * L;
    if (d <= k) return pt;
    const to = k + room * Math.tanh((d - k) / room);
    return sh.add(pt.subtract(sh).scaleInPlace(to / d));
  };
  const lookAt = (pt: Vector3 | null, amt = 1) => pt && rig.look(pt, amt);
  const low = (pt: Vector3 | null) => (pt && pt.y < 0.75 ? clamp01((0.95 - pt.y) / 0.8) : 0);
  let pose: "none" | "squat" | "sit" = "none";
  let hand: 0 | 1 | 2 = 1;
  switch (a.kind) {
    case "reach":
    case "pick":
    case "restock":
    case "put":
    case "arrange": {
      if (!at) break;
      const g = env(p, 0.4, a.kind === "arrange" ? 0.8 : 0.62);
      const both = hold === "both" || a.hold === "crate" || a.holdEnd === "crate";
      const wobble = a.kind === "arrange" ? new Vector3(0, 0, 0).addInPlace(right.scale(0.08 * Math.sin(t * 3))) : Vector3.Zero();
      if (both) {
        toward(0, at.add(right.scale(-0.2)), g);
        toward(1, at.add(right.scale(0.2)), g);
        rig.shape(0, "flat");
        rig.shape(1, "flat");
        hand = 2;
      } else {
        toward(1, at.add(wobble), g);
        // the hand opens on the way in and closes on what it takes as it gets there
        if (p < 0.38) rig.shape(1, "open");
        else shapeHeld(1);
      }
      rig.lean(0.18 + 0.5 * low(at) * g);
      lookAt(at);
      break;
    }
    case "scoop": {
      if (!at) break;
      const g = env(p, 0.35, 0.75);
      const dip = Math.sin(clamp01((p - 0.3) / 0.4) * Math.PI) * 0.09;
      toward(1, at.add(new Vector3(0, -dip, 0)), g);
      rig.shape(1, "fist");
      rig.lean(0.25 + 0.45 * g);
      lookAt(at);
      break;
    }
    case "weigh": {
      if (!at) break;
      // the scoop over the pan, tipped: the dal runs out; then put down beside it
      const g = env(p, 0.3, 0.85);
      toward(1, at.add(new Vector3(0, 0.12, 0)), g);
      rig.shape(1, "fist", { wf: 0.2 + 0.7 * ease((p - 0.3) / 0.3) * (p < 0.75 ? 1 : 0) });
      toward(0, at.add(right.scale(-0.3)).addInPlace(new Vector3(0, -0.04, 0)), g * 0.8);
      rig.shape(0, "flat");
      rig.lean(0.18);
      lookAt(at);
      break;
    }
    case "pack":
    case "leafFold": {
      if (!at) break;
      // both hands at the counter: the newspaper folded round, a turn, the string or the leaf's fold
      const g = env(p, 0.25, 0.85);
      const w = 0.07 * Math.sin(t * 6);
      toward(0, at.add(right.scale(-0.12 + w)), g);
      toward(1, at.add(right.scale(0.12 + w)), g);
      rig.shape(0, p < 0.5 ? "pinch" : "flat");
      rig.shape(1, "pinch");
      rig.lean(0.22);
      lookAt(at);
      hand = p > 0.8 ? 1 : 2;
      break;
    }
    case "fold": {
      if (!at) break;
      const g = env(p, 0.25, 0.85);
      const apart = 0.3 * (1 - ease((p - 0.2) / 0.5));
      toward(0, at.add(right.scale(-0.04 - apart)).addInPlace(new Vector3(0, 0.15, 0)), g);
      toward(1, at.add(right.scale(0.04 + apart)).addInPlace(new Vector3(0, 0.15, 0)), g);
      rig.shape(0, "fist");
      rig.shape(1, "fist");
      rig.lean(0.15);
      lookAt(at);
      hand = 2;
      break;
    }
    case "total": {
      if (!at) break;
      const g = env(p, 0.25, 0.8);
      toward(1, at.add(new Vector3(0, 0.03 + 0.02 * Math.abs(Math.sin(t * 9)), 0)), g);
      rig.shape(1, "pinch", { c: 0.7, t: 0.5 });
      rig.lean(0.15);
      lookAt(at);
      break;
    }
    case "write": {
      if (!at) break;
      const g = env(p, 0.2, 0.85);
      const sc = new Vector3(0.025 * Math.sin(t * 11), 0, 0).addInPlace(right.scale(0.04 * Math.sin(t * 2.3)));
      toward(1, at.add(sc).addInPlace(new Vector3(0, 0.035, 0)), g);
      rig.shape(1, "pinch");
      toward(0, at.add(right.scale(-0.16)).addInPlace(new Vector3(0, 0.02, 0)), g);
      rig.shape(0, "flat");
      rig.lean(0.25);
      lookAt(at);
      break;
    }
    case "handover":
    case "takeMoney": {
      if (!at) break;
      const g = env(p, 0.45, 0.7);
      toward(1, at, g);
      if (a.kind === "handover" && held !== "toffee" && held !== "note") tray(1);
      else rig.shape(1, "pinch");
      lookAt(at.add(new Vector3(0, 0.45, 0)));
      break;
    }
    case "change": {
      if (!at) break;
      // into the galla for the change, counted out on the palm
      const g = env(p, 0.3, 0.55);
      toward(1, at, g);
      rig.shape(1, p < 0.3 ? "open" : "pinch");
      toward(0, front(0.3, 0, 1.05), clamp01((p - 0.5) / 0.3));
      rig.shape(0, "cup");
      rig.lean(0.12);
      lookAt(p < 0.55 ? at : front(0.3, 0, 1.0));
      break;
    }
    case "checkUpi": {
      // his phone out of the pocket, held up: "aavi gaya"
      const g = env(p, 0.25, 0.85);
      toward(0, front(0.28, -0.05, 1.2), g);
      rig.shape(0, "flat");
      lookAt(front(0.3, -0.05, 1.2), g);
      hand = 0;
      break;
    }
    case "dust": {
      if (!at) break;
      const g = env(p, 0.2, 0.85);
      toward(1, at.add(right.scale(0.25 * Math.sin(t * 4))).addInPlace(new Vector3(0, 0.04, 0)), g);
      rig.shape(1, "fist");
      rig.lean(0.25);
      lookAt(at);
      break;
    }
    case "phone": {
      const g = env(p, 0.15, 0.9);
      const ear = rig.point("head").add(right.scale(0.1 * hs)).add(fwd.scale(0.02));
      toward(1, ear, g);
      rig.shape(1, "flat");
      rig.set({ hdy: 0.15 * Math.sin(t * 0.7), hd: 0.05 });
      break;
    }
    case "call": {
      const g = env(p, 0.2, 0.8);
      const mouth = rig.point("mouth").add(fwd.scale(0.06)).add(right.scale(0.04));
      toward(1, mouth, g);
      rig.shape(1, "open");
      rig.set({ hdy: -0.4, hd: -0.1 });
      break;
    }
    case "agarbatti": {
      if (!at) break;
      // lit, waved in three slow circles before the picture, then stood in its holder
      const g = env(p, 0.2, 0.85);
      const c = clamp01((p - 0.2) / 0.6) * Math.PI * 6;
      const circle = right.scale(0.06 * Math.cos(c)).addInPlace(new Vector3(0, 0.06 * Math.sin(c), 0));
      toward(1, at.add(fwd.scale(-0.12)).addInPlace(circle), g);
      rig.shape(1, "pinch");
      lookAt(at);
      break;
    }
    case "pranam": {
      rig.namaste(ease(p / 0.3) * (p < 0.85 ? 1 : 1 - ease((p - 0.85) / 0.15)), 0.1);
      lookAt(at, 0.6);
      rig.set({ hd: 0.35 * env(p, 0.3, 0.8) });
      hand = 0;
      break;
    }
    case "touchStep": {
      // bends, touches the step, the fingers to the forehead
      const down = env(p, 0.35, 0.55);
      pose = p > 0.12 && p < 0.7 ? "squat" : "none";
      if (at && p < 0.6) toward(1, at, down);
      else toward(1, rig.point("forehead").add(fwd.scale(0.06)), ease((p - 0.6) / 0.2) * (1 - ease((p - 0.88) / 0.12)));
      rig.shape(1, "three");
      rig.lean(0.3 * down);
      break;
    }
    case "unlock":
    case "lock": {
      if (!at) break;
      pose = p > 0.08 && p < 0.9 ? "squat" : "none";
      const g = env(p, 0.25, 0.8);
      toward(1, at, g);
      rig.shape(1, "pinch", { wt: 0.5 + 0.5 * Math.sin(t * 5) * (p > 0.3 && p < 0.7 ? 1 : 0) });
      lookAt(at);
      break;
    }
    case "lift":
    case "pull": {
      if (!at) break;
      // both hands on the shutter's bottom bar: up from the ground over his head (lift), or down from overhead
      const bar = shutterBar(a, p);
      const g = ease(p / 0.15) * (1 - ease((p - 0.9) / 0.1));
      const mid = W(s, ROOM_D + 0.06, a.at!.v, bar);
      toward(0, mid.add(right.scale(-0.28)), g);
      toward(1, mid.add(right.scale(0.28)), g);
      rig.shape(0, "fist");
      rig.shape(1, "fist");
      pose = bar < 0.75 ? "squat" : "none";
      lookAt(mid);
      hand = 2;
      break;
    }
    case "light": {
      if (!at) break;
      const g = env(p, 0.35, 0.65);
      toward(1, at, g);
      rig.shape(1, "three");
      lookAt(at);
      break;
    }
    case "sit":
      pose = "sit";
      break;
    case "eat": {
      // the tiffin on the left palm, the right hand to the mouth and back
      const c = (t % 3.2) / 3.2;
      toward(0, front(0.3, -0.05, 0.98), 1);
      tray(0);
      const box = front(0.32, -0.05, 1.04);
      const mouth = rig.point("mouth").add(fwd.scale(0.05));
      toward(1, Vector3.Lerp(box, mouth, Math.sin(c * Math.PI)), 1);
      rig.shape(1, "pinch");
      lookAt(box, 0.5);
      hand = 0;
      break;
    }
    case "pour": {
      if (!at) break;
      // the kettle in the right fist over the glass, tipped; the glass held in the left
      const g = env(p, 0.3, 0.85);
      toward(1, at.add(new Vector3(0, 0.2, 0)).addInPlace(right.scale(0.08)), g);
      rig.shape(1, "fist", { wd: 0.6 * env(p, 0.4, 0.75) });
      toward(0, at.add(right.scale(-0.08)), g);
      rig.shape(0, "cup");
      rig.lean(0.12);
      lookAt(at);
      break;
    }
    case "sprinkle": {
      if (!at) break;
      // the garland up on the right palm; the left dips its fingers in the lota and flicks the water over it
      const g = env(p, 0.2, 0.85);
      // (held a hand's width over the counter's edge: at 1.02 m, a keeper in shoes stood the soles' height taller over
      // it and the palm tipped 36° off facing up, the garland sliding off)
      const up = front(0.42, 0.12, 1.05);
      toward(1, up, g);
      tray(1);
      const c = (t * 1.5) % 1;
      const k2 = c < 0.4 ? ease(c / 0.4) : 1 - ease((c - 0.4) / 0.6);
      const over = up.add(new Vector3(0, 0.14, 0)).addInPlace(right.scale(-0.1));
      toward(0, Vector3.Lerp(over, at.add(new Vector3(0, 0.07, 0)), k2), g);
      rig.shape(0, c < 0.45 ? "three" : "open");
      lookAt(up);
      break;
    }
    case "boil": {
      if (!at) break;
      // the next lot stirred on the stove with the ladle, the other hand on the counter, a word with the drinker
      const g = env(p, 0.15, 0.88);
      const a2 = t * 4.2;
      toward(1, at.add(new Vector3(Math.cos(a2) * 0.05, 0.06, Math.sin(a2) * 0.05)), g);
      shapeHeld(1);
      toward(0, front(0.34, -0.22, 0.97), g);
      rig.shape(0, "flat");
      lookAt(t % 3 < 1.6 ? at : rig.point("head").add(fwd.scale(1.5)), 0.7);
      break;
    }
    case "takeGlass": {
      if (!at) break;
      // the empty glass taken back across the counter
      const g = env(p, 0.42, 0.6);
      toward(1, at, g);
      tray(1);
      lookAt(at);
      break;
    }
    case "rinse": {
      if (!at) break;
      // dipped in the tub, swirled, lifted and shaken off
      const g = env(p, 0.25, 0.82);
      const sw = Math.sin(t * 9) * 0.03 * (p < 0.7 ? 1 : 0);
      toward(1, at.add(new Vector3(0, p > 0.68 ? 0.12 : 0.04, 0)).addInPlace(right.scale(sw)), g);
      tray(1);
      rig.lean(0.18);
      lookAt(at);
      break;
    }
    case "greet": {
      // a hand raised, open: "aavo, aavo"
      const g = env(p, 0.25, 0.65);
      toward(1, front(0.3, 0.18, 1.35), g * 0.8);
      rig.shape(1, "open");
      lookAt(at);
      break;
    }
    case "bye":
      rig.namaste(env(p, 0.25, 0.7), 0);
      lookAt(at);
      hand = 0;
      break;
    case "listen":
    case "turn":
      lookAt(at);
      rig.set({ hd: 0.05 + 0.06 * Math.sin(t * 3) * (a.kind === "listen" ? 1 : 0) });
      break;
    case "idle": {
      // at the counter, both hands rest on its edge; elsewhere they hang
      const l = toLocal(s.def, base.x, base.z);
      const atCounter = Math.abs(l.u - STRIP_U) < 0.2 && l.u < COUNTER.u0;
      if (atCounter) {
        const edge = (dv: number) => W(s, COUNTER.u0 + 0.07, l.v + dv, COUNTER.h + 0.02);
        const side = s.def.side;
        toward(0, edge(-0.22 * side), 1);
        toward(1, edge(0.22 * side), 1);
        rig.shape(0, "flat");
        rig.shape(1, "flat");
      }
      break;
    }
    case "walk":
      // carrying: the forearm up with a parcel on the palm, a scoop or a cloth hanging in the fist, a crate in both
      if (held === "crate") {
        rig.set({ sLx: -0.55, sLy: 0.3, sLz: -0.1, eL: -1.15, sRx: -0.55, sRy: -0.3, sRz: 0.1, eR: -1.15 });
        rig.shape(0, "flat");
        rig.shape(1, "flat");
        hand = 2;
      } else if (hold === "palm") {
        rig.set({ sRx: -0.3, sRy: -0.05, sRz: 0.1, eR: -1.45 });
        tray(1);
      } else if (hold === "fist" || hold === "pinch") {
        rig.set({ sRx: -0.15, sRz: 0.1, eR: -0.6 });
        shapeHeld(1);
      }
      break;
    default:
      break;
  }
  springHands(rig, m, s, want, dt);
  return { pose, hand };
}

/** The shutter's bottom bar while he lifts or pulls it (m above the ground). */
export function shutterBar(a: Act, p: number): number {
  if (a.kind === "lift") {
    // up to the waist, a heave over his head (lunch: from half way), then it rolls up on its own
    const from = a.at && a.at.h > 1 ? 1.25 : 0.12;
    return from + (2.15 - from) * ease(clamp01(p / 0.85));
  }
  const to = a.at && a.at.u < ROOM_D - 0.1 ? 1.25 : 0.1;
  return 2.25 + (to - 2.25) * ease(clamp01((p - 0.1) / 0.8));
}

// ---------------------------------------------------------------- the street's moving things

interface ShopView {
  s: Shop;
  shutter: Mesh;
  bar: Mesh;
  tube: Mesh;
  tubeMat: StandardMaterial;
  stick: Mesh | null;
  ember: Mesh | null;
  smoke: Mesh[];
  crates: TransformNode | null;
  /** what the shutter shows (0 down .. 1 up), eased */
  shut: number;
}

/** The customers' things: a thela on the left arm, what is in the right hand. */
interface Person {
  c: Customer;
  body: NpcBody;
  rig: PujaRig;
  bag: Mesh;
  props: ReturnType<typeof makeProps>;
  shown: Mesh | null;
}

export class ShopLife {
  readonly brain: Bazaar;
  /** Says a line out loud near Arjun (wired to the game's voice). */
  call: (text: string, at: Vector3, who: string, female: boolean) => void = () => {};
  /** The mission has this keeper (the aarti and the walk back): the brain leaves him alone. */
  missionHas: (id: ShopKind) => boolean = () => false;
  private keepers: Keeper[] = [];
  private people: Person[] = [];
  private views: ShopView[] = [];
  /** each lit shop's light spilling over its floor and out onto the pavement */
  private pools: ShopPools;
  private boy: { npc: Npc; body: NpcBody } | null = null;
  private focus = new Vector3();
  private t = 0;
  private frame = 0;

  constructor(
    private scene: Scene,
    private low: boolean,
    level: "low" | "medium" | "high",
    mission: Partial<Record<ShopKind, Npc>>,
  ) {
    const shops = SHOPS.map((d) => d.id).filter((id) => !(low && (id === "sweets" || id === "hardware")));
    this.brain = new Bazaar({ shops, people: PEOPLE });
    for (const s of this.brain.shops) this.views.push(this.shopView(s));
    for (const s of this.views) this.paintShut(s);
    // the pools run from the back wall (u 0) out past the counter and over the paving, across the room
    this.pools = new ShopPools(
      scene,
      this.views.map(({ s: { def: d } }) => ({ x: d.side * 11, z: d.z, w: d.w - 0.5, yaw: -d.side * (Math.PI / 2) })),
    );
    // the keepers: the mission's three, and the others in the town's bodies
    const R = rng(2412);
    for (const s of this.brain.shops) {
      const park = new Vector3(s.def.side * 15, 0.05, s.def.z);
      let npc = mission[s.id] ?? null;
      const own = !npc;
      if (!npc) {
        const spec = KEEPER_SPECS[s.id];
        if (!spec) continue;
        npc = new Npc(scene, spec, park.clone(), outYaw(s.def));
        npc.model.root.setEnabled(false);
      }
      npc.rank = 1;
      npc.walkSpeed = 1.05;
      const body = new NpcBody(npc, park);
      s.body = body;
      const props = makeProps(scene, s.id);
      let stool: Mesh | null = null;
      if (s.def.gadi) {
        stool = MeshBuilder.CreateCylinder(`mudha_${s.id}`, { diameterTop: 0.36, diameterBottom: 0.42, height: 0.42, tessellation: 10 }, scene);
        stool.material = mat(scene, "#b9925a");
        stool.isPickable = false;
      }
      this.keepers.push({ s, npc, body, rig: new PujaRig(npc.model), own, props, shown: null, stool, stoolK: 0 });
    }
    // customers: the people above the shops, in the town's bodies (fewer on phones)
    // (a busy street by evening: about half the counters with someone at them on medium and high)
    const n = level === "low" ? 4 : level === "medium" ? 8 : 12;
    this.brain.maxOut = level === "low" ? 3 : level === "medium" ? 6 : 11;
    PEOPLE.slice(0, n).forEach((p, i) => {
      const spec = this.customerSpec(p.kind, p.name, R, i);
      const park = new Vector3(0, -20, -60 - i);
      const npc = new Npc(scene, spec, park.clone(), 0);
      npc.rank = 1;
      npc.walkSpeed = p.kind === "kaka" ? 0.9 : p.kind === "kid" ? 1.3 : 1.1;
      npc.model.root.setEnabled(false);
      const body = new NpcBody(npc, park);
      const c = this.brain.addCustomer(p, body);
      const bag = MeshBuilder.CreateBox(`thela_${i}`, { width: 0.08, height: 0.3, depth: 0.26 }, scene);
      bag.setPivotPoint(new Vector3(0, 0.17, 0));
      bag.material = mat(scene, ["#8a7a52", "#d35400", "#7d3c98", "#1f618d"][i % 4]);
      bag.isPickable = false;
      bag.setEnabled(false);
      this.people.push({ c, body, rig: new PujaRig(npc.model), bag, props: makeProps(scene, `c${i}`), shown: null });
    });
    // Chhotu, Kantilal-bhai's helper (not on phones)
    const kirana = this.brain.shop("kirana");
    if (kirana && level !== "low") {
      const spec = { ...schoolKid(R, 7), name: "Chhotu", extras: [] as PersonSpec["extras"] };
      const park = new Vector3(-15, 0.05, -95);
      const npc = new Npc(scene, spec, park.clone(), 0);
      npc.rank = 1;
      npc.walkSpeed = 1.35;
      npc.model.root.setEnabled(false);
      const body = new NpcBody(npc, park);
      kirana.boyBody = body;
      this.boy = { npc, body };
    }
  }

  private customerSpec(kind: Customer["kind"], name: string, R: () => number, i: number): PersonSpec {
    if (kind === "kid") return { ...schoolKid(R, 20 + i), name, extras: [] };
    let spec = randomTownsperson(R, 40 + i);
    let guard = 0;
    while (guard++ < 30 && (kind === "ben") !== !!spec.female) spec = randomTownsperson(R, 40 + i + guard * 3);
    const glb = kind === "ben" ? (i % 2 ? "lady_salwar1" : "lady_saree1") : kind === "kaka" ? (this.low ? "biz_bundi" : "shop_halfshirt") : this.low ? "young_man" : i % 2 ? "biz_tie" : "young_man";
    const oldMan = kind === "kaka";
    return {
      ...spec,
      name,
      glb: kind === "ben" && glb === "lady_salwar1" && this.low ? "lady_saree1" : glb,
      ...(oldMan ? { hairColour: "#c9c5bd", stoop: 0.06 } : {}),
    };
  }

  /** A shop's shutter, its tube light, the agarbatti and the crates. */
  private shopView(s: Shop): ShopView {
    const d = s.def;
    const sc = this.scene;
    const inner = d.w / 2 - WALL;
    const yaw = outYaw(d);
    const shutter = atlasPlane(sc, "shutter", 2 * inner - 0.1, 2.66, 160, paintShutter, "shutter");
    shutter.rotation.y = yaw;
    shutter.isPickable = false;
    const bar = MeshBuilder.CreateBox(`shutterBar_${d.id}`, { width: 0.05, height: 0.05, depth: 2 * inner - 0.1 }, sc);
    bar.material = mat(sc, "#4d5559");
    bar.isPickable = false;
    const tube = MeshBuilder.CreateCylinder(`tube_${d.id}`, { diameter: 0.045, height: 1.2, tessellation: 8 }, sc);
    tube.rotation.x = Math.PI / 2;
    const tp = W(s, 1.75, serveV(d), 2.9);
    tube.position.copyFrom(tp);
    const tubeMat = new StandardMaterial(`tubeMat_${d.id}`, sc);
    tubeMat.diffuseColor = new Color3(0.85, 0.88, 0.9);
    tubeMat.specularColor = Color3.Black();
    tube.material = tubeMat;
    tube.isPickable = false;
    let stick: Mesh | null = null;
    let ember: Mesh | null = null;
    const smoke: Mesh[] = [];
    {
      stick = MeshBuilder.CreateCylinder(`agarStick_${d.id}`, { diameter: 0.004, height: 0.22, tessellation: 4 }, sc);
      stick.material = mat(sc, "#5d4037");
      stick.position.copyFrom(W(s, 1.02, inner - 0.13, 1.92 + 0.11));
      stick.isPickable = false;
      ember = MeshBuilder.CreateSphere(`agarEmber_${d.id}`, { diameter: 0.012, segments: 3 }, sc);
      ember.material = mat(sc, "#ff6a1a", { emissive: 1 });
      ember.position.copyFrom(stick.position).addInPlace(new Vector3(0, 0.11, 0));
      ember.isPickable = false;
      if (!this.low) {
        const sm = mat(sc, "#d9d9d9", { alpha: 0.22 });
        for (let i = 0; i < 3; i++) {
          const p = MeshBuilder.CreatePlane(`agarSmoke_${d.id}`, { size: 0.06 }, sc);
          p.billboardMode = Mesh.BILLBOARDMODE_ALL;
          p.material = sm;
          p.isPickable = false;
          smoke.push(p);
        }
      }
    }
    let crates: TransformNode | null = null;
    if (d.crates) {
      // two crates, one on the other: onions and potatoes (kirana), soda bottles (pan), milk pouches (dairy)
      const parts: Mesh[] = [];
      const fill: Mesh[] = [];
      for (let i = 0; i < 2; i++) {
        const b = MeshBuilder.CreateBox("crate", { width: 0.44, height: 0.22, depth: CRATE.len - 0.06 }, sc);
        b.position.y = 0.11 + i * 0.23;
        parts.push(b);
        const f = MeshBuilder.CreateBox("crateFill", { width: 0.4, height: 0.04, depth: CRATE.len - 0.1 }, sc);
        f.position.y = 0.2 + i * 0.23;
        fill.push(f);
      }
      const root = new TransformNode(`crates_${d.id}`, sc);
      const cm = Mesh.MergeMeshes(parts, true)!;
      cm.material = mat(sc, d.id === "kirana" ? "#8b5e3c" : d.id === "hardware" ? "#c0392b" : "#2471a3");
      cm.parent = root;
      const fm = Mesh.MergeMeshes(fill, true)!;
      fm.material = mat(sc, d.id === "kirana" ? "#9b5a6e" : d.id === "hardware" ? "#2e86c1" : "#e8f6f3");
      fm.parent = root;
      root.rotation.y = yaw;
      for (const m of [cm, fm]) m.isPickable = false;
      crates = root;
    }
    return { s, shutter, bar, tube, tubeMat, stick, ember, smoke, crates, shut: s.shutter };
  }

  /** The shutter at `k` (0 down .. 1 up): a rolled steel sheet hanging from the drum. */
  private paintShut(v: ShopView) {
    const d = v.s.def;
    const k = clamp01(v.shut);
    const hang = Math.max(0.02, (1 - k) * 2.66);
    v.shutter.scaling.y = hang / 2.66;
    v.shutter.position.copyFrom(W(v.s, ROOM_D + 0.07, 0, 2.68 - hang / 2));
    v.shutter.setEnabled(k < 0.995);
    v.bar.position.copyFrom(W(v.s, ROOM_D + 0.08, 0, 2.68 - hang));
    v.bar.rotation.y = 0;
    void d;
  }

  /** The keepers' Npcs (shadows, voices). */
  npcs(): Npc[] {
    const out = this.keepers.filter((k) => k.own).map((k) => k.npc);
    for (const p of this.people) out.push(p.body.npc);
    if (this.boy) out.push(this.boy.npc);
    return out;
  }

  keeperOf(id: ShopKind): Npc | null {
    return this.keepers.find((k) => k.s.id === id)?.npc ?? null;
  }

  casters(): AbstractMesh[] {
    const out: AbstractMesh[] = [];
    for (const n of this.npcs()) if (n.model.root.isEnabled()) out.push(...n.model.meshes());
    return out;
  }

  /** `night` 0..1: how dark the sky is besides the hour (the night toggle, the story's evenings) */
  update(dt: number, hour: number, focus: Vector3, night = 0) {
    this.t += dt;
    this.frame++;
    this.focus.copyFrom(focus);
    const B = this.brain;
    B.player = { x: focus.x, z: focus.z };
    // the mission's keepers: away while the mission has them
    for (const k of this.keepers) {
      if (k.own) continue;
      const has = this.missionHas(k.s.id);
      if (has && !k.s.away) {
        B.keeperAway(k.s.id);
        k.npc.model.tune = null;
        this.showProp(k, null);
      } else if (!has && k.s.away) B.keeperBack(k.s.id);
    }
    for (const k of this.keepers) k.body.finish(dt);
    for (const p of this.people) p.body.finish(dt);
    this.boy?.body.finish(dt);
    B.update(dt, hour);
    const near = (x: number, z: number, r: number) => (x - focus.x) ** 2 + (z - focus.z) ** 2 < r * r;
    for (const k of this.keepers) this.stepKeeper(k, dt, near(k.npc.position.x, k.npc.position.z, 22));
    for (const p of this.people) this.stepPerson(p, dt, near(p.body.x, p.body.z, 22));
    if (this.boy && this.boy.body.visible) {
      this.boy.npc.animEvery = near(this.boy.body.x, this.boy.body.z, 30) ? 1 : 3;
      this.boy.npc.update(dt);
    }
    for (const v of this.views) this.stepView(v, dt, near(v.s.def.side * 11, v.s.def.z, 45));
    this.glow(hour, night);
    this.stepArjun(dt);
  }

  /** The insides lit by their tubes: each shop's pool, and the inside surfaces' glow (by the open shops' tubes). */
  private glow(hour: number, night: number) {
    const ev = clamp01((hour - 16.8) / 1.8);
    const morn = clamp01((7.2 - hour) / 1.2);
    const dark = Math.max(clamp01(night), hour >= 16.8 ? ev : hour < 7.2 ? morn : 0);
    let sum = 0;
    let open = 0;
    const levels = this.views.map((v) => {
      const up = clamp01((v.shut - 0.15) / 0.5);
      if (up > 0) open++;
      const l = Bazaar.tube(v.s.light, this.t) * up;
      sum += l;
      return l;
    });
    setShopGlow(this.scene, open ? sum / open : 0, dark);
    this.pools.set(levels, dark);
  }

  // ---------------------------------------------------------------- Arjun at a counter

  private arjun: (ArjunAtCounter & { props: Record<PropName, Mesh>; shown: Mesh | null; on: boolean }) | null = null;

  /** The player's body: posed here while a keeper serves him (his hand out for the parcel, the note, the phone at the
   *  QR, the chai sipped and the glass given back). */
  setArjun(m: PersonModel) {
    this.arjun = { m, rig: new PujaRig(m), props: makeProps(this.scene, "arjun"), shown: null, has: "none", hasT: 0, on: false };
  }

  /** Arjun at a counter this frame: his hands, and the thing in his hand on his fingers. */
  private stepArjun(dt: number) {
    const A = this.arjun;
    if (!A) return;
    const s = this.brain.shops.find((x) => x.arjun) ?? null;
    if (!s) {
      if (A.on) {
        A.on = false;
        A.has = "none";
        A.rig.release();
        springOf(A).on = [false, false];
      }
      this.showProp(A, null);
      return;
    }
    A.on = true;
    A.rig.begin();
    const held = arjunHands(A, s, dt);
    A.rig.commit();
    if (held === "none" || held === "crate") return this.showProp(A, null);
    const prop = A.props[held];
    this.showProp(A, prop);
    const how = HOLD[held] === "fist" ? "fist" : HOLD[held] === "pinch" ? "pinch" : "palm";
    const f = handFrame(A.m, 1, how);
    if (f) seat(prop, f, how);
  }

  /** The keeper this frame: the hands for his act, his things, the body moved on. */
  private stepKeeper(k: Keeper, dt: number, close: boolean) {
    const s = k.s;
    const m = k.npc.model;
    const visible = k.npc.model.root.isEnabled();
    if (s.away || !visible) {
      if (k.own && visible) k.npc.update(dt);
      this.showProp(k, null);
      if (k.stool) k.stool.setEnabled(false);
      return;
    }
    const a = s.act;
    let pose: "none" | "squat" | "sit" = "none";
    let hand: 0 | 1 | 2 = 1;
    k.npc.animEvery = close ? 1 : 3;
    // (the arms are solved near Arjun, every other frame on phones; far off he just stands and walks)
    if (close && (!this.low || this.frame % 2 === 0)) {
      k.rig.begin();
      const r = keeperHands(k, a, s.actT, this.low ? dt * 2 : dt);
      pose = r.pose;
      hand = r.hand;
      k.rig.commit();
    } else if (!close) m.tune = null;
    if (a.kind === "sit") pose = "sit";
    if (m.pose !== pose && !k.npc.leaping) m.setPose(pose);
    if (k.own) k.npc.update(dt);
    // the cloth merchant's mudha: under him when he sits, tucked under the counter otherwise
    if (k.stool) {
      k.stool.setEnabled(true);
      k.stoolK += ((a.kind === "sit" ? 1 : 0) - k.stoolK) * Math.min(1, dt * 3);
      const l = toLocal(s.def, k.npc.position.x, k.npc.position.z);
      const tuck = W(s, COUNTER.u0 - 0.12, serveV(s.def) + 0.55, 0);
      const under = W(s, l.u - 0.16, l.v, 0);
      k.stool.position.copyFrom(Vector3.Lerp(tuck, under, ease(k.stoolK)));
      k.stool.position.y = 0.21;
    }
    this.keeperProp(k, a, hand);
  }

  /** What is in the keeper's hand, seated on his fingers. */
  private keeperProp(k: Keeper, a: Act, hand: 0 | 1 | 2) {
    const s = k.s;
    let held: Held = s.held;
    const p = a.t < 1e8 ? clamp01(s.actT / a.t) : 0;
    // things that come into the hand during a step: the money as it is taken, the change from the galla, the phone
    if ((a.kind === "takeMoney" || a.kind === "takeGlass") && p > 0.5) held = a.holdEnd ?? held;
    if (a.kind === "change" && p > 0.6) held = a.holdEnd ?? held;
    if (a.kind === "pack" && p > 0.8) held = a.holdEnd ?? held;
    if ((a.kind === "reach" || a.kind === "pick") && p > 0.45) held = a.holdEnd ?? held;
    if ((a.kind === "put" || a.kind === "restock") && p > 0.55) held = a.holdEnd ?? "none";
    if (a.kind === "handover" && p > 0.7) held = "none";
    if (a.kind === "checkUpi") held = "phone";
    if (a.kind === "agarbatti" && p > 0.85) held = "none";
    // (the crate is the shop's own, carried between the palms: stepView)
    if (held === "none" || held === "crate" || !k.npc.model.root.isEnabled()) return this.showProp(k, null);
    const prop = k.props[held];
    this.showProp(k, prop);
    const how = HOLD[held] === "fist" ? "fist" : HOLD[held] === "pinch" ? "pinch" : "palm";
    const side: 0 | 1 = hand === 0 || held === "tiffin" ? 0 : 1;
    const f = handFrame(k.npc.model, side, how);
    if (!f) {
      const palm = side ? k.npc.model.palmR : k.npc.model.palmL;
      palm.computeWorldMatrix(true);
      prop.position.copyFrom(palm.getAbsolutePosition());
      return;
    }
    seat(prop, f, how);
  }

  private showProp(k: { shown: Mesh | null }, m: Mesh | null) {
    if (k.shown === m) return;
    k.shown?.setEnabled(false);
    k.shown = m;
    m?.setEnabled(true);
  }

  /** A customer this frame: the gesture's hands, the bag, what is in the hand. */
  private stepPerson(p: Person, dt: number, close: boolean) {
    const { body, c } = p;
    const npc = body.npc;
    const m = npc.model;
    if (!body.visible) {
      p.bag.setEnabled(false);
      this.showProp(p, null);
      return;
    }
    body.gT += dt;
    npc.animEvery = close ? 1 : 3;
    const g = body.g;
    const pose = g === "talk" ? "talk" : g === "wave" ? "wave" : g === "namaste" ? "pranam" : "none";
    if (m.pose !== pose && !npc.leaping) m.setPose(pose);
    // being served: her hand meets the keeper's where things change hands (the parcel, the money, the glass)
    const sh = c.shop && c.shop.serving === c ? c.shop : null;
    const sa = sh?.act;
    const sp = sa && sa.t < 1e8 ? clamp01(sh!.actT / sa.t) : 0;
    const meet = sh && (sa!.kind === "handover" || sa!.kind === "takeMoney" || sa!.kind === "takeGlass") ? { at: meetPoint(sh).addInPlace(towards(sh, -0.2)), p: sp, kind: sa!.kind } : null;
    if (close && !npc.leaping) {
      const rig = p.rig;
      rig.begin();
      this.customerHands(p, meet?.kind === "handover" ? "take" : g, body.gT, dt, meet);
      rig.commit();
    } else m.tune = null;
    npc.update(dt);
    // the thela in the left fist
    p.bag.setEnabled(true);
    const f = handFrame(m, 0, "fist");
    if (f) p.bag.position.copyFrom(f.pos);
    else {
      m.palmL.computeWorldMatrix(true);
      p.bag.position.copyFrom(m.palmL.getAbsolutePosition());
    }
    p.bag.position.y -= 0.17;
    p.bag.rotation.y = npc.yaw;
    // in the right hand: the money, the phone, or what was just handed over (a moment on the palm, then the bag)
    let held: Held = c.holding;
    if (g === "take" && body.gT > 1.3) held = "none";
    if (meet?.kind === "handover" && meet.p > 0.7) held = sh!.held;
    if ((meet?.kind === "takeMoney" || meet?.kind === "takeGlass") && meet.p > 0.5) held = "none";
    if (held !== "none" && held !== "crate") {
      const prop = p.props[held];
      this.showProp(p, prop);
      const how = HOLD[held] === "fist" ? "fist" : HOLD[held] === "pinch" ? "pinch" : "palm";
      const hf = handFrame(m, 1, how);
      if (hf) seat(prop, hf, how);
      else {
        m.palmR.computeWorldMatrix(true);
        prop.position.copyFrom(m.palmR.getAbsolutePosition());
      }
    } else this.showProp(p, null);
  }

  private customerHands(p: Person, g: Gesture, t: number, dt: number, meet: { at: Vector3; p: number; kind: string } | null = null) {
    const rig = p.rig;
    const npc = p.body.npc;
    const tray = (up = true) => trayHand(rig, npc.model, 1, dt, up);
    const yaw = npc.yaw;
    const fwd = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const right = new Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const hs = npc.model.height / 1.72;
    const front = (f: number, r: number, y: number) => npc.position.add(fwd.scale(f)).add(right.scale(r)).addInPlace(new Vector3(0, y * hs, 0));
    // the left hand down at the side, round the thela's handles
    rig.set({ sLx: 0.04, sLy: 0, sLz: -0.2, eL: -0.14, eLz: 0 });
    rig.shape(0, "fist");
    const held = p.c.holding;
    switch (g) {
      case "point": {
        const k = env(Math.min(1, t / 2.2), 0.2, 0.75);
        rig.reach(1, Vector3.Lerp(front(0.25, 0.15, 0.95), front(0.6, 0.05, 1.45), k));
        rig.shape(1, "three", { c: 0.6, t: 0.6 });
        rig.set({ iR: -0.6 });
        break;
      }
      case "browse":
        rig.set({ hdy: 0.5 * Math.sin(t * 0.6), hd: 0.15 + 0.1 * Math.sin(t * 0.37) });
        break;
      case "payNote":
      case "payCoin": {
        // out to where he takes it, drawn back once he has it
        const k = ease(Math.min(1, t / 0.7)) * (meet ? 1 - ease((meet.p - 0.6) / 0.4) : 1);
        rig.reach(1, Vector3.Lerp(front(0.25, 0.15, 0.95), meet?.at ?? front(0.5, 0.05, 1.1), k));
        if (g === "payNote") rig.shape(1, "pinch");
        else tray();
        break;
      }
      case "scan": {
        // the phone held up to the QR card, then a look at its screen
        const k = ease(Math.min(1, t / 0.6));
        const back = ease((t - 1.6) / 0.5);
        rig.reach(1, Vector3.Lerp(Vector3.Lerp(front(0.25, 0.15, 0.95), front(0.48, 0.1, 1.15), k), front(0.3, 0.05, 1.35), back));
        tray(false);
        rig.set({ hd: 0.25 });
        break;
      }
      case "take": {
        // the open hand out to meet his as he hands it over, then drawn back with it on the palm (into the bag)
        const k = meet ? env(meet.p, 0.42, 0.76) : 1 - ease(t / 0.6);
        rig.reach(1, Vector3.Lerp(front(0.28, 0.12, 1.02), meet?.at ?? front(0.5, 0.05, 1.05), k));
        if (held === "toffee" || held === "note") rig.shape(1, "pinch");
        else tray();
        break;
      }
      case "sip": {
        // a cutting chai: held at the chest, lifted to the lips and tipped, a slow sip, down again
        const c = (t % 3.4) / 3.4;
        const k = c < 0.3 ? ease(c / 0.3) : c < 0.6 ? 1 : 1 - ease((c - 0.6) / 0.25);
        rig.reach(1, Vector3.Lerp(front(0.28, 0.12, 1.12), sipAt(npc.model, fwd), k));
        sipHand(rig, npc.model, fwd, k, dt);
        break;
      }
      case "giveBack": {
        // the empty glass held out across the counter
        const k = ease(Math.min(1, t / 0.6)) * (meet ? 1 - ease((meet.p - 0.6) / 0.4) : 1);
        rig.reach(1, Vector3.Lerp(front(0.28, 0.12, 1.08), meet?.at ?? front(0.5, 0.05, 1.08), k));
        tray();
        break;
      }
      case "phoneEar":
        rig.reach(1, rig.point("head").add(right.scale(0.09 * hs)));
        rig.shape(1, "flat");
        break;
      default:
        if (held === "phone" || held === "note" || held === "coins") {
          rig.reach(1, front(0.42, 0.08, 1.05));
          if (held === "note") rig.shape(1, "pinch");
          else tray(held !== "phone");
        }
        break;
    }
  }

  /** The shutter rolling up and down with his hands, the tube light, the agarbatti's smoke, the crates. */
  private stepView(v: ShopView, dt: number, close: boolean) {
    const s = v.s;
    const a = s.act;
    const p = a.t < 1e8 ? clamp01(s.actT / a.t) : 0;
    // the shutter: in his hands while he lifts or pulls it, else where the brain has it
    let want = s.shutter;
    if (a.kind === "lift" || a.kind === "pull") {
      const bar = shutterBar(a, p);
      want = 1 - clamp01((2.68 - bar) / 2.66);
      if (a.kind === "lift" && p > 0.85) want = Math.min(1, want + (p - 0.85) * 8);
    }
    v.shut += (want - v.shut) * Math.min(1, dt * 14);
    if (close || Math.abs(v.shut - s.shutter) > 0.01) this.paintShut(v);
    // the tube
    const b = Bazaar.tube(s.light, this.t);
    // (bright enough to bloom where the graphics have bloom)
    v.tubeMat.emissiveColor.set(1.7 * b, 1.8 * b, 1.9 * b);
    v.tubeMat.disableLighting = b > 0.5;
    // the agarbatti: burning down after the morning's lighting, its smoke curling up
    const burning = s.agarbatti > 0 && s.present;
    v.stick?.setEnabled(burning);
    v.ember?.setEnabled(burning);
    if (v.stick && burning) {
      const left = clamp01(s.agarbatti / 240);
      v.stick.scaling.y = 0.4 + 0.6 * left;
      const top = W(s, 1.02, s.def.w / 2 - WALL - 0.13, 1.92 + 0.22 * (0.4 + 0.6 * left));
      v.stick.position.copyFrom(top).addInPlace(new Vector3(0, -0.11 * (0.4 + 0.6 * left), 0));
      v.ember!.position.copyFrom(top);
      v.smoke.forEach((sm, i) => {
        const ph = (this.t * 0.35 + i / 3) % 1;
        sm.setEnabled(close);
        sm.position.copyFrom(top).addInPlace(new Vector3(Math.sin(this.t * 1.3 + i * 2) * 0.03 * ph, 0.03 + ph * 0.35, Math.cos(this.t + i) * 0.02 * ph));
        sm.scaling.setAll(0.6 + ph * 1.6);
        sm.visibility = 1 - ph;
      });
    } else for (const sm of v.smoke) sm.setEnabled(false);
    // the crates: out on the patla, on the sacks for the night, or between his palms
    if (v.crates) {
      if (s.crates === "out" && !(a.kind === "pick" && a.holdEnd === "crate" && p > 0.45)) {
        const co = crateOut(s.def);
        v.crates.position.copyFrom(W(s, co.u, co.v, 0.06));
        v.crates.rotation.y = outYaw(s.def);
      } else if (s.crates === "in" && !(a.kind === "pick" && a.holdEnd === "crate" && p > 0.45)) {
        const ci = crateIn(s.def);
        v.crates.position.copyFrom(W(s, ci.u, ci.v, SACK_H));
        v.crates.rotation.y = outYaw(s.def);
      } else {
        const k = this.keepers.find((x) => x.s === s);
        const m = k?.npc.model;
        if (m) {
          const l = handFrame(m, 0, "palm");
          const r = handFrame(m, 1, "palm");
          if (l && r) v.crates.position.copyFrom(l.pos.add(r.pos).scaleInPlace(0.5)).addInPlace(new Vector3(0, -0.02, 0));
          else {
            m.palmL.computeWorldMatrix(true);
            v.crates.position.copyFrom(m.palmL.getAbsolutePosition());
          }
          v.crates.rotation.y = k!.npc.yaw + Math.PI / 2;
        }
      }
    }
  }
}

