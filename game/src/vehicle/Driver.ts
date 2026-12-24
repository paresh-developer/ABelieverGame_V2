import { Color3, Mesh, MeshBuilder, Scene, StandardMaterial, TransformNode } from "@babylonjs/core";
import { skinMerge } from "../core/rigidMerge";
import type { VehicleModel } from "./VehicleModels";

type Idle = "look" | "phone" | "elbow" | "tap" | "wipe" | "chat" | "none";
export type DriverKind = "car" | "auto" | "bus" | "bike";

export interface PassengerOpts {
  /** Sit here as a passenger (not at the wheel). */
  place?: { x: number; y: number; z: number; floor: number; yaw?: number };
  child?: boolean;
  woman?: boolean;
  /** A child's school bag colour. */
  bag?: string;
}

const WOMEN = ["#c0392b", "#8e44ad", "#16a085", "#d35400", "#2e86c1", "#b7950b", "#c2185b"];

const SKINS = ["#8d5a3b", "#a0683f", "#6e4328", "#b67a4e", "#7c4a2e"];
const SHIRTS = ["#f2f0e8", "#9fb7d1", "#d8c9a8", "#5b6e8c", "#c9d6c2", "#e8e1d0", "#7d2f2f"];

/**
 * A seated driver: pelvis, chest, head and two arms on joints, merged into one skinned mesh
 * (one draw). Hands stay on the steering wheel (or the auto's handlebar) through a small two-bone
 * IK, turning it through the bends; when the traffic stops he gets bored: looks about, checks his
 * phone, rests an elbow on the window, drums on the wheel, wipes the sweat off, chats over his
 * shoulder (auto). The engine's shake and the road's bumps rock him a little.
 */
export class Driver {
  private root: TransformNode;
  private chest: TransformNode;
  private head: TransformNode;
  private sh: TransformNode[] = [];
  private el: TransformNode[] = [];
  private wheel: TransformNode | null = null;
  private t = Math.random() * 10;
  private stillT = 0;
  private idle: Idle = "none";
  private idleT = 0;
  private idleLen = 0;
  private steer = 0;
  private glance = 0;
  private glanceT = 2 + Math.random() * 4;
  private readonly seat: NonNullable<VehicleModel["seat"]>;
  private readonly kind: DriverKind;

  /** A passenger rather than the driver: hands in the lap, no wheel; looks out, chats, sways with the ride. */
  readonly passenger: boolean;

  constructor(scene: Scene, vehicle: VehicleModel, kind: DriverKind, seed: number, opts: PassengerOpts = {}) {
    this.passenger = !!opts.place;
    const pl = opts.place;
    // a passenger's place: their pelvis, a pretend grip (unused) and the floor under their feet
    this.seat = pl ? { x: pl.x, y: pl.y, z: pl.z, grip: "bar", gy: pl.y, gz: pl.z + 0.3, tilt: 0, radius: 0.2, floor: pl.floor } : vehicle.seat!;
    this.kind = kind;
    const s = this.seat;
    const skin = SKINS[seed % SKINS.length];
    const woman = !!opts.woman;
    // auto-wallahs wear khaki; bus drivers a uniform shirt; children their school uniform; women a bright kurti or saree
    const shirt = opts.child ? "#f4f6f6" : woman ? WOMEN[seed % WOMEN.length] : pl ? SHIRTS[seed % SHIRTS.length] : kind === "auto" ? "#a88f5a" : kind === "bus" ? "#c9d6e3" : SHIRTS[seed % SHIRTS.length];
    const pants = opts.child ? "#1b2a4a" : woman ? shirt : pl ? "#2d2f36" : kind === "auto" ? "#8c7748" : "#2d2f36";
    const root = new TransformNode(`${pl ? "rider" : "driver"}${seed}`, scene);
    root.parent = vehicle.root;
    root.position.set(s.x, s.y, s.z);
    if (pl?.yaw) root.rotation.y = pl.yaw;
    // the auto's cab is low: a smaller, wirier man fits under its roof; children are small
    this.sc = opts.child ? 0.68 : woman ? 0.92 : kind === "auto" && !pl ? 0.84 : 1;
    root.scaling.setAll(this.sc);
    this.root = root;
    // how far the feet reach down to the floor (or hang, for a child)
    const drop = Math.max(0.22, ((s.y - (s.floor ?? s.y - 0.41)) / this.sc) - 0.05);
    const shin = Math.min(0.42, drop - 0.03);
    const legX = s.astride ? 0.17 : 0.1;
    const node = (name: string, parent: TransformNode, x: number, y: number, z: number) => {
      const n = new TransformNode(name, scene);
      n.parent = parent;
      n.position.set(x, y, z);
      return n;
    };
    const mats = new Map<string, StandardMaterial>();
    const part = (m: Mesh, parent: TransformNode, hex: string, x: number, y: number, z: number, rx = 0) => {
      let mt = mats.get(hex);
      if (!mt) {
        mt = new StandardMaterial("drv" + hex, scene);
        mt.diffuseColor = Color3.FromHexString(hex);
        mats.set(hex, mt);
      }
      m.material = mt;
      m.parent = parent;
      m.position.set(x, y, z);
      m.rotation.x = rx;
      return m;
    };
    const box = (w: number, h: number, d: number) => MeshBuilder.CreateBox("dp", { width: w, height: h, depth: d }, scene);
    const cap = (h: number, r: number) => MeshBuilder.CreateCapsule("dp", { height: h, radius: r, tessellation: 6, capSubdivisions: 1 }, scene);
    const sph = (d: number) => MeshBuilder.CreateSphere("dp", { diameter: d, segments: 5 }, scene);

    // legs (fixed): thighs forward on the seat, shins down to the floor or pedals (or hanging: a child's)
    part(box(0.34, 0.16, 0.3), root, pants, 0, 0.04, 0);
    for (const x of [-legX, legX]) {
      part(box(0.14, 0.14, 0.42), root, pants, x, 0.03, 0.24);
      part(box(0.12, shin, 0.12), root, woman ? skin : pants, x, 0.04 - shin / 2, 0.44);
      part(box(0.11, 0.07, 0.22), root, woman ? "#6b3a1f" : "#1d1b19", x, 0.04 - shin + 0.005, 0.5);
    }
    if (woman) {
      // the saree's (or the dupatta's) fall over the knees, her hair in a bun
      part(box(0.38, 0.06, 0.5), root, shirt, 0, 0.1, 0.22);
    }
    if (opts.child) part(box(0.26, 0.3, 0.12), root, opts.bag ?? "#1f618d", 0, 0.32, -0.2); // school bag on the back
    this.chest = node("chest", root, 0, 0.1, -0.02);
    part(cap(0.56, 0.17), this.chest, shirt, 0, 0.27, 0).scaling.set(1.1, 1, 0.68);
    this.head = node("head", this.chest, 0, 0.56, 0.01);
    part(MeshBuilder.CreateCylinder("dp", { diameter: 0.1, height: 0.1, tessellation: 6 }, scene), this.head, skin, 0, 0.02, 0);
    part(sph(0.21), this.head, skin, 0, 0.13, 0.01).scaling.set(0.9, 1.1, 1);
    part(sph(0.22), this.head, "#16110d", 0, 0.17, -0.02).scaling.set(0.95, 0.85, 1); // hair
    if (!woman && !opts.child) part(box(0.07, 0.015, 0.02), this.head, "#16110d", 0, 0.1, 0.105); // moustache
    if (woman) part(sph(0.1), this.head, "#16110d", 0, 0.16, -0.12); // bun
    for (const side of [-1, 1]) {
      const sh = node(side < 0 ? "shL" : "shR", this.chest, side * 0.2, 0.47, 0);
      part(cap(0.3, 0.052), sh, shirt, 0, -0.13, 0);
      const el = node(side < 0 ? "elL" : "elR", sh, 0, -0.27, 0);
      part(cap(0.27, 0.042), el, kind === "auto" || seed % 3 === 0 ? skin : shirt, 0, -0.12, 0); // half sleeves now and then
      part(sph(0.085), el, skin, 0, -0.27, 0.01);
      this.sh.push(sh);
      this.el.push(el);
    }
    if (s.grip === "wheel" && !pl) {
      // the steering wheel rides on its own joint so it can turn
      const col = new TransformNode("wheelPivot", scene);
      col.parent = root;
      col.position.set(0, (s.gy - s.y) / this.sc, (s.gz - s.z) / this.sc);
      col.rotation.x = -(Math.PI / 2 - s.tilt);
      const w = new TransformNode("wheel", scene);
      w.parent = col;
      part(MeshBuilder.CreateTorus("dp", { diameter: s.radius * 2, thickness: 0.03, tessellation: 14 }, scene), w, "#1b1b1b", 0, 0, 0);
      part(box(s.radius * 1.8, 0.02, 0.03), w, "#262626", 0, 0, 0);
      this.wheel = w;
    }
    skinMerge(scene, root, 0.3);
  }

  /** Where each hand holds on, in the pelvis frame: [left, right] as (x, y, z). */
  private grips(): [number, number, number][] {
    const k = 1 / this.sc;
    return this.gripsRaw().map((g) => [g[0] * k, g[1] * k, g[2] * k]) as [number, number, number][];
  }

  private gripsRaw(): [number, number, number][] {
    const s = this.seat;
    if (s.grip === "bar") {
      // the bar swings about the steering column: ends go forward / back
      const a = this.steer * 0.5;
      return [-1, 1].map((side) => [side * s.radius * Math.cos(a), s.gy - s.y, s.gz - s.z - side * s.radius * Math.sin(a)]) as [number, number, number][];
    }
    // the wheel: hands at ten-to-two, carried round as it turns
    return [-1, 1].map((side) => {
      const th = (side < 0 ? Math.PI - 0.45 : 0.45) + this.steer;
      const lx = Math.cos(th) * s.radius;
      const ly = Math.sin(th) * s.radius;
      // wheel plane tilted back by `tilt` from vertical
      return [lx, s.gy - s.y + ly * Math.sin(s.tilt), s.gz - s.z - ly * Math.cos(s.tilt) - 0.02];
    }) as [number, number, number][];
  }

  /** Two-bone reach in the arm's own vertical plane, plus a sideways swing toward the target. */
  private reach(i: number, tx: number, ty: number, tz: number) {
    const sh = this.sh[i];
    const side = i === 0 ? -1 : 1;
    // shoulder position in the pelvis frame (chest sits on the pelvis, upright)
    const sx = side * 0.2;
    const sy = 0.1 + 0.47 + this.chest.position.y - 0.1;
    const sz = -0.02 + this.chestLean * 0.45;
    const dy = ty - sy;
    const dz = tz - sz;
    const dx = tx - sx;
    const a = 0.27;
    const b = 0.28;
    const dSag = Math.hypot(dy, dz);
    const d = Math.min(a + b - 0.005, Math.max(0.12, Math.hypot(dSag, dx)));
    const phi = Math.atan2(dz, -dy); // forward from straight down
    const alpha = Math.acos(Math.min(1, (a * a + d * d - b * b) / (2 * a * d)));
    const gamma = Math.PI - Math.acos(Math.min(1, Math.max(-1, (a * a + b * b - d * d) / (2 * a * b))));
    sh.rotation.x = -(phi - alpha * 0.85) - this.chestLean;
    sh.rotation.z = Math.atan2(dx, dSag) * 0.9; // + = arm swings toward +x
    this.el[i].rotation.x = -gamma;
  }

  private chestLean = 0;
  private sc = 1;

  update(dt: number, speed: number, yawRate: number) {
    this.t += dt;
    const t = this.t;
    const moving = speed > 0.3;
    // passengers look about now and then even while moving (out of the window, at the shops going by)
    if (this.passenger && moving && this.idle === "none" && Math.random() < dt * 0.08) {
      this.idle = Math.random() < 0.6 ? "look" : "chat";
      this.idleT = 0;
      this.idleLen = 2.5 + Math.random() * 3;
    }
    // steering follows how hard the vehicle is turning (wheel turns ~4x the road wheels)
    const want = Math.max(-1.6, Math.min(1.6, -yawRate * (this.seat.grip === "bar" ? 0.9 : 2.2)));
    this.steer += (want - this.steer) * Math.min(1, dt * 4);
    if (this.wheel) this.wheel.rotation.z = this.steer;

    // bored at a standstill: pick something to do
    this.stillT = moving ? 0 : this.stillT + dt;
    if (moving && !this.passenger) this.idle = "none";
    else if (this.stillT > 1.2 && this.idle === "none") {
      const pool: Idle[] = this.passenger ? ["look", "chat", "look", "phone"] : this.kind === "bike" ? ["look", "wipe"] : this.kind === "auto" ? ["look", "chat", "wipe", "phone", "tap"] : this.kind === "bus" ? ["look", "tap", "wipe", "elbow"] : ["look", "phone", "elbow", "tap", "wipe"];
      this.idle = pool[Math.floor(Math.random() * pool.length)];
      this.idleT = 0;
      this.idleLen = 3 + Math.random() * 4;
    }
    if (this.idle !== "none") {
      this.idleT += dt;
      if (this.idleT > this.idleLen) {
        this.idle = "none";
        this.stillT = 0.6; // something else soon, not at once
      }
    }
    const k = this.idle === "none" ? 0 : Math.min(1, this.idleT / 0.5, (this.idleLen - this.idleT) / 0.5);

    // body: leans with the brakes / accelerator, sways into bends, shakes with the engine
    const shake = this.kind === "auto" ? Math.sin(t * 31) * 0.006 + Math.sin(t * 13.7) * 0.004 : Math.sin(t * 23) * 0.002;
    const lean = (this.kind === "auto" ? 0.06 : 0.02) + (moving ? 0.03 : 0) + (this.idle === "phone" ? 0.18 * k : 0);
    this.chestLean += (lean - this.chestLean) * Math.min(1, dt * 3);
    this.chest.rotation.x = this.chestLean;
    this.chest.rotation.z = -this.steer * 0.04 + shake * 2;
    this.chest.position.y = 0.1 + shake;

    // head: eyes on the road, now and then a glance at a mirror
    this.glanceT -= dt;
    if (this.glanceT < 0) {
      this.glance = moving ? (Math.random() < 0.5 ? -0.5 : 0.6) : 0;
      this.glanceT = 2.5 + Math.random() * 5;
    }
    if (this.glanceT < 1.7) this.glance = 0;
    let hy = this.glance + this.steer * 0.15;
    let hx = 0.02;

    // a passenger's hands rest in the lap, on the thighs
    const g: [number, number, number][] = this.passenger ? [[-0.13, 0.12, 0.3], [0.13, 0.12, 0.3]] : this.grips();
    const hands = [g[0].slice() as [number, number, number], g[1].slice() as [number, number, number]];
    switch (this.idle) {
      case "look": {
        hy = Math.sin((this.idleT / this.idleLen) * Math.PI * 2) * 0.9 * k;
        break;
      }
      case "phone": {
        // right hand drops to the lap with the phone, head down
        hands[1] = lerp3(hands[1], [0.05, 0.12, 0.28], k);
        hx = 0.45 * k;
        hy = 0.1 * k;
        break;
      }
      case "tap": {
        // drums the fingers on the wheel to a song in his head
        hands[1][1] += Math.max(0, Math.sin(t * 9)) * 0.03 * k;
        hy = Math.sin(t * 0.7) * 0.2;
        hx = Math.sin(t * 4.5) * 0.04 * k;
        break;
      }
      case "wipe": {
        // wipes the sweat off his forehead with the back of the hand
        const w = Math.sin(this.idleT * 3.2) * 0.07;
        hands[1] = lerp3(hands[1], [0.05 + w, 0.86, 0.12], k);
        hx = -0.15 * k;
        break;
      }
      case "chat": {
        // turns round to talk to the passengers behind
        hy = -1.05 * k;
        hx = Math.sin(t * 2.6) * 0.06 * k;
        hands[1] = lerp3(hands[1], [0.2, 0.32, 0.25], k);
        break;
      }
      case "elbow": {
        // right arm out on the window sill
        hands[1] = lerp3(hands[1], [0.55, 0.42, 0.3], k);
        hy = 0.35 * k;
        break;
      }
    }
    if (this.music && this.idle !== "chat" && this.idle !== "phone") {
      // nodding along to the song (about 104 bpm), fingers tapping on the bar or wheel
      const beat = t * Math.PI * 2 * 1.73;
      hx += Math.max(0, Math.sin(beat)) * 0.09;
      hy += Math.sin(beat / 4) * 0.08;
      hands[0][1] += Math.max(0, Math.sin(beat)) * 0.02;
    }
    this.head.rotation.y += (hy - this.head.rotation.y) * Math.min(1, dt * 4);
    this.head.rotation.x += (hx - this.head.rotation.x) * Math.min(1, dt * 4);
    for (let i = 0; i < 2; i++) this.reach(i, hands[i][0], hands[i][1], hands[i][2]);
  }

  /** His radio is on: he nods along and drums the beat. */
  setMusic(on: boolean) {
    this.music = on;
  }
  private music = false;

  setEnabled(on: boolean) {
    this.root.setEnabled(on);
  }
}

function lerp3(a: [number, number, number], b: [number, number, number], k: number): [number, number, number] {
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}
