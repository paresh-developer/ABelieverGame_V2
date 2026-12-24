import { Color3, DynamicTexture, Mesh, MeshBuilder, Scene, StandardMaterial, TransformNode, Vector3, VertexBuffer, type AbstractMesh } from "@babylonjs/core";
import { angleDiff, mat, rng } from "../core/helpers";
import { rigidMerge } from "../core/rigidMerge";
import { tr } from "../i18n/lang";
import { Cow } from "../npc/Cow";
import { schoolKid } from "../npc/Folk";
import { Npc, speechBubble } from "../npc/Npc";
import { type Joints, PersonModel, SKIN, skinTone } from "../npc/PersonModel";
import { type Body, type Customer, DOORS, type Gesture, type Kind, LANE, SabziLane, type VGesture } from "./sabziLane";

/** Calls the sabzi-wala sings out as he goes (Gujarati and Hindi). */
const CALLS = [
  "Shaak le lo, shaak! Bataka, dungri, tameta!",
  "Sabzi le lo! Aloo, pyaaz, tamatar, bhindi!",
  "Taaza bhinda, ringan, fulavar! Lai lo, ben!",
  "Dhaniya, mirchi, limbu! Sasta, sasta!",
];

/** The lane's cow grazes the east garden's lawn (between its trees and the kaner hedge). */
const COW_ROAM = [new Vector3(24.25, 0, -9), new Vector3(24.2, 0, 2), new Vector3(24.25, 0, 16), new Vector3(24.3, 0, 29)];
/** Within this of Arjun the lane's people are built (once) and come out; beyond 70 m they go in. */
const BUILD_NEAR = 50;

// ---------------------------------------------------------------- gestures (PersonModel.tune over the pose)

/** The left hand round a basket's or bag's handle, the arm hanging a little out from the hip to clear it. */
const CARRY_L: Partial<Joints> = { sLx: 0.04, sLy: 0, sLz: -0.2, eL: -0.14, eLz: 0, cL: 0.9, tL: 0.72, iL: 0, fsL: -0.7, wtL: 0.1, wfL: 0, wdL: 0 };

const ease = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

/** A customer's hands and head for a gesture, `t` seconds into it. */
function customerTune(g: Gesture, t: number, kid: boolean): Partial<Joints> {
  const lean = kid ? 0 : 1;
  switch (g) {
    case "pick": {
      // down into the heap, fingers closing round a tomato, then up a little
      const k = ease(t / 0.6);
      const close = ease((t - 0.45) / 0.3);
      return {
        sRx: -0.35 - 0.6 * k, sRy: -0.12, sRz: 0.1, eR: -0.25 - 0.15 * k, eRz: 0,
        cR: 0.2 + 0.4 * close, tR: 0.3 + 0.3 * close, fsR: -0.6, wtR: -0.5 * k, wfR: 0.35 * k, wdR: 0, iR: 0,
        sp: 0.22 * k * lean, hd: 0.35 * k,
      };
    }
    case "putback": {
      const k = ease(t / 0.5);
      return {
        sRx: -0.95, sRy: -0.12, sRz: 0.1, eR: -0.4, eRz: 0,
        cR: 0.6 - 0.45 * k, tR: 0.6 - 0.3 * k, fsR: -0.6, wtR: -0.5, wfR: 0.35, wdR: 0, iR: 0,
        sp: 0.22 * lean, hd: 0.35,
      };
    }
    case "squeeze": {
      // up in front of the face, turned to the light, pressed gently: is it ripe?
      const k = ease(t / 0.5);
      const press = Math.max(0, Math.sin((t - 0.5) * 7)) * 0.18;
      return {
        sRx: -0.95 + 0.25 * k, sRy: -0.25, sRz: 0.08, eR: -0.4 - 1.15 * k, eRz: 0,
        cR: 0.58 + press, tR: 0.6 + press, fsR: -0.6, wtR: 0.8 * k, wfR: 0.1, wdR: 0, iR: 0,
        sp: 0.08 * lean, hd: 0.12,
      };
    }
    case "scan":
      // the phone held up to the QR card, then a look at its screen
      return {
        // (the arm out and in toward the card at chest height, then the elbow bent to bring the screen up to her eyes)
        sRx: -1.25 + 0.15 * ease((t - 1.5) / 0.5), sRy: -0.45, sRz: 0.05, eR: -0.2 - 0.95 * ease((t - 1.5) / 0.5), eRz: 0,
        cR: 0.72, tR: 0.55, fsR: -0.7, wtR: 0.35, wfR: -0.1, wdR: 0, iR: 0, hd: 0.12,
      };
    case "holdOpen":
      // the bag (or basket) held open in front with both hands for the vegetables
      return {
        sLx: -0.5, sLy: 0.26, sLz: -0.05, eL: -1.05, eLz: 0, cL: 0.85, tL: 0.6, fsL: -0.7, wtL: 0.2, wfL: 0, wdL: 0, iL: 0,
        sRx: -0.5, sRy: -0.26, sRz: 0.05, eR: -1.05, eRz: 0, cR: 0.85, tR: 0.6, fsR: -0.7, wtR: 0.2, wfR: 0, wdR: 0, iR: 0,
        hd: 0.3, sp: 0.06 * lean,
      };
    default:
      return {};
  }
}

/** The sabzi-wala's hands for what he is doing. */
function vendorTune(g: VGesture, t: number): Partial<Joints> | null {
  switch (g) {
    case "weigh": {
      // the taraazu lifted by its string to eye level, the pans swinging and settling
      const k = ease(t / 0.6);
      return { sRx: -0.5 - 0.95 * k, sRy: -0.15, sRz: 0.12, eR: -0.35 - 0.25 * k, eRz: 0, cR: 0.92, tR: 0.72, fsR: -0.7, wtR: -0.2, wfR: 0, wdR: 0, iR: 0, hd: -0.08 * k };
    }
    case "pour":
      // lowered toward the customer's bag and tipped
      return { sRx: -1.1, sRy: -0.3, sRz: 0.12, eR: -0.45, eRz: 0, cR: 0.92, tR: 0.72, fsR: -0.7, wtR: 0.55, wfR: 0.1, wdR: 0, iR: 0, hd: 0.25 };
    case "shoo":
      // the open hand flapping her away, gently, at her nose's height
      return {
        sRx: -0.85 + 0.12 * Math.sin(t * 8), sRy: -0.1, sRz: 0.15, eR: -0.35, eRz: 0,
        cR: -0.05, tR: 0.1, fsR: 0.15, wtR: 1.05, wfR: -0.35 + 0.45 * Math.sin(t * 8), wdR: 0, iR: 0, hd: 0.1,
      };
    default:
      return null;
  }
}

const CUSTOMER_POSE: Partial<Record<Gesture, "talk" | "call" | "give" | "wave">> = { talk: "talk", hail: "call", payNote: "give", payCoin: "give", namaste: "wave" };
const VENDOR_POSE: Partial<Record<VGesture, "push" | "call" | "talk" | "give">> = { push: "push", call: "call", talk: "talk", greens: "give", takeMoney: "give", toss: "give" };

/** A customer of the lane: an Npc, as the lane drives it. */
class NpcBody implements Body {
  g: Gesture = "none";
  gT = 0;
  private wantYaw: number | null = null;
  /** where the lane sent them: Npc stops within 0.25 m of a target, so it is sent a little past the point along
   *  the way and the last few centimetres are stepped here (the lane plans its clearances on the points) */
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
    const goal = new Vector3(x, 0, z);
    const d = Math.hypot(x - p.x, z - p.z);
    this.goal = goal;
    if (d < 0.03) return;
    this.npc.walkTo(goal.add(new Vector3((x - p.x) / d, 0, (z - p.z) / d).scaleInPlace(0.24)));
  }
  arrived() {
    return this.npc.target === null && !this.npc.leaping && this.goal === null;
  }
  /** The last steps onto the point, once the Npc has stopped (each frame, before its update). */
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
    this.npc.place(new Vector3(x, 0, z), yaw);
  }
  vanish() {
    this.npc.target = null;
    this.goal = null;
    this.npc.model.root.setEnabled(false);
    this.npc.model.tune = null;
    this.npc.place(this.park); // (inside the house: the capsule out of everyone's way)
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
    this.npc.say(text, secs);
  }
  gesture(g: Gesture) {
    if (g === this.g) return;
    this.g = g;
    this.gT = 0;
  }
}

/** What a customer carries and holds: a basket or bag (fuller once bought), and what is in the hand. */
interface Props {
  bag: TransformNode;
  full: TransformNode;
  tomato: Mesh;
  note: Mesh;
  coin: Mesh;
  phone: Mesh;
}

/**
 * The vegetable laari: a four-wheeled wooden thela heaped with vegetables and a hanging taraju, pushed slowly down
 * the homes' lane by the sabzi-wala, and the street round it (sabziLane.ts is its brain: who comes, what is said,
 * where everyone stands). He calls out his wares, stops at the doors and wherever someone calls "Sabziwale!"; Ben,
 * Kaka and a child sent by Mummy come out of their houses to buy, Arjun can too ([E], Game). The cart is one draw
 * (wheels are bones); people and Arjun go round it.
 *
 * Cheap for phones: the three customers and the lane's cow are built only once Arjun first comes near, share the
 * bodies the town already loads (a saree lady, the old man in the dhoti, a schoolchild), and are hidden and not
 * posed while indoors; the props are a handful of tiny meshes. Far off, nobody comes out and only the cart creeps on.
 */
export class Laari {
  readonly root: TransformNode;
  readonly vendor: PersonModel;
  readonly lane: SabziLane;
  private wheels: TransformNode[];
  /** the cart's bed (two circles), handles and the vendor, for people and Arjun to go round */
  private bedObs: { p: Vector3; r: number }[];
  private handleOb: { p: Vector3; r: number };
  private vendorOb: { p: Vector3; r: number };
  /** Says a line out loud (wired to the game's voice); `loud`: one of his calls down the lane. */
  call: (text: string, at: Vector3, loud?: boolean) => void = () => {};
  private people: { c: Customer; body: NpcBody; props: Props }[] = [];
  private cow: Cow | null = null;
  private built = false;
  private vBubble: Mesh | null = null;
  private vBubbleT = 0;
  private vTalkT = 0;
  private vG: VGesture = "push";
  private vGT = 0;
  private vYaw = 0;
  private scale!: { root: TransformNode; beam: TransformNode; pans: TransformNode[]; load: Mesh };
  private greens!: Mesh;
  private door!: Mesh;
  private doorsOpen = new Map<number, number>();
  private focus = new Vector3();
  /** where the hand taraazu hangs on the cart's pole (cart-local) */
  private hook!: Vector3;
  private t = 0;

  constructor(
    private scene: Scene,
    low: boolean,
    opts: { x: number; z0: number; z1: number; doors: number[] },
  ) {
    LANE.X = opts.x;
    LANE.z0 = opts.z0;
    LANE.z1 = opts.z1;
    DOORS.splice(0, DOORS.length, ...opts.doors);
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
    // the taraju's pole with a hook arm (the hand taraazu hangs on it between weighings: see vendorHands), plus weights
    put(cyl(0.03, 0.84), "#3b3b3b", 0.32, deck + 0.42, -L / 2 + 0.2);
    put(box(0.12, 0.02, 0.02), "#3b3b3b", 0.27, deck + 0.83, -L / 2 + 0.2);
    put(cyl(0.05, 0.04, 6), "#555555", 0.15, deck + 0.05, -L / 2 + 0.22);
    this.hook = new Vector3(0.22, deck + 0.82, -L / 2 + 0.2);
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
    this.qrCards(root);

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
    this.vendor.setPose("push");
    this.bedObs = [{ p: new Vector3(), r: 0.5 }, { p: new Vector3(), r: 0.5 }];
    this.handleOb = { p: new Vector3(), r: 0.3 };
    this.vendorOb = { p: new Vector3(), r: 0.3 };
    Npc.obstacles.push(...this.bedObs, this.handleOb, this.vendorOb);
    this.vendorProps();

    this.lane = new SabziLane({ calls: CALLS });
    this.lane.vendor = {
      say: (text, secs, loud) => this.vendorSay(text, secs, loud),
      gesture: (g) => this.setVG(g),
    };
    this.lane.stage = { door: (z, open) => this.doorOpen(z, open) };
    this.vYaw = this.lane.vendorYaw;
    this.place();
  }

  // ------------------------------------------------------------------ building

  /** A QR card for UPI at each back corner of the cart, where the counter is. */
  private qrCards(root: TransformNode) {
    const tex = new DynamicTexture("laariQR", { width: 64, height: 80 }, this.scene, false);
    const c = tex.getContext() as unknown as CanvasRenderingContext2D;
    c.fillStyle = "#f4f1ea";
    c.fillRect(0, 0, 64, 80);
    c.fillStyle = "#1d4f91"; // a printed band across the top
    c.fillRect(0, 0, 64, 12);
    const R = rng(918);
    c.fillStyle = "#111111";
    const cell = 2;
    for (let y = 0; y < 25; y++)
      for (let x = 0; x < 25; x++) {
        const finder = (fx: number, fy: number) => x >= fx && x < fx + 7 && y >= fy && y < fy + 7;
        const inF = finder(0, 0) || finder(18, 0) || finder(0, 18);
        const on = inF ? (() => {
          const fx = x < 9 ? 0 : 18;
          const fy = y < 9 ? 0 : 18;
          const dx = x - fx, dy = y - fy;
          return dx === 0 || dy === 0 || dx === 6 || dy === 6 || (dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4);
        })() : R() > 0.52;
        if (on) c.fillRect(7 + x * cell, 17 + y * cell, cell, cell);
      }
    tex.update();
    const m = new StandardMaterial("laariQRMat", this.scene);
    m.diffuseTexture = tex;
    m.specularColor = Color3.Black();
    m.backFaceCulling = false;
    for (const sx of [-1, 1]) {
      const card = MeshBuilder.CreatePlane("laariQRCard", { width: 0.13, height: 0.16 }, this.scene);
      card.material = m;
      card.parent = root;
      card.position.set(sx * 0.42, 0.82 + 0.3, -0.8);
      card.rotation.set(0.1, sx * (Math.PI / 2 + 0.45), 0);
      const post = MeshBuilder.CreateCylinder("laariQRPost", { diameter: 0.012, height: 0.24, tessellation: 4 }, this.scene);
      post.material = mat(this.scene, "#3b3b3b");
      post.parent = root;
      post.position.set(sx * 0.42, 0.82 + 0.13, -0.8);
      card.isPickable = post.isPickable = false;
    }
  }

  /** The hand taraazu (beam, strings, two brass pans) and a bunch of dhaniya for his right hand. */
  private vendorProps() {
    const s = this.scene;
    const iron = mat(s, "#2e2e2e");
    const brass = mat(s, "#b88a2e", { spec: 0.3 });
    const root = new TransformNode("taraazu", s);
    const top = MeshBuilder.CreateCylinder("tzString", { diameter: 0.004, height: 0.16, tessellation: 3 }, s);
    top.material = iron;
    top.parent = root;
    top.position.y = -0.08;
    const beam = new TransformNode("tzBeam", s);
    beam.parent = root;
    beam.position.y = -0.16;
    const bar = MeshBuilder.CreateBox("tzBar", { width: 0.36, height: 0.014, depth: 0.014 }, s);
    bar.material = iron;
    bar.parent = beam;
    const pans: TransformNode[] = [];
    let load!: Mesh;
    for (const sx of [-1, 1]) {
      const hang = new TransformNode("tzHang", s);
      hang.parent = beam;
      hang.position.x = sx * 0.17;
      const str = MeshBuilder.CreateCylinder("tzStr", { diameter: 0.003, height: 0.18, tessellation: 3 }, s);
      str.material = iron;
      str.parent = hang;
      str.position.y = -0.09;
      const pan = MeshBuilder.CreateCylinder("tzPan", { diameterTop: 0.15, diameterBottom: 0.1, height: 0.025, tessellation: 10 }, s);
      pan.material = brass;
      pan.parent = hang;
      pan.position.y = -0.19;
      if (sx < 0) {
        // the tomatoes in the pan
        const balls: Mesh[] = [];
        for (let i = 0; i < 5; i++) {
          const b = MeshBuilder.CreateSphere("tzTom", { diameter: 0.055, segments: 4 }, s);
          b.position.set(Math.cos(i * 1.3) * 0.035, -0.165 + (i === 4 ? 0.03 : 0), Math.sin(i * 1.3) * 0.035);
          balls.push(b);
        }
        load = Mesh.MergeMeshes(balls, true)!;
        load.material = mat(s, "#c8281e");
        load.parent = hang;
      } else {
        const wt = MeshBuilder.CreateCylinder("tzWeight", { diameter: 0.05, height: 0.04, tessellation: 6 }, s);
        wt.material = iron;
        wt.parent = hang;
        wt.position.y = -0.16;
      }
      pans.push(hang);
    }
    root.getChildMeshes().forEach((m) => (m.isPickable = false));
    root.setEnabled(false);
    this.scale = { root, beam, pans, load };
    // dhaniya: a bunch of stems with a mop of leaves, tied
    const parts = [MeshBuilder.CreateCylinder("gStem", { diameterTop: 0.03, diameterBottom: 0.018, height: 0.12, tessellation: 5 }, s)];
    const leaves = MeshBuilder.CreateSphere("gLeaf", { diameter: 0.09, segments: 4 }, s);
    leaves.position.y = 0.09;
    leaves.scaling.set(1, 0.7, 1);
    parts.push(leaves);
    this.greens = Mesh.MergeMeshes(parts, true)!;
    this.greens.material = mat(s, "#4f9a35");
    this.greens.isPickable = false;
    this.greens.setEnabled(false);
    // an open doorway (dark inside) shown over a house's door while someone steps through it
    this.door = MeshBuilder.CreatePlane("laariDoorway", { width: 1.15, height: 2.12 }, s);
    this.door.material = mat(s, "#1b130d");
    this.door.rotation.y = Math.PI / 2;
    this.door.isPickable = false;
    this.door.setEnabled(false);
  }

  /** The lane's people, the first time Arjun comes near: Ben, Kaka, the child; and the cow. */
  private build() {
    this.built = true;
    const s = this.scene;
    const R = rng(4417);
    const ben = {
      name: "Ben", glb: "lady_saree1", skin: skinTone(0.42, 0.25), top: "#9c2a3c", lower: "#9c2a3c", lowerStyle: "saree" as const,
      hair: "bun" as const, hairColour: "#17110d", female: true, height: 1.55, extras: ["bindi" as const, "pallu" as const], accent: "#e0b040",
    };
    const kaka = {
      name: "Kaka", glb: "poor_elder", skin: skinTone(0.62, 0.1), top: "#e6e0d0", lower: "#ddd5c0", lowerStyle: "dhoti" as const,
      hair: "short" as const, hairColour: "#b8b3ab", beard: "#c9c5bd", beardStyle: "stubble" as const, height: 1.62, stoop: 0.12, build: 0.84,
      extras: ["gamcha" as const, "tilak" as const], accent: "#7b241c",
    };
    const kid = { ...schoolKid(R, 0), name: "Kid-laari" };
    const cast: [Kind, typeof ben | typeof kaka | typeof kid, number][] = [["ben", ben, 1.15], ["kaka", kaka, 0.85], ["kid", kid, 1.45]];
    for (const [kind, spec, speed] of cast) {
      const park = new Vector3(31.5, 0, 0);
      const npc = new Npc(s, spec, park, -Math.PI / 2);
      npc.walkSpeed = speed;
      npc.model.root.setEnabled(false);
      const body = new NpcBody(npc, park);
      const c = this.lane.addCustomer(kind, body);
      park.z = c.home;
      npc.place(park);
      this.people.push({ c, body, props: this.customerProps(kind) });
    }
    const cow = new Cow(s, COW_ROAM[1].clone(), 0.3);
    cow.roam = COW_ROAM;
    this.cow = cow;
    this.lane.cow = {
      get x() {
        return cow.position.x;
      },
      get z() {
        return cow.position.z;
      },
      goTo: (x, z) => cow.goTo(new Vector3(x, 0, z)),
      arrived: () => cow.arrived,
      face: (x, z) => cow.faceTo(new Vector3(x, 0, z)),
      nibble: (on) => (cow.nibble = on),
      eat: (secs) => cow.feed(secs),
      roam: (on) => (cow.roam = on ? COW_ROAM : null),
    };
  }

  private customerProps(kind: Kind): Props {
    const s = this.scene;
    const bag = new TransformNode(`laariBag_${kind}`, s);
    const parts: Mesh[] = [];
    const full = new TransformNode(`laariBagFull_${kind}`, s);
    const greensTop = (y: number, z: number) => {
      const g = MeshBuilder.CreateSphere("bagGreens", { diameter: 0.08, segments: 4 }, s);
      g.position.set(0, y, z);
      g.scaling.set(1, 0.8, 1.2);
      g.material = mat(s, "#4f9a35");
      g.parent = full;
    };
    if (kind === "ben") {
      // a steel tokri: the handle's arc from the fist down to the rim, an open bowl
      const arc: Vector3[] = [];
      for (let i = 0; i <= 8; i++) {
        const a = (i / 8) * Math.PI;
        arc.push(new Vector3(0, -0.15 + Math.sin(a) * 0.15, Math.cos(a) * 0.15));
      }
      parts.push(MeshBuilder.CreateTube("tokriHandle", { path: arc, radius: 0.006, tessellation: 4 }, s));
      const bowl = MeshBuilder.CreateCylinder("tokri", { diameterTop: 0.32, diameterBottom: 0.22, height: 0.13, tessellation: 12, cap: Mesh.CAP_START, sideOrientation: Mesh.DOUBLESIDE }, s);
      bowl.position.y = -0.215;
      parts.push(bowl);
      const m = Mesh.MergeMeshes(parts, true)!;
      m.material = mat(s, "#c3c8cc", { spec: 0.6 });
      m.parent = bag;
      // bought: tomatoes heaped in it, dhaniya on top
      const fill = [0, 1, 2, 3, 4, 5].map((i) => {
        const b = MeshBuilder.CreateSphere("tokriTom", { diameter: 0.06, segments: 4 }, s);
        b.position.set(Math.cos(i) * 0.07, -0.17 + (i > 3 ? 0.03 : 0), Math.sin(i) * 0.07);
        return b;
      });
      const toms = Mesh.MergeMeshes(fill, true)!;
      toms.material = mat(s, "#c8281e");
      toms.parent = full;
      greensTop(-0.15, 0.06);
    } else {
      // a cloth thela: two straps up to the fist, the bag below
      for (const sz of [-1, 1]) {
        const strap = MeshBuilder.CreateBox("thelaStrap", { width: 0.012, height: 0.14, depth: 0.03 }, s);
        strap.position.set(0, -0.07, sz * 0.05);
        strap.rotation.x = sz * 0.35;
        parts.push(strap);
      }
      const sack = MeshBuilder.CreateBox("thela", { width: 0.1, height: kind === "kid" ? 0.24 : 0.3, depth: kind === "kid" ? 0.22 : 0.27 }, s);
      sack.position.y = kind === "kid" ? -0.25 : -0.28;
      parts.push(sack);
      const m = Mesh.MergeMeshes(parts, true)!;
      m.material = mat(s, kind === "kid" ? "#d35400" : "#8a7a52");
      m.parent = bag;
      // bought: the bag bulges, dhaniya poking out of its mouth
      const bulge = MeshBuilder.CreateBox("thelaFull", { width: 0.17, height: kind === "kid" ? 0.2 : 0.25, depth: kind === "kid" ? 0.23 : 0.28 }, s);
      bulge.position.y = kind === "kid" ? -0.26 : -0.29;
      bulge.material = m.material;
      bulge.parent = full;
      greensTop(kind === "kid" ? -0.13 : -0.12, 0.05);
    }
    full.parent = bag;
    full.setEnabled(false);
    const small = (m: Mesh, hex: string) => {
      m.material = mat(s, hex);
      m.isPickable = false;
      m.setEnabled(false);
      return m;
    };
    const props: Props = {
      bag,
      full,
      tomato: small(MeshBuilder.CreateSphere("handTom", { diameter: 0.066, segments: 5 }, s), "#c8281e"),
      note: small(MeshBuilder.CreatePlane("handNote", { width: 0.135, height: 0.066, sideOrientation: Mesh.DOUBLESIDE }, s), "#a58fc7"),
      coin: small(MeshBuilder.CreateCylinder("handCoin", { diameter: 0.024, height: 0.003, tessellation: 10 }, s), "#cfc6a0"),
      phone: small(MeshBuilder.CreateBox("handPhone", { width: 0.07, height: 0.145, depth: 0.009 }, s), "#1d1f24"),
    };
    bag.getChildMeshes().forEach((m) => (m.isPickable = false));
    bag.setEnabled(false);
    return props;
  }

  // ------------------------------------------------------------------ the vendor's voice, the doors

  private setVG(g: VGesture) {
    if (g === this.vG) return;
    this.vG = g;
    this.vGT = 0;
  }

  private vendorSay(text: string, secs: number, loud = false) {
    const line = tr(text);
    this.vBubble?.dispose(false, true);
    const b = speechBubble(this.scene, line);
    b.parent = this.vendor.root;
    b.position.y = this.vendor.height + 0.45;
    this.vBubble = b;
    this.vBubbleT = secs;
    this.vTalkT = Math.min(secs, 0.6 + line.length * 0.06);
    this.vendor.talking = true;
    this.call(line, this.vendor.root.position.clone(), loud);
  }

  private doorOpen(z: number, open: boolean) {
    const n = (this.doorsOpen.get(z) ?? 0) + (open ? 1 : -1);
    if (n <= 0) this.doorsOpen.delete(z);
    else this.doorsOpen.set(z, n);
    const any = [...this.doorsOpen.keys()];
    this.door.setEnabled(any.length > 0);
    if (any.length) this.door.position.set(28.876, 1.08, any[any.length - 1]);
  }

  // ------------------------------------------------------------------ Arjun

  /** Where Arjun steps up to buy: beside the cart on the customers' side. */
  counter(): Vector3 {
    const p = this.lane.at(-1.05, 0);
    return new Vector3(p.x, 0, p.z);
  }

  private vScript: { g: VGesture; t: number }[] = [];
  private vScriptT = 0;

  /** He weighs Arjun's sabzi on the taraazu, throws in the dhaniya and pours it into his bag. */
  serveArjun() {
    this.vScript = [{ g: "weigh", t: 2.6 }, { g: "greens", t: 1.4 }, { g: "pour", t: 1.6 }, { g: "talk", t: 0 }];
    this.vScriptT = 0;
    this.setVG("weigh");
  }

  /** Bodies that cast shadows (the vendor, whoever is out, the cow). */
  casters(): AbstractMesh[] {
    const out: AbstractMesh[] = [...this.vendor.meshes()];
    for (const p of this.people) if (p.body.visible) out.push(...p.body.npc.model.meshes());
    if (this.cow) out.push(this.cow.mesh);
    return out;
  }

  // ------------------------------------------------------------------ the frame

  private place() {
    const L = this.lane;
    const yaw = L.dir > 0 ? 0 : Math.PI;
    this.root.position.set(LANE.X, 0, L.z);
    this.root.rotation.y = yaw;
    const set = (o: { p: Vector3 }, x: number, a: number) => {
      const q = L.at(x, a);
      o.p.set(q.x, 0, q.z);
    };
    set(this.bedObs[0], 0, 0.45);
    set(this.bedObs[1], 0, -0.45);
    set(this.handleOb, 0, -1.22);
    this.vendor.root.position.set(L.vendorX, 0, L.vendorZ);
    this.vendorOb.p.set(L.vendorX, 0, L.vendorZ);
  }

  update(dt: number, focus: Vector3) {
    this.t += dt;
    this.focus.copyFrom(focus);
    const L = this.lane;
    const dist = Math.hypot(focus.x - LANE.X, focus.z - L.z);
    if (!this.built && dist < BUILD_NEAR) this.build();
    L.player = { x: focus.x, z: focus.z };
    const zBefore = L.z;
    const rolled = L.update(dt);
    if (L.z !== zBefore || rolled) for (const w of this.wheels) w.rotation.x += rolled / 0.22; // (the cart turns round, so always forward)
    this.place();
    const far = dist > 90;
    // the vendor: turns to whoever he serves, his hands for what he does
    this.vYaw += angleDiff(this.vYaw, L.vendorYaw) * Math.min(1, dt * 5);
    this.vendor.root.rotation.y = this.vYaw;
    this.vGT += dt;
    if (this.vScript.length) {
      this.vScriptT += dt;
      if (this.vScriptT >= this.vScript[0].t) {
        this.vScript.shift();
        this.vScriptT = 0;
        if (this.vScript.length) this.setVG(this.vScript[0].g);
      }
    }
    this.stepVendorSpeech(dt);
    if (!far) {
      const pose = VENDOR_POSE[this.vG] ?? "none";
      if (this.vendor.pose !== pose) this.vendor.setPose(pose);
      this.vendor.tune = vendorTune(this.vG, this.vGT);
      const stepping = !L.moving && L.serveK > 0 && L.serveK < 1;
      this.vendor.update(dt, L.moving ? 0.85 : stepping ? 0.7 : 0);
      this.vendorHands();
    }
    if (!this.built) return;
    for (const p of this.people) this.stepPerson(p, dt);
    if (this.cow && dist < 80) this.cow.update(dt);
  }

  private stepVendorSpeech(dt: number) {
    if (this.vTalkT > 0) {
      this.vTalkT -= dt;
      if (this.vTalkT <= 0) this.vendor.talking = false;
    }
    if (this.vBubble) {
      this.vBubbleT -= dt;
      // the vendor's call is shown while it can be heard, fading out with his voice down the lane
      this.vBubble.visibility = Npc.hearing ? Npc.hearing(this.vendor.root.position) : 1;
      // (talking with Arjun, the dialogue box speaks for him: a street call still showing goes)
      if (this.vBubbleT <= 0 || this.lane.playerBusy) {
        this.vBubble.dispose(false, true);
        this.vBubble = null;
      }
    }
  }

  /** The taraazu and the dhaniya in his right hand, while he weighs, pours and gives. */
  private vendorHands() {
    const g = this.vG;
    const sc = this.scale;
    const scaleOn = g === "weigh" || g === "pour";
    sc.root.setEnabled(true);
    if (!scaleOn) {
      // hung on the pole's hook, still
      this.root.computeWorldMatrix(true);
      Vector3.TransformCoordinatesToRef(this.hook, this.root.getWorldMatrix(), sc.root.position);
      sc.root.rotation.set(0, this.root.rotation.y, 0);
      sc.beam.rotation.z = 0;
      sc.pans[0].rotation.z = sc.pans[1].rotation.z = 0;
      sc.load.setEnabled(false);
    } else {
      const at = this.vendor.skin?.grip(1);
      if (at) sc.root.position.copyFrom(at.pos);
      else {
        this.vendor.palmR.computeWorldMatrix(true);
        sc.root.position.copyFrom(this.vendor.palmR.getAbsolutePosition());
      }
      const t = this.vGT;
      // weighing: the beam across in front of his face (the tomatoes' pan on his left), swinging and settling level,
      // a shade low on the tomatoes' side; pouring: turned to point at the customer and the full pan tipped into the
      // bag (+z on the beam lifts its +x end: the far pan, at -x, goes down)
      const pour = g === "pour";
      sc.root.rotation.set(0, this.vYaw + (pour ? Math.PI / 2 : 0), 0);
      const tilt = pour ? 0.45 * ease(t / 0.5) : 0.32 * Math.exp(-1.3 * t) * Math.cos(t * 5.5) + 0.04;
      sc.beam.rotation.z = tilt;
      sc.pans[0].rotation.z = -tilt + (pour ? 0.9 * ease((t - 0.2) / 0.6) : 0);
      sc.pans[1].rotation.z = -tilt;
      sc.load.setEnabled(g === "weigh" || t < 0.7);
    }
    const greensOn = g === "greens" || g === "toss";
    this.greens.setEnabled(greensOn);
    if (greensOn) {
      this.vendor.palmR.computeWorldMatrix(true);
      this.greens.position.copyFrom(this.vendor.palmR.getAbsolutePosition());
      this.greens.position.y += 0.03;
      // stems in his fist, the leaves up and leaning toward whoever it is for
      this.greens.rotation.set(0.45, this.vYaw, 0);
    }
  }

  private stepPerson(p: { c: Customer; body: NpcBody; props: Props }, dt: number) {
    const { body, props, c } = p;
    const npc = body.npc;
    const m = npc.model;
    if (!body.visible) {
      if (props.bag.isEnabled()) for (const n of [props.bag, props.tomato, props.note, props.coin, props.phone]) n.setEnabled(false);
      return;
    }
    body.gT += dt;
    const d2 = (npc.position.x - this.focus.x) ** 2 + (npc.position.z - this.focus.z) ** 2;
    npc.animEvery = d2 < 22 * 22 ? 1 : d2 < 45 * 45 ? 2 : 4;
    // the pose for the gesture (not while leaping clear of a car or fallen)
    const g = body.g;
    if (!npc.leaping && npc.fallenTimer <= 0) {
      const pose = CUSTOMER_POSE[g] ?? "none";
      if (m.pose !== pose) m.setPose(pose);
      const both = g === "holdOpen";
      m.tune = { ...(both ? {} : CARRY_L), ...customerTune(g, body.gT, c.kind === "kid") };
    } else m.tune = null;
    body.finish(dt);
    npc.update(dt);
    this.personHands(p);
  }

  /** The basket or bag in the left fist (both hands while held open), and whatever is in the right. */
  private personHands(p: { c: Customer; body: NpcBody; props: Props }) {
    const { body, props, c } = p;
    const m = body.npc.model;
    const yaw = body.npc.yaw;
    const handAt = (side: 0 | 1, how: "grip" | "pinch" | "palm", out: Vector3) => {
      const sk = m.skin;
      const g = how === "grip" ? sk?.grip(side) : how === "pinch" ? sk?.pinch(side) : null;
      if (g) return out.copyFrom(g.pos);
      const palm = side ? m.palmR : m.palmL;
      palm.computeWorldMatrix(true);
      return out.copyFrom(palm.getAbsolutePosition());
    };
    // the basket or bag
    props.bag.setEnabled(true);
    props.full.setEnabled(c.bought);
    if (body.g === "holdOpen") {
      const a = handAt(0, "grip", new Vector3());
      const b = handAt(1, "grip", new Vector3());
      props.bag.position.copyFrom(a.addInPlace(b).scaleInPlace(0.5));
      props.bag.rotation.set(0, yaw + Math.PI / 2, 0);
    } else {
      handAt(0, "grip", props.bag.position);
      props.bag.rotation.set(0, yaw, 0);
    }
    // a tomato (or onion) picked up, squeezed, put back
    const g = body.g;
    const t = body.gT;
    const holding = (g === "pick" && t > 0.55) || g === "squeeze" || (g === "putback" && t < 0.45);
    props.tomato.setEnabled(holding);
    if (holding) {
      handAt(1, "grip", props.tomato.position);
      const want = c.veg === "onion" ? "#9b5a6e" : "#c8281e";
      if ((props.tomato.metadata as { veg?: string } | null)?.veg !== want) {
        props.tomato.material = mat(this.scene, want);
        props.tomato.metadata = { veg: want };
      }
    }
    // the money in the open palm, the phone in the fist
    props.note.setEnabled(c.paying === "note");
    if (c.paying === "note") {
      handAt(1, "palm", props.note.position);
      props.note.position.y += 0.012;
      props.note.rotation.set(Math.PI / 2, yaw, 0);
    }
    props.coin.setEnabled(c.paying === "coin");
    if (c.paying === "coin") {
      handAt(1, "palm", props.coin.position);
      props.coin.position.y += 0.008;
      props.coin.rotation.set(0, 0, 0);
    }
    props.phone.setEnabled(c.paying === "upi");
    if (c.paying === "upi") {
      handAt(1, "grip", props.phone.position);
      props.phone.position.y += 0.04;
      props.phone.rotation.set(-0.35, yaw, 0);
    }
  }
}
