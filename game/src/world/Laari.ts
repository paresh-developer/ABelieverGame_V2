import { Color3, Mesh, MeshBuilder, Scene, StandardMaterial, TransformNode, Vector3, VertexBuffer } from "@babylonjs/core";
import { rng } from "../core/helpers";
import { rigidMerge } from "../core/rigidMerge";
import { Npc } from "../npc/Npc";
import { PersonModel, SKIN } from "../npc/PersonModel";

/** Calls the sabzi-wala sings out as he goes (Gujarati and Hindi). */
const CALLS = [
  "Shaak le lo, shaak! Bataka, dungri, tameta!",
  "Sabzi le lo! Aloo, pyaaz, tamatar, bhindi!",
  "Taaza bhinda, ringan, fulavar! Lai lo, ben!",
  "Dhaniya, mirchi, limbu! Sasta, sasta!",
];

/**
 * The vegetable laari: a four-wheeled wooden thela heaped with vegetables and a hanging taraju,
 * pushed slowly down the homes' lane by the sabzi-wala. He stops at each door for a while,
 * calls out what he has, and moves on to the next; at the end of the lane he turns round.
 * The cart is one draw (wheels are bones); people and Arjun go round it.
 */
export class Laari {
  readonly root: TransformNode;
  readonly vendor: PersonModel;
  private wheels: TransformNode[];
  private stops: number[];
  private z: number;
  private dir = 1;
  private target = 0;
  private waitT = 0;
  private callT = 2;
  private obstacle: { p: Vector3; r: number };
  /** Says a line out loud (wired to the game's voice). */
  call: (text: string, at: Vector3) => void = () => {};
  private readonly x: number;
  private readonly z0: number;
  private readonly z1: number;

  constructor(scene: Scene, low: boolean, opts: { x: number; z0: number; z1: number; doors: number[] }) {
    this.x = opts.x;
    this.z0 = opts.z0;
    this.z1 = opts.z1;
    this.stops = opts.doors;
    this.z = opts.z0;
    const root = new TransformNode("laari", scene);
    this.root = root;
    const R = rng(5150);
    const mats = new Map<string, StandardMaterial>();
    const mat = (hex: string) => {
      let m = mats.get(hex);
      if (!m) {
        m = new StandardMaterial("laari" + hex, scene);
        m.diffuseColor = Color3.FromHexString(hex);
        mats.set(hex, m);
      }
      return m;
    };
    const put = (m: Mesh, hex: string, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => {
      m.parent = root;
      m.position.set(x, y, z);
      m.rotation.set(rx, ry, rz);
      m.material = mat(hex);
      return m;
    };
    const box = (w: number, h: number, d: number) => MeshBuilder.CreateBox("lp", { width: w, height: h, depth: d }, scene);
    const cyl = (d: number, h: number, t = 6) => MeshBuilder.CreateCylinder("lp", { diameter: d, height: h, tessellation: t }, scene);
    const sph = (d: number) => MeshBuilder.CreateSphere("lp", { diameter: d, segments: low ? 3 : 4 }, scene);
    // the cart runs along local +z; the handles are at the back (-z), where he pushes
    const L = 1.9;
    const W = 1.0;
    const deck = 0.82;
    const wood = "#7b5232";
    const woodDark = "#5a3a22";
    put(box(W, 0.06, L), wood, 0, deck, 0); // the flatbed
    for (const sx of [-1, 1]) put(box(0.05, 0.12, L), woodDark, sx * (W / 2 - 0.02), deck + 0.07, 0); // side rails
    for (const sz of [-1, 1]) put(box(W, 0.12, 0.05), woodDark, 0, deck + 0.07, sz * (L / 2 - 0.02));
    for (const sx of [-1, 1]) put(box(0.07, 0.07, L - 0.2), "#3b3b3b", sx * 0.32, deck - 0.1, 0); // iron chassis
    for (const sx of [-1, 1]) {
      // push handles, rising toward him
      put(box(0.05, 0.05, 0.55), woodDark, sx * 0.36, deck + 0.08, -L / 2 - 0.25, -0.25);
    }
    // a shade: four bamboo poles and a faded tarp
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) put(cyl(0.035, 1.0), "#b99a62", sx * (W / 2 - 0.05), deck + 0.5, sz * (L / 2 - 0.08));
    put(box(W + 0.25, 0.02, L + 0.25), "#2f6d8f", 0, deck + 1.02, 0, 0.05);
    // the taraju: a pole, a beam and two brass pans on strings, plus weights
    put(cyl(0.03, 0.55), "#3b3b3b", 0.32, deck + 0.38, -L / 2 + 0.2);
    put(box(0.42, 0.02, 0.02), "#3b3b3b", 0.32, deck + 0.64, -L / 2 + 0.2);
    for (const sx of [-1, 1]) {
      put(cyl(0.005, 0.25, 3), "#222222", 0.32 + sx * 0.19, deck + 0.52, -L / 2 + 0.2);
      put(cyl(0.16, 0.02, 10), "#b88a2e", 0.32 + sx * 0.19, deck + 0.39, -L / 2 + 0.2);
    }
    put(cyl(0.05, 0.04, 6), "#555555", 0.15, deck + 0.05, -L / 2 + 0.22);
    // vegetables in heaps, a section each
    const heap = (hex: string, n: number, d: number, cx: number, cz: number, w: number, depth: number, shape: "ball" | "long" | "egg" = "ball") => {
      const count = low ? Math.ceil(n * 0.5) : n;
      for (let i = 0; i < count; i++) {
        const u = (R() - 0.5) * w;
        const v = (R() - 0.5) * depth;
        const hgt = (1 - (Math.abs(u) / w + Math.abs(v) / depth)) * d * 2.2;
        const tone = Color3.FromHexString(hex).scale(0.85 + R() * 0.3).toHexString();
        if (shape === "ball") put(sph(d * (0.85 + R() * 0.3)), tone, cx + u, deck + 0.04 + d / 2 + Math.max(0, hgt), cz + v);
        else if (shape === "egg") put(sph(d), tone, cx + u, deck + 0.04 + d / 2 + Math.max(0, hgt), cz + v, R(), R() * 3, R()).scaling.set(0.75, 1.5, 0.75);
        else put(cyl(d, d * 7, 4), tone, cx + u, deck + 0.04 + d / 2 + Math.max(0, hgt) * 0.5, cz + v, Math.PI / 2, R() * 3, 0);
      }
    };
    heap("#c8281e", 26, 0.07, -0.25, 0.6, 0.42, 0.5); // tomatoes
    heap("#9b5a6e", 22, 0.075, 0.25, 0.6, 0.42, 0.5); // onions
    heap("#a07a46", 22, 0.08, -0.25, 0.05, 0.42, 0.5); // potatoes
    heap("#4a2a5e", 12, 0.08, 0.25, 0.05, 0.42, 0.5, "egg"); // brinjals
    heap("#3f7f2a", 30, 0.018, -0.25, -0.45, 0.42, 0.35, "long"); // green chillies / bhindi
    heap("#e6d44a", 14, 0.05, 0.1, -0.5, 0.2, 0.25); // lemons
    for (let i = 0; i < (low ? 2 : 4); i++) {
      // cauliflowers: white curd in a green leaf cup
      const x = 0.3 + (i % 2) * 0.14;
      const z = -0.6 + Math.floor(i / 2) * 0.16;
      put(sph(0.15), "#3d7a2e", x, deck + 0.1, z).scaling.set(1, 0.55, 1);
      put(sph(0.12), "#efe8d4", x, deck + 0.15, z).scaling.set(1, 0.75, 1);
    }
    for (let i = 0; i < 5; i++) put(cyl(0.05, 0.16, 5), "#4f9a35", -0.4 + i * 0.06, deck + 0.14, -0.78, 0.3, 0, 0.2); // coriander bunches
    // wheels: spoked cart wheels with rubber tyres
    const wheels: Mesh[] = [];
    // Each wheel is built at the origin and then moved into place, so it is centred on its own axle:
    // rigidMerge turns a mover about its position (a wheel merged in place has its origin at the
    // cart's centre on the ground, and swung down through the road and back up as it rolled).
    const paint = (m: Mesh, hex: string) => {
      const c = Color3.FromHexString(hex);
      const n = m.getTotalVertices();
      const cols = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) cols.set([c.r, c.g, c.b, 1], i * 4);
      m.setVerticesData(VertexBuffer.ColorKind, cols);
      return m;
    };
    const RW = 0.22;
    // iron axles, each hung from the chassis rails on two struts
    for (const sz of [-1, 1]) {
      put(cyl(0.035, W + 0.02, 6), "#3b3b3b", 0, RW, sz * (L / 2 - 0.3), 0, 0, Math.PI / 2);
      for (const sx of [-1, 1]) put(box(0.05, deck - 0.1 - RW, 0.05), "#3b3b3b", sx * 0.32, (deck - 0.1 + RW) / 2, sz * (L / 2 - 0.3));
    }
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        const parts = [paint(cyl(RW * 2, 0.07, 12), "#1e1e1e"), paint(cyl(0.3, 0.075, 8), "#8a8f93")];
        for (const p of parts) p.rotation.z = Math.PI / 2;
        // spokes, so the wheel is seen to turn
        for (let k = 0; k < 3; k++) {
          const sp = paint(box(0.085, 0.27, 0.03), "#3a3a3a");
          sp.rotation.x = (k / 3) * Math.PI;
          parts.push(sp);
        }
        const w = Mesh.MergeMeshes(parts, true, true)!;
        w.metadata = { keepColours: true };
        w.parent = root;
        w.position.set(sx * (W / 2 + 0.02), RW, sz * (L / 2 - 0.3));
        wheels.push(w);
      }
    const merged = rigidMerge(scene, root, wheels);
    this.wheels = merged.pivots;

    // the sabzi-wala: vest, lungi-style folded pants, gamcha round the neck, a cap
    this.vendor = new PersonModel(scene, {
      name: "Sabzi-wala",
      glb: "shop_halfshirt",
      skin: SKIN.brown,
      top: "#d9d3c4",
      lower: "#6b5a3e",
      lowerStyle: "pants",
      hair: "short",
      hairColour: "#141414",
      beard: "#1e1e1e",
      beardStyle: "moustache",
      accent: "#c0392b",
      extras: ["gamcha"],
    });
    this.obstacle = { p: new Vector3(), r: 1.05 };
    Npc.obstacles.push(this.obstacle);
    this.pickNext();
    this.place();
  }

  private pickNext() {
    // the next door in the direction he is going; at the end of the lane, turn round
    const ahead = this.stops.filter((s) => (this.dir > 0 ? s > this.z + 0.5 : s < this.z - 0.5));
    if (ahead.length) this.target = this.dir > 0 ? Math.min(...ahead) : Math.max(...ahead);
    else {
      this.target = this.dir > 0 ? this.z1 : this.z0;
      if (Math.abs(this.target - this.z) < 0.5) {
        this.dir = -this.dir;
        this.pickNext();
      }
    }
  }

  private place() {
    const yaw = this.dir > 0 ? 0 : Math.PI;
    this.root.position.set(this.x, 0, this.z);
    this.root.rotation.y = yaw;
    this.obstacle.p.set(this.x, 0, this.z);
    // he walks behind the handles
    const back = -this.dir * 1.55;
    this.vendor.root.position.set(this.x, 0, this.z + back);
    this.vendor.root.rotation.y = yaw;
  }

  update(dt: number, focus: Vector3) {
    const far = Math.abs(focus.x - this.x) + Math.abs(focus.z - this.z) > 90;
    if (this.waitT > 0) {
      // stopped at a door: he steps to the side of the cart, calls out, waits for a customer
      this.waitT -= dt;
      this.callT -= dt;
      if (this.callT <= 0) {
        this.callT = 7 + Math.random() * 6;
        this.vendor.setPose("call");
        this.vendor.talking = true;
        const at = this.vendor.root.position;
        if (Vector3.Distance(at, focus) < 22) this.call(CALLS[Math.floor(Math.random() * CALLS.length)], at.clone());
        setTimeout(() => {
          this.vendor.talking = false;
          if (this.vendor.pose === "call") this.vendor.setPose("none");
        }, 2600);
      }
      if (this.waitT <= 0) {
        this.vendor.setPose("push");
        this.pickNext();
      }
      if (!far) this.vendor.update(dt, 0);
      return;
    }
    const step = Math.min(Math.abs(this.target - this.z), 0.85 * dt);
    this.z += Math.sign(this.target - this.z) * step;
    for (const w of this.wheels) w.rotation.x += step / 0.22; // (the cart turns round, so always forward)
    if (Math.abs(this.target - this.z) < 0.02) {
      if (this.stops.includes(this.target)) {
        this.waitT = 9 + Math.random() * 7;
        this.callT = 0.8;
        this.vendor.setPose("none");
      } else {
        // end of the lane: turn the cart round
        this.dir = -this.dir;
        this.pickNext();
      }
    }
    this.place();
    if (this.vendor.pose !== "push" && this.waitT <= 0) this.vendor.setPose("push");
    if (!far) this.vendor.update(dt, 0.85);
  }
}
