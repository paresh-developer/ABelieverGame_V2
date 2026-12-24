import { Mesh, MeshBuilder, Quaternion, TransformNode, Vector3 } from "@babylonjs/core";
import type { PersonModel } from "../npc/PersonModel";
import { PujaKit } from "./PujaKit";
import { CHOWKI, FLOOR, GANESHA, KALASH, LINGA, PANDIT, PANDIT_YAW, SEAT, SEAT_YAW, STOOL, THALI, TRAY, TRAY_YAW } from "./place";

/** A thing held fast in the fist (PropDef.follow), turned into the hand's frame: its up (+y) along the hand's x (the
 *  knuckle line, toward the index), its front (+z: a lota's lip) along the hand's y (ahead, past the knuckles). */
const IN_FIST = Quaternion.RotationQuaternionFromAxis(new Vector3(0, 0, 1), new Vector3(1, 0, 0), new Vector3(0, 1, 0));

/** Things the hands pick up. */
export type HandProp =
  | "lota" | "spoon" | "flower" | "bilva" | "akshat" | "dhoop" | "diya" | "aarti" | "ghanta" | "shankh"
  | "cloth" | "janeu" | "naivedya" | "paan" | "chandan"
  | "flowers" | "prasad"
  // the five katoris of panchamrit: each is picked up from the tray and poured from in its turn
  | "milk" | "curd" | "ghee" | "honey" | "sugar";

/** The panchamrit katoris, in the order of the abhishek. */
export const BOWLS = ["milk", "curd", "ghee", "honey", "sugar"] as const;

/** How a prop sits in the hand: in the fist, on the open palm, between thumb and finger, or in both hands. */
type Hold = "fist" | "palm" | "pinch" | "both";

interface PropDef {
  node: TransformNode;
  hold: Hold;
  /** Offset from the hand point to the prop's origin, in the person's frame (+x right, +y up, +z forward). */
  off: Vector3;
  /** Where it rests (world) and its turn there. */
  rest: Vector3;
  restYaw: number;
  /** Shown only while held (a single flower, a pinch of akshat…). */
  onlyHeld?: boolean;
  /** Held fast in the fist: it turns with the hand, its axis through the fist's hollow (a lota pours by the wrist
   *  turning it; kept upright by the wrist too, see PujaRig.steady), instead of keeping its own upright turn while
   *  the fingers pass through its neck. `p` is its origin from the grip point in the hand's frame (x across the
   *  knuckles from the little finger to the index, y from the wrist along the hand, z out of the palm's back). */
  follow?: { p: Vector3 };
}

interface Held {
  id: HandProp;
  side: 0 | 1;
  who: PersonModel;
  /** 0..1 blend from where it was to the hand (a short glide, so nothing pops). */
  k: number;
  from: Vector3;
  fromQ: Quaternion;
}

/**
 * The puja set in the sanctum: Arjun's asana, the thali with its katoris, flowers and bilva, the five
 * bowls of panchamrit, the kalash, a pair of tall brass samai lamps, a small Ganesha — and the things
 * his hands pick up. A held thing follows the real hand (the Blender body's fist or palm) every
 * frame and can be tilted (a lota pours, a diya circles).
 */
export class PujaProps {
  readonly kit: PujaKit;
  readonly root: TransformNode;
  readonly flames: Mesh[] = [];
  private defs = new Map<HandProp, PropDef>();
  private held: Held[] = [];
  /** Extra turn of each prop (pitch forward, roll to the side), set by the gesture. */
  readonly tilt = new Map<HandProp, { pitch: number; roll: number; yaw: number }>();
  /** The five panchamrit bowls, emptied one by one. */
  readonly bowls: { fill: Mesh; full: number }[] = [];
  /** The ghee lamp's and the aarti's flame (for lights and smoke). */
  diyaFlame!: Mesh;
  aartiFlame!: Mesh;
  dhoopTip!: Mesh;
  /** Pandit-ji's stool (hidden in a puja he is not at) */
  panditStool!: TransformNode;
  private trayNode!: TransformNode;

  constructor(kit: PujaKit) {
    this.kit = kit;
    this.root = new TransformNode("pujaSet", kit.scene);
    this.buildSet();
    this.buildHandProps();
    for (const id of ["flower", "flowers", "bilva", "akshat", "naivedya", "paan", "prasad", "shankh", "ghanta", "diya", "aarti"] as HandProp[]) this.kit.merge(this.defs.get(id)!.node);
  }

  // ------------------------------------------------------------------ the set on the floor
  private buildSet() {
    const K = this.kit;
    const R = this.root;
    const F = FLOOR;
    // the two low stools (patla), each with a red asana on it: Arjun's facing the linga, Pandit-ji's at his right
    const asanaStool = (name: string, at: Vector3, yaw: number) => {
      const n = new TransformNode(name, K.scene);
      n.parent = R;
      n.position.set(at.x, F, at.z);
      n.rotation.y = yaw;
      const W = STOOL.half * 2, D = STOOL.back + STOOL.front, cz = (STOOL.front - STOOL.back) / 2, top = 0.035;
      const wood = K.mat("#6e4124", { spec: 0.25 });
      K.box(`${name}Top`, W, top, D, wood, n, [0, STOOL.h - top / 2, cz]);
      // two runners under it, the way a patla stands, a little in from its sides
      for (const sx of [-1, 1]) K.box(`${name}Runner`, 0.06, STOOL.h - top, D - 0.06, K.mat("#5a331b", { spec: 0.2 }), n, [sx * (W / 2 - 0.07), (STOOL.h - top) / 2, cz]);
      K.box(`${name}Border`, W - 0.05, 0.012, D - 0.05, K.mat("#d4ac0d", { spec: 0.4 }), n, [0, STOOL.h + 0.006, cz]);
      K.box(`${name}Cloth`, W - 0.09, 0.014, D - 0.09, K.mat("#a3241c", { emissive: 0.05 }), n, [0, STOOL.h + 0.007, cz]);
      return n;
    };
    // (merged: a few draw calls on a phone)
    K.merge(asanaStool("arjunStool", SEAT, SEAT_YAW));
    this.panditStool = asanaStool("panditStool", PANDIT, PANDIT_YAW);
    K.merge(this.panditStool);
    /** a small low wooden stand: its top at `top` over the floor, w x d (a round one: d 0), under the samagri */
    const stand = (name: string, at: Vector3, w: number, d: number, yaw = 0) => {
      const n = new TransformNode(name, K.scene);
      n.parent = R;
      n.position.set(at.x, F, at.z);
      n.rotation.y = yaw;
      const h = at.y - F, t = 0.022;
      const wood = K.mat("#7a4a2a", { spec: 0.25 });
      if (d === 0) {
        K.cyl(`${name}Top`, t, w, w, wood, n, [0, h - t / 2, 0], 24);
        for (let i = 0; i < 3; i++) {
          const a = (i / 3) * Math.PI * 2 + 0.5;
          K.cyl(`${name}Leg`, h - t, 0.028, 0.034, wood, n, [Math.cos(a) * w * 0.34, (h - t) / 2, Math.sin(a) * w * 0.34], 8);
        }
      } else {
        K.box(`${name}Top`, w, t, d, wood, n, [0, h - t / 2, 0]);
        for (const sx of [-1, 1]) K.box(`${name}Runner`, 0.04, h - t, d - 0.04, K.mat("#5a331b", { spec: 0.2 }), n, [sx * (w / 2 - 0.04), (h - t) / 2, 0]);
      }
      return n;
    };

    // the samagri chowki, and the thali on it: brass plate, katoris of chandan, kumkum and akshat, a heap of white
    // flowers, bilva
    const tp = THALI;
    K.merge(stand("chowki", CHOWKI.pos, CHOWKI.w, CHOWKI.d));
    const plate = new TransformNode("thali", K.scene);
    plate.parent = R;
    plate.position.set(tp.x, tp.y, tp.z);
    K.cyl("thaliPlate", 0.014, 0.34, 0.32, K.brass(), plate, [0, 0.007, 0], 32);
    K.torus("thaliRim", 0.34, 0.014, K.brass(), plate, [0, 0.015, 0]);
    const katori = (hex: string, x: number, z: number, fillH = 0.012) => {
      K.lathe("katori", [[0, 0], [0.028, 0.002], [0.04, 0.018], [0.042, 0.026]], K.brass(), plate, [x, 0.014, z], 18);
      K.cyl("katoriFill", 0.004, 0.074, 0.06, K.mat(hex, { emissive: 0.15 }), plate, [x, 0.014 + fillH, z], 16);
    };
    katori("#f3dfa0", -0.09, 0.055); // chandan
    katori("#c0141c", 0.0, 0.1); // kumkum
    katori("#f7f3e6", 0.09, 0.055); // akshat
    // white flowers (mogra, kaner) and a few marigolds
    for (let i = 0; i < 11; i++) {
      const a = i * 2.4;
      const r = 0.02 + (i % 4) * 0.016;
      const b = this.blossom(plate, new Vector3(-0.07 + Math.cos(a) * r, 0.022 + (i % 3) * 0.008, -0.07 + Math.sin(a) * r), i % 4 === 0 ? "marigold" : "white", 0.045);
      b.rotation.set((i % 3) * 0.2 - 0.2, a, 0);
    }
    // bilva: three-leaved sprigs
    for (let i = 0; i < 5; i++) this.bilvaSprig(plate, new Vector3(0.08 + (i % 2) * 0.03, 0.02 + i * 0.003, -0.08 + i * 0.012), i * 1.3);
    // the dhoop stand with a few sticks (one is taken), and a small ghee diya
    K.cyl("dhoopStand", 0.02, 0.03, 0.05, K.brass(), plate, [0.14, 0.024, -0.02], 12);

    // the five bowls of panchamrit on a small tray, on its own stand behind the thali
    K.merge(stand("trayStand", TRAY, 0.16, 0.56, TRAY_YAW + Math.PI / 2));
    const tray = new TransformNode("panchamritTray", K.scene);
    tray.parent = R;
    tray.position.copyFrom(TRAY);
    tray.rotation.y = TRAY_YAW;
    K.box("tray", 0.5, 0.012, 0.13, K.brass(), tray, [0, 0.006, 0]);
    this.trayNode = tray;

    // the kalash on its stand, on a red cloth with a little heap of rice under it: copper pot, mango leaves, a coconut
    // in red cloth, kalava round the neck, a swastik
    const ks = stand("kalashStand", KALASH, 0.25, 0.25);
    K.box("kalashCloth", 0.25, 0.006, 0.25, K.mat("#b3261e", { emissive: 0.08 }), ks, [0, KALASH.y - F + 0.003, 0]);
    K.cyl("kalashRice", 0.012, 0.16, 0.2, K.mat("#f4efe0", { emissive: 0.15 }), ks, [0, KALASH.y - F + 0.008, 0], 18);
    K.merge(ks);
    const kp = new TransformNode("kalash", K.scene);
    kp.parent = R;
    kp.position.set(KALASH.x, KALASH.y + 0.012, KALASH.z);
    K.lathe("kalashPot", [[0, 0], [0.06, 0.004], [0.11, 0.07], [0.115, 0.11], [0.08, 0.17], [0.055, 0.2], [0.07, 0.215]], K.copper(), kp, [0, 0, 0], 28);
    K.torus("kalava", 0.115, 0.008, K.mat("#d8261c", { emissive: 0.2 }), kp, [0, 0.19, 0], [Math.PI / 2, 0, 0]);
    K.box("swastik", 0.05, 0.05, 0.002, K.mat("#c0141c", { emissive: 0.4 }), kp, [0, 0.1, -0.112]);
    for (let i = 0; i < 7; i++) {
      const lf = K.leaf("mangoLeaf", 0.16, 0.05, K.mat("#2f7d32", { emissive: 0.08 }), kp);
      lf.position.set(0, 0.21, 0);
      lf.rotation.set(-0.9, (i / 7) * Math.PI * 2, 0);
    }
    K.sphere("coconut", 0.12, K.mat("#7a4a22"), kp, [0, 0.27, 0], [1, 1.15, 1], 12);
    K.sphere("coconutCloth", 0.125, K.mat("#d8261c", { emissive: 0.12 }), kp, [0, 0.245, 0], [1.02, 0.6, 1.02], 12);

    // two tall brass samai lamps either side of the linga, five wicks each, burning
    for (const sx of [-1, 1]) {
      const sp = new TransformNode("samai", K.scene);
      sp.parent = R;
      sp.position.set(LINGA.pos.x + sx * 0.82, F, LINGA.pos.z - 0.05);
      K.cyl("samaiFoot", 0.04, 0.14, 0.2, K.brass(), sp, [0, 0.02, 0], 20);
      K.cyl("samaiStem", 0.78, 0.03, 0.04, K.brass(), sp, [0, 0.43, 0], 12);
      for (const y of [0.25, 0.5]) K.torus("samaiRing", 0.06, 0.016, K.brass(), sp, [0, y, 0], [Math.PI / 2, 0, 0]);
      K.lathe("samaiCup", [[0, 0], [0.04, 0.01], [0.1, 0.035], [0.11, 0.045]], K.brass(), sp, [0, 0.82, 0], 20);
      K.cyl("samaiPeacock", 0.12, 0.0, 0.05, K.brass(), sp, [0, 0.93, 0], 10);
      for (let w = 0; w < 5; w++) {
        const a = (w / 5) * Math.PI * 2;
        this.flame(sp, new Vector3(Math.cos(a) * 0.085, 0.885, Math.sin(a) * 0.085), 0.05);
      }
    }

    this.buildGanesha();
    // many little parts, few draw calls (phones)
    for (const n of [plate, kp]) K.merge(n);
  }

  private bilvaSprig(parent: TransformNode, at: Vector3, yaw: number, scale = 1) {
    const K = this.kit;
    const g = new TransformNode("bilva", K.scene);
    g.parent = parent;
    g.position.copyFrom(at);
    g.rotation.y = yaw;
    const m = K.mat("#3f8f3a", { emissive: 0.1, spec: 0.3 });
    for (let i = 0; i < 3; i++) {
      const lf = K.leaf("bilvaLeaf", 0.05 * scale, 0.026 * scale, m, g);
      lf.rotation.set(-0.15, (i - 1) * 0.75, 0);
    }
    return g;
  }

  /**
   * A flower you can read at arm's length: five (or, for a marigold, a ruff of) petals round a
   * golden eye. `size` is the flower's width in metres. Face up (+y) in its node.
   */
  blossom(parent: TransformNode, at: Vector3, kind: "white" | "marigold" | "hibiscus" | "rose", size = 0.06) {
    const K = this.kit;
    const g = new TransformNode("blossom", K.scene);
    g.parent = parent;
    g.position.copyFrom(at);
    if (kind === "marigold") {
      // a ball of ruffled orange petals
      const m = K.mat("#f08a0c", { emissive: 0.3, spec: 0.1 });
      K.sphere("marigold", size * 0.8, m, g, [0, size * 0.12, 0], [1, 0.62, 1], 8);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const pt = K.sphere("marigoldPetal", size * 0.42, K.mat(i % 2 ? "#f5a31a" : "#e8760a", { emissive: 0.3 }), g, [Math.cos(a) * size * 0.36, size * 0.03, Math.sin(a) * size * 0.36], [1, 0.4, 0.8], 5);
        pt.rotation.y = -a;
      }
      return g;
    }
    const col = kind === "white" ? "#fffdf3" : kind === "hibiscus" ? "#d81b2a" : "#f06a8a";
    const pm = K.mat(col, { emissive: kind === "white" ? 0.35 : 0.25, spec: 0.15 });
    const n = 5;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const pt = K.sphere("petal", size * 0.56, pm, g, [Math.cos(a) * size * 0.27, size * 0.06, Math.sin(a) * size * 0.27], [1, 0.22, 0.62], 6);
      pt.rotation.set(0, -a + Math.PI / 2, 0.25);
    }
    K.sphere("blossomEye", size * 0.28, K.mat("#f4c20d", { emissive: 0.5 }), g, [0, size * 0.1, 0], [1, 0.6, 1], 6);
    return g;
  }

  /** A small Ganesha (sindoor-orange) on a stand, with his modak and mouse. */
  private buildGanesha() {
    const K = this.kit;
    const g = new TransformNode("ganesha", K.scene);
    g.parent = this.root;
    g.position.copyFrom(GANESHA);
    g.rotation.y = Math.atan2(SEAT.x - GANESHA.x, SEAT.z - GANESHA.z);
    const body = K.mat("#e0571f", { emissive: 0.3, spec: 0.3 });
    const gold = K.brass();
    K.box("ganStand", 0.36, 0.3, 0.3, K.mat("#efe6d6", { emissive: 0.1 }), g, [0, 0.15, 0]);
    K.box("ganCloth", 0.38, 0.02, 0.32, K.mat("#d8261c", { emissive: 0.15 }), g, [0, 0.31, 0]);
    const y0 = 0.32;
    K.sphere("ganBelly", 0.2, body, g, [0, y0 + 0.1, 0.01], [1, 0.95, 0.9], 14);
    K.sphere("ganLegs", 0.24, body, g, [0, y0 + 0.03, 0.03], [1.1, 0.35, 0.8], 12);
    K.sphere("ganChest", 0.15, body, g, [0, y0 + 0.2, -0.005], [1, 0.8, 0.8], 12);
    K.sphere("ganHead", 0.14, body, g, [0, y0 + 0.31, 0.0], [1, 1, 0.95], 14);
    for (const sx of [-1, 1]) K.sphere("ganEar", 0.12, body, g, [sx * 0.085, y0 + 0.31, -0.02], [0.35, 1, 0.8], 10);
    // trunk curling to his left
    const pts: Vector3[] = [];
    for (let i = 0; i <= 10; i++) {
      const u = i / 10;
      pts.push(new Vector3(-Math.sin(u * 2.2) * 0.05, y0 + 0.29 - u * 0.16, 0.065 + Math.sin(u * Math.PI) * 0.03));
    }
    const trunk = K.keep(MeshBuilderTube(K, pts), g);
    trunk.material = body;
    K.cyl("ganCrown", 0.11, 0.02, 0.1, gold, g, [0, y0 + 0.42, -0.005], 12);
    K.sphere("ganCrownTop", 0.03, gold, g, [0, y0 + 0.49, -0.005]);
    K.sphere("ganTilak", 0.018, K.mat("#c0141c", { emissive: 0.6 }), g, [0, y0 + 0.35, 0.068], [1, 1.4, 0.4], 6);
    for (const sx of [-1, 1]) K.sphere("ganArm", 0.06, body, g, [sx * 0.11, y0 + 0.14, 0.04], [0.8, 1.3, 0.8], 8);
    K.cyl("ganModak", 0.04, 0.0, 0.04, K.mat("#f6e3b4", { emissive: 0.2 }), g, [-0.11, y0 + 0.11, 0.08], 8);
    K.sphere("ganMouse", 0.05, K.mat("#7f7f7f"), g, [0.1, y0 - 0.0, 0.11], [1.3, 0.8, 1], 8);
    K.sphere("ganGarland", 0.2, K.mat("#f39c12", { emissive: 0.3 }), g, [0, y0 + 0.19, 0.02], [0.85, 0.25, 0.7], 10);
    K.merge(g);
  }

  /** A flickering flame (billboard teardrop with a hot core). */
  flame(parent: TransformNode, at: Vector3, h = 0.06) {
    const K = this.kit;
    const f = K.keep(MeshPlane(K, h * 0.55, h), parent);
    f.material = K.glow("#ffb347", 2.4, 1, K.flameTex());
    f.position.copyFrom(at).addInPlaceFromFloats(0, h * 0.42, 0);
    f.billboardMode = Mesh.BILLBOARDMODE_Y;
    this.flames.push(f);
    return f;
  }

  // ------------------------------------------------------------------ hand props
  private buildHandProps() {
    const K = this.kit;
    const F = FLOOR;
    const tp = THALI;
    /** a place on the floor (or on something: y over the floor) by Arjun's seat: x to his right, z ahead of him */
    const bySeat = (x: number, y: number, z: number): [number, number, number] => [SEAT.x + x, F + y, SEAT.z + z];
    /** on Pandit-ji's stool beside him: x to his right, z ahead of him */
    const byPandit = (x: number, y: number, z: number): [number, number, number] => {
      const c = Math.cos(PANDIT_YAW), sn = Math.sin(PANDIT_YAW);
      return [PANDIT.x + x * c + z * sn, F + y, PANDIT.z - x * sn + z * c];
    };
    const ct = CHOWKI.pos.y - F;
    const add = (id: HandProp, hold: Hold, off: [number, number, number], rest: [number, number, number], restYaw = 0, onlyHeld = false) => {
      const node = new TransformNode(`prop_${id}`, K.scene);
      node.parent = null;
      node.position.set(...rest);
      node.rotationQuaternion = Quaternion.FromEulerAngles(0, restYaw, 0);
      this.defs.set(id, { node, hold, off: new Vector3(...off), rest: new Vector3(...rest), restYaw, onlyHeld });
      this.tilt.set(id, { pitch: 0, roll: 0, yaw: 0 });
      if (onlyHeld) node.setEnabled(false);
      return node;
    };

    // copper lota: held at the neck; the lip is 2.6 cm above the origin, the belly below
    {
      // (on the chowki behind the thali)
      const n = add("lota", "fist", [0, 0.0, 0.02], bySeat(0.385, ct + 0.105, -0.53));
      this.defs.get("lota")!.follow = { p: new Vector3(-0.018, 0.028, -0.04) };
      K.lathe("lota", [[0, -0.105], [0.035, -0.103], [0.062, -0.07], [0.066, -0.045], [0.05, -0.012], [0.032, 0.004], [0.03, 0.016], [0.04, 0.026]], K.copper(), n, [0, 0, 0], 24);
      K.cyl("lotaWater", 0.002, 0.058, 0.058, K.mat("#bfe3ff", { emissive: 0.3, spec: 0.8 }), n, [0, 0.012, 0], 16);
    }
    // panchapatra spoon (achamani)
    {
      const n = add("spoon", "pinch", [0, -0.01, 0.01], [tp.x - 0.05, tp.y + 0.022, tp.z - 0.13], 0.4);
      K.box("spoonHandle", 0.008, 0.004, 0.11, K.brass(), n, [0, 0, 0.0]);
      K.sphere("spoonBowl", 0.026, K.brass(), n, [0, -0.004, 0.06], [1, 0.4, 1.2], 8);
    }
    // a single white flower (with akshat on it), shown while held
    {
      const n = add("flower", "pinch", [-0.02, -0.004, -0.041], [tp.x - 0.06, tp.y + 0.03, tp.z - 0.07], 0, true);
      this.blossom(n, new Vector3(0, 0, 0), "white", 0.062);
      // a few grains of akshat on it
      for (let i = 0; i < 4; i++) K.sphere("flowerAkshat", 0.006, K.mat("#fffaf0", { emissive: 0.3 }), n, [Math.cos(i * 1.7) * 0.007, 0.012, Math.sin(i * 1.7) * 0.007], [1, 0.6, 2], 4);
    }
    // both hands full of flowers (mantra pushpanjali): white, marigold, a rose and a hibiscus, heaped in the cupped palms
    {
      const n = add("flowers", "both", [0, 0.03, -0.06], [tp.x - 0.06, tp.y + 0.03, tp.z - 0.07], 0, true);
      const heap: [number, number, number, "white" | "marigold" | "hibiscus" | "rose"][] = [
        [0, 0.02, 0, "white"], [0.045, 0.008, 0.012, "marigold"], [-0.045, 0.008, 0.01, "white"], [0.01, 0.006, 0.045, "rose"],
        [0.012, 0.004, -0.042, "marigold"], [-0.03, 0.012, -0.03, "white"], [0.035, 0.014, -0.025, "white"], [-0.025, 0.004, 0.04, "hibiscus"],
      ];
      for (const [x, y, z, kind] of heap) {
        const b = this.blossom(n, new Vector3(x, y, z), kind, 0.055);
        b.rotation.set(x * 4, x * 30 + z * 20, z * 4);
      }
    }
    // a bilva sprig
    {
      const n = add("bilva", "pinch", [0, 0.005, 0.01], [tp.x + 0.09, tp.y + 0.03, tp.z - 0.07], 0, true);
      this.bilvaSprig(n, new Vector3(0, 0, 0), 0, 1.2);
    }
    // a pinch of akshat
    {
      const n = add("akshat", "pinch", [-0.005, -0.011, -0.004], [tp.x + 0.09, tp.y + 0.03, tp.z + 0.055], 0, true);
      for (let i = 0; i < 6; i++) K.sphere("grain", 0.007, K.mat("#fffaf0", { emissive: 0.3 }), n, [Math.cos(i) * 0.006, 0, Math.sin(i * 1.7) * 0.006], [1, 0.6, 2], 4);
    }
    // three incense sticks, lit
    {
      const n = add("dhoop", "fist", [0, 0.0, 0.0], [tp.x + 0.14, tp.y + 0.12, tp.z - 0.02], 0);
      this.defs.get("dhoop")!.follow = { p: new Vector3(0, 0.02, -0.02) };
      for (let i = 0; i < 3; i++) {
        const s = K.cyl("dhoopStick", 0.22, 0.004, 0.004, K.mat("#5b2c1a"), n, [(i - 1) * 0.008, 0.08, 0], 5);
        s.rotation.z = (i - 1) * 0.06;
      }
      this.dhoopTip = K.sphere("dhoopTip", 0.012, K.glow("#ff6a1a", 2.6), n, [0, 0.19, 0], [1, 1, 1], 6);
    }
    // the ghee diya (brass, on a short stem)
    {
      // a brass ghee diya on a stem: a wide cup of golden ghee, a cotton wick at the spout, a tall flame
      const n = add("diya", "fist", [0, 0.0, 0.0], [tp.x + 0.0, tp.y + 0.065, tp.z - 0.12], 0);
      this.defs.get("diya")!.follow = { p: new Vector3(0.04, 0.03, 0.01) };
      K.cyl("diyaStem", 0.09, 0.022, 0.03, K.brass(), n, [0, 0.0, 0], 12);
      K.cyl("diyaFoot", 0.012, 0.075, 0.08, K.brass(), n, [0, -0.05, 0], 18);
      K.torus("diyaKnop", 0.03, 0.012, K.brass(), n, [0, 0.02, 0]);
      K.lathe("diyaCup", [[0, 0], [0.025, 0.004], [0.058, 0.022], [0.062, 0.034]], K.brass(), n, [0, 0.045, 0], 20);
      const lip = K.sphere("diyaLip", 0.04, K.brass(), n, [0, 0.074, 0.058], [0.8, 0.35, 1.3], 8);
      lip.rotation.x = -0.15;
      K.cyl("diyaGhee", 0.003, 0.108, 0.108, K.mat("#f5c542", { emissive: 0.45, spec: 0.9, power: 90 }), n, [0, 0.073, 0], 20);
      K.cyl("diyaWick", 0.022, 0.003, 0.01, K.mat("#fff6e0", { emissive: 0.5 }), n, [0, 0.083, 0.06], 6).rotation.x = 0.5;
      this.diyaFlame = this.flame(n, new Vector3(0, 0.09, 0.064), 0.075);
    }
    // the camphor aarti: a brass plate with a handle, camphor burning in the middle
    {
      // (on the chowki behind the thali, its plate toward it)
      const n = add("aarti", "fist", [-0.012, 0.0, 0.065], bySeat(0.5, ct + 0.012, -0.56), 0.3);
      K.box("aartiHandle", 0.016, 0.01, 0.12, K.brass(), n, [0, 0, -0.02]);
      K.cyl("aartiPlate", 0.01, 0.13, 0.12, K.brass(), n, [0, 0.005, 0.1], 24);
      K.sphere("camphor", 0.025, K.mat("#ffffff", { emissive: 0.6 }), n, [0, 0.016, 0.1], [1, 0.6, 1], 6);
      this.aartiFlame = this.flame(n, new Vector3(0, 0.02, 0.1), 0.11);
    }
    // the ghanti (bell) for the left hand
    {
      // (on the floor by Arjun's left hip: his left hand rings it)
      const n = add("ghanta", "fist", [0, 0.02, 0.0], bySeat(-0.38, 0.08, 0.0), 0);
      this.defs.get("ghanta")!.follow = { p: new Vector3(0, 0.02, 0) };
      K.cyl("ghantaHandle", 0.08, 0.016, 0.02, K.brass(), n, [0, 0.0, 0], 10);
      K.sphere("ghantaKnob", 0.03, K.brass(), n, [0, 0.05, 0], [1, 1.3, 1], 8);
      K.lathe("ghantaBell", [[0.012, 0], [0.03, -0.02], [0.042, -0.06], [0.048, -0.075]], K.brass(), n, [0, -0.035, 0], 20);
    }
    // the shankh (conch), white with a pink mouth
    {
      // (on the floor before Pandit-ji's right knee: he blows it)
      const n = add("shankh", "both", [0, 0.01, 0.12], bySeat(0.56, 0.03, 0.66), 1.2);
      const pts: Vector3[] = [];
      for (let i = 0; i <= 16; i++) {
        const u = i / 16;
        pts.push(new Vector3(Math.sin(u * 7) * 0.012 * (1 - u), Math.cos(u * 7) * 0.012 * (1 - u), -0.08 + u * 0.16));
      }
      const tube = K.keep(MeshBuilderTube(K, pts, (i) => 0.012 + Math.sin((i / 16) * Math.PI) * 0.032), n);
      tube.material = K.mat("#f8f1e4", { emissive: 0.2, spec: 0.7 });
      K.sphere("shankhMouth", 0.05, K.mat("#f2a3a0", { emissive: 0.2 }), n, [0.0, 0.0, 0.07], [0.7, 1, 0.3], 10);
    }
    // a red cloth, folded
    add("cloth", "palm", [0.02, 0.032, -0.02], bySeat(0.665, ct + 0.007, -0.57), 0.2);
    K.box("clothFold", 0.09, 0.012, 0.06, K.mat("#c81d25", { emissive: 0.15 }), this.defs.get("cloth")!.node, [0, 0, 0]);
    K.box("clothBorder", 0.09, 0.013, 0.012, K.mat("#e0b030", { spec: 0.5 }), this.defs.get("cloth")!.node, [0, 0, 0.025]);
    // the janeu, coiled
    add("janeu", "palm", [0, 0.01, 0.02], bySeat(0.69, ct + 0.006, -0.32), 0);
    K.torus("janeuCoil", 0.05, 0.004, K.mat("#fffdf2", { emissive: 0.4 }), this.defs.get("janeu")!.node, [0, 0, 0]);
    K.torus("janeuCoil2", 0.042, 0.004, K.mat("#f5c518", { emissive: 0.3 }), this.defs.get("janeu")!.node, [0, 0.004, 0]);
    // the naivedya plate: sheera, a banana, a sweet
    {
      // (on the floor by Arjun's left side, the kalash before it)
      const n = add("naivedya", "both", [0, 0.0, 0.02], bySeat(-0.4, 0.01, -0.24), 0);
      K.cyl("naivPlate", 0.01, 0.17, 0.16, K.brass(), n, [0, 0, 0], 24);
      K.sphere("sheera", 0.08, K.mat("#e7a93a", { emissive: 0.2 }), n, [0.02, 0.02, 0], [1, 0.45, 1], 12);
      for (let i = 0; i < 4; i++) K.sphere("kaju", 0.012, K.mat("#f1e3c2"), n, [0.02 + Math.cos(i * 1.6) * 0.022, 0.038, Math.sin(i * 1.6) * 0.022], [1, 0.6, 1.4], 4);
      const ban = K.cyl("banana", 0.12, 0.018, 0.022, K.mat("#f4d03f", { emissive: 0.15 }), n, [-0.045, 0.014, 0], 10);
      ban.rotation.set(Math.PI / 2, 0.3, 0);
      K.sphere("tulsi", 0.02, K.mat("#2e7d32"), n, [0.05, 0.02, 0.04], [1, 0.3, 1], 5);
    }
    // paan with supari and a coin
    {
      const n = add("paan", "palm", [0, 0.012, 0.03], bySeat(0.7, ct + 0.012, -0.44), 0);
      const lf = K.leaf("paanLeaf", 0.09, 0.07, K.mat("#3f8f3a", { emissive: 0.08, spec: 0.4 }), n);
      lf.position.z = -0.045;
      K.sphere("supari", 0.02, K.mat("#8a5a2b"), n, [0, 0.01, 0], [1, 0.8, 1], 6);
      K.cyl("coin", 0.003, 0.024, 0.024, K.mat("#d7d7d7", { spec: 0.9, emissive: 0.15 }), n, [0.018, 0.008, 0.012], 14);
    }
    // a little chandan on the three middle fingers (shown while drawing the tripundra)
    {
      const n = add("chandan", "palm", [0, 0.0, 0.05], [tp.x - 0.09, tp.y + 0.03, tp.z + 0.055], 0, true);
      K.sphere("chandanDab", 0.02, K.mat("#f3dfa0", { emissive: 0.3 }), n, [0, 0, 0], [1.6, 0.4, 1], 6);
    }
    // prasad: a little sheera on a piece of banana leaf, given at the end
    {
      // (shown once in Pandit-ji's hand: it comes from beside him on his stool)
      const n = add("prasad", "pinch", [-0.02, -0.01, 0.0], byPandit(0.2, STOOL.h + 0.03, 0.05), 0, true);
      K.leaf("prasadLeaf", 0.06, 0.045, K.mat("#4a9a3c", { emissive: 0.08, spec: 0.3 }), n).position.z = -0.03;
      K.sphere("prasadSheera", 0.034, K.mat("#e9a83a", { emissive: 0.25 }), n, [0, 0.008, 0], [1, 0.5, 1], 8);
    }
    // the five katoris of panchamrit on their tray: milk, curd, ghee, honey, sugar
    {
      const tray = this.trayNode;
      tray.computeWorldMatrix(true);
      const cols = ["#fbf8ef", "#f4efe0", "#f5c542", "#c98a16", "#fffdf7"];
      BOWLS.forEach((id, i) => {
        const at = Vector3.TransformCoordinates(new Vector3(-0.19 + i * 0.095, 0.012, 0), tray.getWorldMatrix());
        // held at the near rim between thumb and fingers; the bowl sits in front of the hand
        const n = add(id, "pinch", [-0.053, -0.01, 0.02], [at.x, at.y, at.z], tray.rotation.y);
        // held fast by the rim (thumb inside it, fingers under), turned with the hand: the wrist tips it to pour
        this.defs.get(id)!.follow = { p: new Vector3(-0.05, 0.04, 0.04) };
        K.lathe("katori", [[0, 0], [0.028, 0.003], [0.044, 0.02], [0.047, 0.034], [0.05, 0.036]], K.brass(), n, [0, 0, 0], 20);
        const look = id === "sugar"
          ? K.mat(cols[i], { emissive: 0.25, spec: 0.2 })
          : K.mat(cols[i], { emissive: id === "ghee" || id === "honey" ? 0.35 : 0.2, spec: id === "ghee" || id === "honey" ? 0.95 : 0.5, power: 90 });
        const fill = K.cyl(`${id}Fill`, 0.004, 0.084, 0.07, look, n, [0, 0.026, 0], 18);
        if (id === "sugar") for (let k = 0; k < 7; k++) K.sphere("sugarGrain", 0.012, look, n, [Math.cos(k * 2.3) * 0.022, 0.03, Math.sin(k * 2.3) * 0.022], [1, 0.7, 1], 4);
        this.bowls.push({ fill, full: 0.026 });
      });
    }
  }

  // ------------------------------------------------------------------ holding
  node(id: HandProp) {
    return this.defs.get(id)!.node;
  }

  isHeld(id: HandProp) {
    return this.held.some((h) => h.id === id);
  }

  /** Take a prop into a hand (side 0 = left, 1 = right). */
  take(id: HandProp, who: PersonModel, side: 0 | 1 = 1) {
    if (this.isHeld(id)) return;
    const d = this.defs.get(id)!;
    d.node.setEnabled(true);
    d.node.computeWorldMatrix(true);
    this.held.push({ id, side, who, k: 0, from: d.node.position.clone(), fromQ: (d.node.rotationQuaternion ?? Quaternion.Identity()).clone() });
  }

  /** Put it back where it rests (or let it vanish: a flower that was offered). */
  put(id: HandProp, gone = false) {
    const i = this.held.findIndex((h) => h.id === id);
    if (i < 0) return;
    this.held.splice(i, 1);
    const d = this.defs.get(id)!;
    this.tilt.set(id, { pitch: 0, roll: 0, yaw: 0 });
    if (gone || d.onlyHeld) {
      d.node.setEnabled(false);
      d.node.position.copyFrom(d.rest);
      return;
    }
    this.returning.push({ id, t: 0, from: d.node.position.clone(), fromQ: d.node.rotationQuaternion!.clone() });
  }

  /** Put everything back at once. */
  putAll() {
    for (const h of [...this.held]) this.put(h.id);
  }

  private basis = new Quaternion();
  private returning: { id: HandProp; t: number; from: Vector3; fromQ: Quaternion }[] = [];

  /** Where a prop's working end is now (the lota's lip, the flame, the incense tip), world. */
  tipOf(id: HandProp): Vector3 {
    const d = this.defs.get(id)!;
    d.node.computeWorldMatrix(true);
    const local =
      id === "lota" ? new Vector3(0, 0.026, 0.04) :
      id === "dhoop" ? new Vector3(0, 0.19, 0) :
      id === "diya" ? new Vector3(0, 0.13, 0.064) :
      (BOWLS as readonly string[]).includes(id) ? new Vector3(0, 0.032, 0.05) :
      id === "aarti" ? new Vector3(0, 0.06, 0.1) :
      id === "shankh" ? new Vector3(0, 0, 0.09) :
      Vector3.Zero();
    return Vector3.TransformCoordinates(local, d.node.getWorldMatrix());
  }

  /** The prop's local up in world space (which way a lota's mouth faces). */
  upOf(id: HandProp): Vector3 {
    const d = this.defs.get(id)!;
    return Vector3.TransformNormal(Vector3.Up(), d.node.computeWorldMatrix(true)).normalize();
  }

  /** Leave it somewhere new (a paan offered on the yoni stays there). */
  leaveAt(id: HandProp, at: Vector3, yaw = 0) {
    const d = this.defs.get(id)!;
    d.rest = at.clone();
    d.restYaw = yaw;
    d.onlyHeld = false;
    this.put(id);
  }

  /** Back to the start (each new puja). */
  resetAll(rest: Map<HandProp, Vector3>) {
    this.putAll();
    this.returning = [];
    for (const [id, d] of this.defs) {
      const r = rest.get(id);
      if (r) d.rest.copyFrom(r);
      d.node.position.copyFrom(d.rest);
      d.node.setEnabled(!d.onlyHeld);
    }
  }

  /** Where each prop rests now (taken at the start so a new puja can put things back). */
  restPlaces(): Map<HandProp, Vector3> {
    const m = new Map<HandProp, Vector3>();
    for (const [id, d] of this.defs) m.set(id, d.rest.clone());
    return m;
  }

  update(dt: number) {
    for (const h of this.held) {
      const who = h.who;
      const yaw = who.root.rotation.y;
      const skin = who.skin;
      const d = this.defs.get(h.id)!;
      // the hand point
      let p: Vector3 | null = null;
      if (d.hold === "both") {
        const a = skin?.palmCentre(0, new Vector3()) ?? who.palmL.getAbsolutePosition().clone();
        const b = skin?.palmCentre(1, new Vector3()) ?? who.palmR.getAbsolutePosition().clone();
        p = a.add(b).scale(0.5);
      } else if (d.hold === "fist") p = skin?.grip(h.side)?.pos ?? null;
      else if (d.hold === "pinch") p = skin?.pinch(h.side)?.pos ?? null;
      else p = skin?.palmCentre(h.side, new Vector3()) ?? null;
      if (!p) {
        const palm = h.side ? who.palmR : who.palmL;
        palm.computeWorldMatrix(true);
        p = palm.getAbsolutePosition().clone();
      }
      const tl = this.tilt.get(h.id)!;
      const q = Quaternion.RotationYawPitchRoll(yaw + tl.yaw, tl.pitch, tl.roll);
      const off = Vector3.Zero();
      d.off.rotateByQuaternionToRef(Quaternion.RotationYawPitchRoll(yaw, 0, 0), off);
      const target = p.add(off);
      const B = d.follow ? skin?.handBasis(h.side, this.basis) : null;
      if (B && d.follow) {
        // held fast: its up along the knuckle line (thumb side up), its lip ahead along the hand
        h.k = Math.min(1, h.k + dt / 0.28);
        const k = h.k * h.k * (3 - 2 * h.k);
        const qT = B.multiply(IN_FIST);
        const pT = p.add(d.follow.p.rotateByQuaternionToRef(B, new Vector3()));
        Vector3.LerpToRef(h.from, pT, k, d.node.position);
        d.node.rotationQuaternion = Quaternion.Slerp(h.fromQ, qT, k);
        continue;
      }
      h.k = Math.min(1, h.k + dt / 0.28);
      const k = h.k * h.k * (3 - 2 * h.k);
      Vector3.LerpToRef(h.from, target, k, d.node.position);
      d.node.rotationQuaternion = Quaternion.Slerp(h.fromQ, q, k);
    }
    for (let i = this.returning.length - 1; i >= 0; i--) {
      const r = this.returning[i];
      const d = this.defs.get(r.id)!;
      r.t = Math.min(1, r.t + dt / 0.35);
      const k = r.t * r.t * (3 - 2 * r.t);
      Vector3.LerpToRef(r.from, d.rest, k, d.node.position);
      d.node.rotationQuaternion = Quaternion.Slerp(r.fromQ, Quaternion.FromEulerAngles(0, d.restYaw, 0), k);
      if (r.t >= 1) this.returning.splice(i, 1);
    }
  }

  /** Every mesh of the set and the props (for the render layer). */
  allMeshes(): Mesh[] {
    return this.kit.meshes;
  }

  /** The bowl of the liquid being poured empties (0..1 used). */
  drainBowl(i: number, used: number) {
    const b = this.bowls[i];
    if (!b) return;
    b.fill.position.y = b.full - used * 0.016;
    b.fill.scaling.setAll(1 - used * 0.3);
    b.fill.isVisible = used < 0.98;
  }

  resetBowls() {
    this.bowls.forEach((_, i) => this.drainBowl(i, 0));
  }
}

// small mesh helpers (kept here so PujaKit stays generic)
function MeshBuilderTube(K: PujaKit, path: Vector3[], radius?: (i: number) => number) {
  return radius
    ? MeshBuilder.CreateTube("pujaTube", { path, radiusFunction: (i) => radius(i), tessellation: 12, cap: Mesh.CAP_ALL }, K.scene)
    : MeshBuilder.CreateTube("pujaTube", { path, radius: 0.02, tessellation: 10, cap: Mesh.CAP_ALL }, K.scene);
}
function MeshPlane(K: PujaKit, w: number, h: number) {
  return MeshBuilder.CreatePlane("pujaFlame", { width: w, height: h }, K.scene);
}
