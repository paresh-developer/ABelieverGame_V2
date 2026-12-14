import { Color3, Matrix, Mesh, MeshBuilder, PhysicsBody, PhysicsMotionType, PhysicsRaycastResult, PhysicsShapeBox, Quaternion, Ray, Scene, StandardMaterial, TransformNode, Vector3, type PhysicsEngineV2 } from "@babylonjs/core";
import type { AudioSynth } from "../audio/AudioSynth";
import { Atmosphere } from "../core/Atmosphere";
import { GROUP, angleDiff, dist2D, mat } from "../core/helpers";
import { skinMerge } from "../core/rigidMerge";
import { INNER, OUTER } from "../world/layout";
import { groundY } from "../world/StreetLife";
import { Cow } from "./Cow";
import { Npc } from "./Npc";

// =====================================================================================
// Street dogs
// =====================================================================================

type DogState = "wander" | "lie" | "sit" | "sniff" | "bark" | "greet";
type DLeg = { hip: TransformNode; knee: TransformNode; front: boolean; side: number };

const COATS: [string, string][] = [
  ["#c48a4a", "#e2c191"], // classic tan pariah, pale belly
  ["#d8a866", "#f0dcb4"], // fawn
  ["#5a4636", "#c9b49a"], // dark brown
  ["#2d2a28", "#d9d2c5"], // black with white chest
];

/**
 * An Indian pariah (desi) dog: lean, short coat, pointed ears, a tail that curls over the back.
 * Wanders its patch of footpath, naps, scratches, sniffs, barks at cars and comes to wag at
 * Arjun when he stands still nearby. One skinned mesh.
 */
export class Dog {
  readonly root: TransformNode;
  readonly name = "Street dog";
  readonly isDog = true;
  mesh: Mesh;
  fallenTimer = 0;
  state: DogState = "wander";
  private body: TransformNode;
  private neck: TransformNode;
  private head: TransformNode;
  private ears: TransformNode[] = [];
  private tail: TransformNode[] = [];
  private legs: DLeg[] = [];
  private collider: Mesh;
  private yaw: number;
  private target: Vector3 | null = null;
  private stateT = 0;
  private stateLen = 3;
  private phase = 0;
  private t = Math.random() * 10;
  private pose = { lie: 0, sit: 0 };
  private wag = 0.4;
  private barkCD = 4 + Math.random() * 6;

  constructor(
    scene: Scene,
    private spots: Vector3[],
    coat: number,
    private audio: AudioSynth,
    private earFrom: () => Vector3,
  ) {
    const [c1, c2] = COATS[coat % COATS.length];
    const node = (name: string, parent: TransformNode, x: number, y: number, z: number) => {
      const n = new TransformNode(name, scene);
      n.parent = parent;
      n.position.set(x, y, z);
      return n;
    };
    const part = (m: Mesh, parent: TransformNode, hex: string, p: [number, number, number], r?: [number, number, number], s?: [number, number, number]) => {
      m.parent = parent;
      m.position.set(...p);
      if (r) m.rotation.set(...r);
      if (s) m.scaling.set(...s);
      m.material = mat(scene, hex);
      return m;
    };
    const sph = (d: number, seg = 8) => MeshBuilder.CreateSphere("dogPart", { diameter: d, segments: seg }, scene);
    const cap = (len: number, r: number, rTop?: number) =>
      MeshBuilder.CreateCapsule("dogPart", { height: Math.max(len, 2 * Math.max(r, rTop ?? r) + 0.01), radius: r, radiusTop: rTop ?? r, radiusBottom: r, tessellation: 8, capSubdivisions: 2 }, scene);

    const start = spots[Math.floor(Math.random() * spots.length)];
    this.yaw = Math.random() * 6.3;
    this.root = new TransformNode("dog", scene);
    this.root.position.set(start.x, groundY(start.x, start.z), start.z);
    this.root.rotation.y = this.yaw;
    this.body = node("dogBody", this.root, 0, 0.44, 0);
    part(cap(0.62, 0.12), this.body, c1, [0, 0, -0.02], [Math.PI / 2, 0, 0], [0.85, 1, 1]); // lean barrel
    part(sph(0.26), this.body, c2, [0, -0.03, 0.2], undefined, [0.8, 1, 0.9]); // deep chest
    part(sph(0.24), this.body, c1, [0, 0.02, -0.24], undefined, [0.85, 0.9, 0.9]); // haunch
    this.neck = node("dogNeck", this.body, 0, 0.07, 0.27);
    part(cap(0.22, 0.07, 0.06), this.neck, c1, [0, 0.06, 0.04], [-0.7, 0, 0]);
    this.head = node("dogHead", this.neck, 0, 0.14, 0.09);
    part(sph(0.17), this.head, c1, [0, 0, 0], undefined, [0.95, 0.9, 1]);
    part(cap(0.17, 0.05, 0.035), this.head, c1, [0, -0.03, 0.11], [Math.PI / 2 + 0.15, 0, 0]); // muzzle
    part(sph(0.045, 6), this.head, "#151110", [0, -0.035, 0.2]); // nose
    for (const x of [-1, 1]) {
      part(sph(0.03, 6), this.head, "#120d0a", [x * 0.05, 0.02, 0.07]);
      const ear = node("dogEar", this.head, x * 0.05, 0.06, -0.01);
      part(MeshBuilder.CreateCylinder("dogEar", { diameterTop: 0, diameterBottom: 0.07, height: 0.1, tessellation: 4 }, scene), ear, c1, [0, 0.045, 0], [0, 0, -x * 0.25], [1, 1, 0.45]);
      this.ears.push(ear);
    }
    // the curled tail
    let parent: TransformNode = this.body;
    let p: [number, number, number] = [0, 0.06, -0.36];
    for (let i = 0; i < 3; i++) {
      const seg = node("dogTail" + i, parent, ...p);
      part(cap(0.12, 0.028 - i * 0.004), seg, i === 2 ? c2 : c1, [0, 0.05, 0]);
      this.tail.push(seg);
      parent = seg;
      p = [0, 0.1, 0];
    }
    for (const [x, z, front] of [
      [-0.07, 0.2, true],
      [0.07, 0.2, true],
      [-0.07, -0.24, false],
      [0.07, -0.24, false],
    ] as const) {
      const hip = node("dogHip", this.body, x, -0.03, z);
      part(cap(0.24, front ? 0.04 : 0.05, 0.03), hip, front ? c2 : c1, [0, -0.1, 0]);
      const knee = node("dogKnee", hip, 0, -0.2, 0);
      part(cap(0.22, 0.026), knee, front ? c2 : c1, [0, -0.1, 0]);
      part(sph(0.055, 6), knee, c2, [0, -0.2, 0.02], undefined, [1, 0.6, 1.3]);
      this.legs.push({ hip, knee, front, side: x > 0 ? 1 : -1 });
    }
    this.mesh = skinMerge(scene, this.root, 0.5);

    this.collider = MeshBuilder.CreateBox("dogCol", { width: 0.35, height: 0.6, depth: 0.85 }, scene);
    this.collider.isVisible = false;
    this.collider.metadata = { npc: this };
    this.collider.rotationQuaternion = Quaternion.Identity();
    const body = new PhysicsBody(this.collider, PhysicsMotionType.ANIMATED, false, scene);
    const shape = new PhysicsShapeBox(Vector3.Zero(), Quaternion.Identity(), new Vector3(0.35, 0.6, 0.85), scene);
    shape.filterMembershipMask = GROUP.NPC;
    body.shape = shape;
    body.disablePreStep = false;
    Npc.obstacles.push({ p: this.root.position, r: 0.5 });
    this.next("wander");
  }

  get position() {
    return this.root.position;
  }
  knockDown() {
    this.fallenTimer = 2;
    this.audio.bark(0.3);
    this.next("wander");
  }
  say(_t: string) {
    /* yelps are in knockDown */
  }

  private next(s: DogState) {
    this.state = s;
    this.stateT = 0;
    if (s === "wander") {
      const here = this.position;
      // prefer spots within 14 m: dogs keep to their own patch
      const near = this.spots.filter((p) => dist2D(p, here) < 14 && dist2D(p, here) > 1.5);
      const pool = near.length ? near : this.spots;
      const s0 = pool[Math.floor(Math.random() * pool.length)];
      this.target = new Vector3(s0.x + (Math.random() - 0.5) * 1.5, 0, s0.z + (Math.random() - 0.5) * 1.5);
      this.stateLen = 25;
    } else {
      this.target = null;
      this.stateLen = s === "lie" ? 14 + Math.random() * 26 : s === "sit" ? 4 + Math.random() * 4 : s === "sniff" ? 2.5 + Math.random() * 3 : s === "bark" ? 2.2 : 6;
    }
  }

  update(dt: number, player: Vector3, playerSpeed: number, cars: { p: Vector3; speed: number }[]) {
    this.t += dt;
    this.stateT += dt;
    const t = this.t;
    let speed = 0;
    const dPlayer = dist2D(this.position, player);

    // a passing car gets barked at, now and then
    this.barkCD -= dt;
    if (this.barkCD <= 0 && this.state !== "lie" && this.state !== "bark") {
      const car = cars.find((c) => c.speed > 3 && dist2D(c.p, this.position) < 9);
      if (car) {
        this.next("bark");
        this.yaw += angleDiff(this.yaw, Math.atan2(car.p.x - this.position.x, car.p.z - this.position.z));
        const d = Vector3.Distance(this.earFrom(), this.position);
        this.audio.bark(0.22 / (1 + (d / 8) ** 2));
        this.barkCD = 10 + Math.random() * 15;
      }
    }
    // Arjun standing still nearby: come over, wag, look up at him
    if (this.state !== "greet" && this.state !== "bark" && dPlayer < 5 && playerSpeed < 0.3 && this.stateT > 2 && Math.random() < dt * 0.25) this.next("greet");

    if (this.stateT > this.stateLen) {
      const r = Math.random();
      this.next(this.state === "wander" ? (r < 0.35 ? "lie" : r < 0.55 ? "sit" : r < 0.8 ? "sniff" : "wander") : "wander");
    }

    if (this.state === "wander" && this.target) {
      const d = dist2D(this.position, this.target);
      if (d < 0.3) this.next(Math.random() < 0.5 ? "sniff" : "wander");
      else {
        const want = Math.atan2(this.target.x - this.position.x, this.target.z - this.position.z);
        this.yaw += angleDiff(this.yaw, want) * Math.min(1, dt * 3);
        speed = Math.abs(angleDiff(this.yaw, want)) < 0.8 ? 1.15 : 0.4;
      }
    } else if (this.state === "greet") {
      const want = Math.atan2(player.x - this.position.x, player.z - this.position.z);
      this.yaw += angleDiff(this.yaw, want) * Math.min(1, dt * 4);
      if (dPlayer > 1.1) speed = dPlayer > 2.5 ? 1.3 : 0.6;
      if (dPlayer > 7 || this.stateT > 9) this.next("wander");
    }
    // don't walk through people, the cow or each other
    if (speed > 0) {
      for (const o of Npc.obstacles) {
        if (o.p === this.root.position) continue;
        const dx = this.position.x - o.p.x;
        const dz = this.position.z - o.p.z;
        const d = Math.hypot(dx, dz);
        if (d < o.r + 0.45 && d > 0.01) {
          this.position.x += (dx / d) * dt * 0.8;
          this.position.z += (dz / d) * dt * 0.8;
        }
      }
      this.position.x += Math.sin(this.yaw) * speed * dt;
      this.position.z += Math.cos(this.yaw) * speed * dt;
    }
    this.position.y = groundY(this.position.x, this.position.z);
    this.root.rotation.y = this.yaw;
    this.collider.position.set(this.position.x, this.position.y + 0.3, this.position.z);
    Quaternion.RotationAxisToRef(Vector3.Up(), this.yaw, this.collider.rotationQuaternion!);

    // ---- pose
    const k = Math.min(1, dt * 3);
    this.pose.lie += ((this.state === "lie" ? 1 : 0) - this.pose.lie) * k;
    this.pose.sit += ((this.state === "sit" || (this.state === "greet" && speed === 0) ? 1 : 0) - this.pose.sit) * k;
    const lie = this.pose.lie;
    const sit = this.pose.sit;
    if (speed > 0) this.phase += dt * speed * 9;
    const bob = speed > 0 ? Math.abs(Math.sin(this.phase)) * 0.025 : 0;
    this.body.position.y = 0.44 - lie * 0.29 - sit * 0.1 + bob;
    this.body.rotation.x = -sit * 0.55;
    this.body.position.z = -sit * 0.06;
    const breathe = Math.sin(t * (lie > 0.5 ? 1.3 : 2.6)) * 0.015;
    this.body.scaling.set(1 + breathe, 1 + breathe, 1);

    // head: sniffing down, barking up, napping on the paws
    let nx = -0.1 + Math.sin(t * 0.7) * 0.05;
    let hy = Math.sin(t * 0.4) * 0.25;
    if (this.state === "sniff") {
      nx = 0.95 + Math.sin(t * 9) * 0.06;
      hy = Math.sin(t * 1.3) * 0.3;
    } else if (this.state === "bark") {
      nx = -0.35 + Math.abs(Math.sin(this.stateT * 9)) * 0.12;
      hy = 0;
    } else if (this.state === "greet") {
      nx = -0.45 + sit * 0.4;
      hy = Math.sin(t * 2) * 0.12;
    }
    nx = nx * (1 - lie) + 0.85 * lie;
    this.neck.rotation.set(nx, hy * 0.5, 0);
    this.head.rotation.set(-sit * 0.2 - lie * 0.2, hy * 0.5, lie * 0.25);
    for (const [i, ear] of this.ears.entries()) ear.rotation.set(this.state === "greet" ? 0.5 : 0, 0, (i ? 1 : -1) * (lie * 0.4 + (this.state === "greet" ? 0.35 : 0)));

    // tail: curled over the back; the happier, the faster it wags
    this.wag += ((this.state === "greet" ? 1 : this.state === "lie" ? 0.05 : 0.35) - this.wag) * Math.min(1, dt * 2);
    const wagA = Math.sin(t * (6 + this.wag * 10)) * (0.15 + this.wag * 0.55);
    this.tail.forEach((seg, i) => seg.rotation.set(i === 0 ? -0.6 + lie * 1.4 : -0.7 * (1 - lie), 0, wagA * (0.6 + i * 0.3)));

    // legs: trot (diagonal pairs), fold when lying, hind legs tuck when sitting, a scratch now and then
    for (const L of this.legs) {
      const off = (L.front ? 0 : Math.PI) + (L.side > 0 ? Math.PI : 0);
      let hx = 0;
      let kx = 0;
      if (speed > 0) {
        const s = Math.sin(this.phase + off);
        hx = s * 0.5;
        kx = (L.front ? -1 : 1) * Math.max(0, Math.cos(this.phase + off)) * 0.7;
      }
      if (L.front) {
        hx = hx * (1 - lie) - 1.35 * lie; // stretched forward, head on the paws
        kx = kx * (1 - lie) + 0.1 * lie;
        hx += sit * 0.5; // sitting: front legs straight under the raised chest
      } else {
        hx = hx * (1 - Math.max(lie, sit)) - 1.1 * Math.max(lie, sit);
        kx = kx * (1 - Math.max(lie, sit)) + 2.1 * Math.max(lie, sit);
        if (this.state === "sit" && L.side > 0 && this.stateT > 1 && this.stateT < 3) hx += -0.6 + Math.sin(t * 28) * 0.35; // scratching an ear
      }
      L.hip.rotation.x = hx;
      L.knee.rotation.x = kx;
    }
    if (this.fallenTimer > 0) {
      this.fallenTimer -= dt;
      this.root.rotation.z = Math.sin(t * 25) * 0.08;
    } else this.root.rotation.z = 0;
  }
}

// =====================================================================================
// Birds: pigeons on the ground, crows on the lamp posts, kites circling high up
// =====================================================================================

type BirdKind = "pigeon" | "crow" | "kite";
interface Bird {
  kind: BirdKind;
  flock: number;
  state: "ground" | "fly" | "land" | "perch" | "soar";
  p: Vector3;
  v: Vector3;
  yaw: number;
  pitch: number;
  roll: number;
  flap: number;
  t: number;
  target: Vector3;
  scale: number;
  peck: number;
  /** Called to the grain at the chabutro (until it is eaten). */
  fed?: boolean;
  /** Walking back to its own spot after dusk (it won't fly). */
  walkHome?: boolean;
  /** Where the floor height was last measured, and that height. */
  gx?: number;
  gz?: number;
  gy?: number;
}

/**
 * All birds share three thin-instanced meshes (body, left wing, right wing): one draw each,
 * however many birds there are. Pigeons peck around in flocks and clap off into the air when
 * someone comes close or a car passes; crows sit on the lamp posts and caw; black kites (cheel)
 * wheel slowly high above the town.
 */
export class Birds {
  private birds: Bird[] = [];
  private bodyMesh: Mesh;
  private wingL: Mesh;
  private wingR: Mesh;
  private mb: Float32Array;
  private mL: Float32Array;
  private mR: Float32Array;
  private flocks: { c: Vector3; r: number; y: number }[];
  private perches: Vector3[];
  private m = new Matrix();
  private w = new Matrix();
  private q = new Quaternion();
  private s = new Vector3();
  private cooT = 6;
  private cawT = 4;
  /** Grain scattered at the chabutro: where, seconds left, and how long it lasts in all. */
  private feedAt: Vector3 | null = null;
  private feedT = 0;
  private feedLen = 1;
  private grain: Mesh;
  private grainM: Float32Array;
  private static readonly GRAIN = 48;

  constructor(
    private scene: Scene,
    low: boolean,
    private audio: AudioSynth,
  ) {
    const bm = new StandardMaterial("birdMat", scene);
    bm.diffuseColor = Color3.White();
    bm.specularColor = new Color3(0.1, 0.1, 0.1);
    // body: plump breast, head, short tail (built facing +z, ~0.3 m long)
    const body = MeshBuilder.CreateSphere("bBody", { diameter: 1, segments: 6 }, scene);
    body.bakeTransformIntoVertices(Matrix.Scaling(0.13, 0.12, 0.24).multiply(Matrix.Translation(0, 0.1, 0)));
    const head = MeshBuilder.CreateSphere("bHead", { diameter: 0.075, segments: 5 }, scene);
    head.bakeTransformIntoVertices(Matrix.Translation(0, 0.19, 0.1));
    const beak = MeshBuilder.CreateCylinder("bBeak", { diameterTop: 0, diameterBottom: 0.022, height: 0.04, tessellation: 4 }, scene);
    beak.bakeTransformIntoVertices(Matrix.RotationX(Math.PI / 2).multiply(Matrix.Translation(0, 0.185, 0.15)));
    const tail = MeshBuilder.CreateBox("bTail", { width: 0.07, height: 0.012, depth: 0.12 }, scene);
    tail.bakeTransformIntoVertices(Matrix.RotationX(-0.25).multiply(Matrix.Translation(0, 0.1, -0.15)));
    this.bodyMesh = Mesh.MergeMeshes([body, head, beak, tail], true, true)!;
    this.bodyMesh.name = "birds";
    const wing = (side: number) => {
      const w = MeshBuilder.CreateBox("bWing", { width: 0.2, height: 0.012, depth: 0.11 }, scene);
      w.bakeTransformIntoVertices(Matrix.Translation(side * 0.1, 0, -0.01));
      w.name = side < 0 ? "birdWingsL" : "birdWingsR";
      return w;
    };
    this.wingL = wing(-1);
    this.wingR = wing(1);
    for (const m of [this.bodyMesh, this.wingL, this.wingR]) {
      m.material = bm;
      m.isPickable = false;
      m.alwaysSelectAsActiveMesh = true;
    }

    // where they live
    this.flocks = [
      { c: new Vector3(-8, 0, -33), r: 4, y: 0.02 }, // plaza, by the spawn
      { c: new Vector3(-2, 0, -77), r: 3, y: 0.03 }, // market street, by the flower stall
      { c: new Vector3(6, 0, -8), r: 3, y: 0.02 }, // mandir forecourt (pigeons and temples)
    ];
    this.perches = [];
    for (let x = -RINGX; x <= RINGX; x += 16) {
      this.perches.push(new Vector3(x, 5.47, INNER - 0.4 + 0.7));
      this.perches.push(new Vector3(x, 5.47, -(INNER - 0.4) - 0.7));
    }
    const perPigeonFlock = low ? 5 : 9;
    const pigeonCols = ["#8a93a3", "#7d8696", "#9aa2b0", "#6e6a70", "#b8b2aa"].map((h) => Color3.FromHexString(h));
    const cols: number[] = [];
    this.flocks.forEach((f, fi) => {
      for (let i = 0; i < perPigeonFlock; i++) {
        const p = this.groundSpot(fi);
        this.birds.push({ kind: "pigeon", flock: fi, state: "ground", p, v: new Vector3(), yaw: Math.random() * 6.3, pitch: 0, roll: 0, flap: 0, t: Math.random() * 5, target: p.clone(), scale: 0.95 + Math.random() * 0.15, peck: 0 });
        const c = pigeonCols[Math.floor(Math.random() * pigeonCols.length)];
        cols.push(c.r, c.g, c.b, 1);
      }
    });
    const crows = low ? 3 : 6;
    for (let i = 0; i < crows; i++) {
      const p = this.perches[(i * 5) % this.perches.length].clone();
      this.birds.push({ kind: "crow", flock: -1, state: "perch", p, v: new Vector3(), yaw: Math.random() * 6.3, pitch: 0, roll: 0, flap: 0, t: Math.random() * 5, target: p.clone(), scale: 1.25, peck: 0 });
      cols.push(0.13, 0.13, 0.14, 1);
    }
    for (let i = 0; i < 3; i++) {
      const c = new Vector3((Math.random() - 0.5) * 80, 38 + i * 7, (Math.random() - 0.5) * 80);
      this.birds.push({ kind: "kite", flock: -1, state: "soar", p: c.clone(), v: new Vector3(), yaw: 0, pitch: 0, roll: 0, flap: 0, t: Math.random() * 30, target: c, scale: 2.8, peck: 0 });
      cols.push(0.33, 0.24, 0.16, 1);
    }
    const n = this.birds.length;
    this.mb = new Float32Array(n * 16);
    this.mL = new Float32Array(n * 16);
    this.mR = new Float32Array(n * 16);
    const c = new Float32Array(cols);
    this.bodyMesh.thinInstanceSetBuffer("matrix", this.mb, 16, false);
    this.wingL.thinInstanceSetBuffer("matrix", this.mL, 16, false);
    this.wingR.thinInstanceSetBuffer("matrix", this.mR, 16, false);
    for (const m of [this.bodyMesh, this.wingL, this.wingR]) m.thinInstanceSetBuffer("color", c, 4, true);

    // jowar and bajra grains: one thin-instanced draw, hidden until someone feeds the birds
    const gm = new StandardMaterial("grainMat", scene);
    gm.diffuseColor = Color3.FromHexString("#e8c872");
    gm.specularColor = Color3.Black();
    this.grain = MeshBuilder.CreateBox("grain", { width: 0.025, height: 0.012, depth: 0.03 }, scene);
    this.grain.material = gm;
    this.grain.isPickable = false;
    this.grain.alwaysSelectAsActiveMesh = true;
    this.grainM = new Float32Array(Birds.GRAIN * 16);
    this.grain.thinInstanceSetBuffer("matrix", this.grainM, 16, false);
    this.grain.thinInstanceCount = 0;
  }

  /** True while there is grain on the ground and the pigeons are eating it. */
  get feeding() {
    return this.feedAt !== null;
  }

  /** A random grain on the ground (where a fed pigeon walks to and pecks). */
  private grainSpot() {
    const a = Math.random() * 6.3;
    const r = Math.sqrt(Math.random()) * 0.85;
    const x = this.feedAt!.x + Math.sin(a) * r;
    const z = this.feedAt!.z + Math.cos(a) * r;
    return new Vector3(x, this.floor(x, z), z);
  }

  /**
   * Scatter grain at `at`: every pigeon flock within 35 m comes down to eat it, hopping over if it
   * is already close, flying in if not. The grain is eaten over `seconds`, then they go home.
   */
  feed(at: Vector3, seconds = 24) {
    this.feedAt = at.clone();
    this.feedT = this.feedLen = seconds;
    const y = this.floor(at.x, at.z) + 0.006;
    for (let i = 0; i < Birds.GRAIN; i++) {
      const a = Math.random() * 6.3;
      const r = Math.sqrt(Math.random()) * 0.9;
      Matrix.ComposeToRef(new Vector3(1, 1, 1), Quaternion.FromEulerAngles(0, Math.random() * 6.3, 0), new Vector3(at.x + Math.sin(a) * r, y, at.z + Math.cos(a) * r), this.m);
      this.m.copyToArray(this.grainM, i * 16);
    }
    this.grain.thinInstanceBufferUpdated("matrix");
    this.grain.thinInstanceCount = 0; // grows as the handful lands (update)
    for (const b of this.birds) {
      if (b.kind !== "pigeon" || dist2D(this.flocks[b.flock].c, at) > 35) continue;
      if (this.roosting) {
        // after dusk nobody flies in: only the pigeons already close by waddle over to the grain
        if (b.state === "ground" && dist2D(b.p, at) < 7) {
          b.fed = true;
          b.target = this.grainSpot();
        }
        continue;
      }
      b.fed = true;
      if (b.state === "ground" && dist2D(b.p, at) < 7) {
        b.state = "land"; // a short flutter-hop over to the grain
        b.target = this.grainSpot();
        b.v.set(0, 1.6 + Math.random(), 0);
        b.t = 0;
      } else if (b.state === "ground") {
        b.state = "fly";
        b.t = Math.random() * 0.6; // they don't all leave at once
        b.v.set(0, 2.5, 0);
      }
    }
  }

  private endFeed() {
    this.feedAt = null;
    this.grain.thinInstanceCount = 0;
    this.birds.forEach((b, i) => {
      if (!b.fed) return;
      b.fed = false;
      // full, they clap up and go home: a few turns over the square, then down at their own spot
      // (after dusk they walk back instead)
      if (this.roosting) {
        b.target = this.groundSpot(b.flock);
        b.walkHome = true;
      } else if (b.state === "ground" || b.state === "land") {
        b.state = "fly";
        b.t = 3 + (i % 3);
        b.v.set(0, 3, 0);
      }
    });
    this.audio.flutter(0.08);
  }

  private ray = new PhysicsRaycastResult();
  private pivot = new Vector3();
  private pivotR = new Vector3();
  private from = new Vector3();
  private to = new Vector3();

  /** Height of the real floor here (kerbs, plinths, the mandir's paving), not the zone guess. */
  /** The top of whatever paving is under (x, z): kerbs, sidewalk strips and the courtyard slab are
   *  drawn a few cm above the flat collider, so the highest of the collider, the layout map and the
   *  visible surface wins (a bird must stand on the stone, not sink into it). */
  private floor(x: number, z: number) {
    let y = groundY(x, z);
    const engine = this.scene.getPhysicsEngine() as PhysicsEngineV2 | null;
    if (engine) {
      this.from.set(x, 2.5, z);
      this.to.set(x, -1, z);
      engine.raycastToRef(this.from, this.to, this.ray, { collideWith: GROUP.STATIC });
      if (this.ray.hasHit && this.ray.hitPointWorld.y < 1.2) y = Math.max(y, this.ray.hitPointWorld.y);
    }
    this.pickRay.origin.set(x, 0.6, z);
    const pk = this.scene.pickWithRay(this.pickRay, (m) => m.isEnabled() && m.isVisible && !m.skeleton && m !== this.bodyMesh && m !== this.wingL && m !== this.wingR);
    if (pk?.hit && pk.pickedPoint && pk.pickedPoint.y < 0.5) y = Math.max(y, pk.pickedPoint.y);
    return y;
  }
  private pickRay = new Ray(new Vector3(0, 0.6, 0), new Vector3(0, -1, 0), 1.2);

  /** Floor under a walking bird: measured again only after it has moved a hand's width. */
  private floorUnder(b: Bird) {
    if (b.gy === undefined || Math.abs(b.p.x - b.gx!) + Math.abs(b.p.z - b.gz!) > 0.15) {
      b.gx = b.p.x;
      b.gz = b.p.z;
      b.gy = this.floor(b.p.x, b.p.z);
    }
    return b.gy;
  }

  private groundSpot(fi: number) {
    const f = this.flocks[fi];
    const a = Math.random() * 6.3;
    const r = Math.sqrt(Math.random()) * f.r;
    const x = f.c.x + Math.sin(a) * r;
    const z = f.c.z + Math.cos(a) * r;
    return new Vector3(x, this.floor(x, z), z);
  }

  /** Scare the flock near p (radius in metres). */
  private scare(p: Vector3, radius: number, ear: Vector3) {
    let any = false;
    for (const b of this.birds) {
      if (b.kind !== "pigeon" || b.state !== "ground") continue;
      if (dist2D(b.p, p) < radius && this.roosting) {
        // after dusk they don't take off: a few quick steps out of the way
        const dx = b.p.x - p.x;
        const dz = b.p.z - p.z;
        const d = Math.hypot(dx, dz) || 1;
        b.target = new Vector3(b.p.x + (dx / d) * 0.9, b.p.y, b.p.z + (dz / d) * 0.9);
        continue;
      }
      if (dist2D(b.p, p) < radius) {
        // the whole flock goes up together
        for (const o of this.birds) {
          if (o.flock === b.flock && o.state === "ground") {
            o.state = "fly";
            o.t = 0;
            o.v.set((o.p.x - p.x) * 0.4, 3.2 + Math.random(), (o.p.z - p.z) * 0.4);
          }
        }
        any = true;
      }
    }
    if (any) this.audio.flutter(0.14 / (1 + (dist2D(p, ear) / 8) ** 2));
  }

  /** After dusk the birds keep to the ground and the perches: none of them flies. */
  private get roosting() {
    return Atmosphere.dark > 0.3;
  }

  update(dt: number, ear: Vector3, scarers: { p: Vector3; r: number }[]) {
    const roost = this.roosting;
    if (roost) {
      // dusk: anyone still in the air comes straight down to their own spot (or the grain)
      for (const b of this.birds) {
        if (b.kind === "pigeon" && b.state === "fly") {
          b.state = "land";
          b.target = b.fed && this.feedAt ? this.grainSpot() : this.groundSpot(b.flock);
        }
      }
    }
    for (const s of scarers) this.scare(s.p, s.r, ear);

    // sounds: pigeons coo when you're close; crows caw now and then
    this.cooT -= dt;
    if (this.cooT <= 0) {
      this.cooT = this.feedAt ? 1.2 + Math.random() * 2 : 5 + Math.random() * 8;
      const near = this.birds.find((b) => b.kind === "pigeon" && b.state === "ground" && Vector3.Distance(b.p, ear) < 14);
      if (near) this.audio.coo(0.05 / (1 + (Vector3.Distance(near.p, ear) / 5) ** 2));
    }
    this.cawT -= dt;
    if (this.cawT <= 0 && !roost) {
      this.cawT = 4 + Math.random() * 9;
      const crows = this.birds.filter((b) => b.kind === "crow");
      const c = crows[Math.floor(Math.random() * crows.length)];
      if (c) {
        const d = Vector3.Distance(c.p, ear);
        if (d < 45) this.audio.caw(0.07 / (1 + (d / 12) ** 2));
        c.peck = 0.8; // beak open, head bob
      }
    }

    if (this.feedAt) {
      this.feedT -= dt;
      // the handful lands over half a second, then the grains go one by one as they are pecked up
      const shown = Math.min(1, (this.feedLen - this.feedT) / 0.5) * Math.min(1, this.feedT / (this.feedLen * 0.8) + 0.08);
      this.grain.thinInstanceCount = Math.max(0, Math.round(Birds.GRAIN * shown));
      if (this.feedT <= 0) this.endFeed();
    }

    this.birds.forEach((b, i) => {
      b.t += dt;
      if (b.state === "ground") {
        // peck, hop a little, turn (at the grain: peck much more, and keep to the grain)
        const eating = b.fed && this.feedAt;
        b.peck = Math.max(0, b.peck - dt);
        // after dusk they settle: hardly a peck, and no wandering off
        const calm = roost && !eating ? 0.15 : 1;
        if (Math.random() < dt * (eating ? 2.6 : 0.9) * calm) b.peck = 0.35;
        if (Math.random() < dt * (eating ? 0.6 : 0.25) * calm && !b.walkHome) b.target = eating ? this.grainSpot() : this.groundSpot(b.flock);
        const d = dist2D(b.p, b.target);
        if (b.walkHome && d < 0.1) b.walkHome = false;
        if (d > 0.05 && d < (eating ? (roost ? 8 : 2.5) : b.walkHome ? 40 : 1.5)) {
          const want = Math.atan2(b.target.x - b.p.x, b.target.z - b.p.z);
          b.yaw += angleDiff(b.yaw, want) * Math.min(1, dt * 6);
          const step = Math.min(d, 0.35 * dt);
          b.p.x += Math.sin(b.yaw) * step;
          b.p.z += Math.cos(b.yaw) * step;
        }
        b.pitch = b.peck > 0 ? Math.sin((b.peck / 0.35) * Math.PI) * 0.55 : Math.sin(b.t * 9) * 0.03;
        b.flap = -1.35;
        b.roll = 0;
        b.p.y = this.floorUnder(b);
      } else if (b.state === "fly" || b.state === "land") {
        const f = this.flocks[b.flock];
        if (b.state === "fly" && b.fed && this.feedAt) {
          // called to the grain: fly over at roof height, glide down when close
          const dh = dist2D(b.p, this.feedAt);
          b.target.set(this.feedAt.x + Math.sin(i) * 1.5, 1.5 + Math.min(6, dh * 0.3), this.feedAt.z + Math.cos(i) * 1.5);
          if (dh < 3.2) {
            b.state = "land";
            b.target = this.grainSpot();
          }
        } else if (b.state === "fly") {
          // wheel round the square for a while, then come down
          const a = b.t * 0.55 + i;
          b.target.set(f.c.x + Math.sin(a) * 9, 7 + Math.sin(i) * 1.5, f.c.z + Math.cos(a) * 9);
          if (b.t > 7 + (i % 4)) {
            b.state = "land";
            b.target = this.groundSpot(b.flock);
          }
        }
        const to = b.target.subtract(b.p);
        const dist = to.length();
        const desired = to.scale(Math.min(5.5, dist * 1.5) / Math.max(0.01, dist));
        b.v.addInPlace(desired.subtract(b.v).scale(Math.min(1, dt * 2.2)));
        b.p.addInPlace(b.v.scale(dt));
        const hs = Math.hypot(b.v.x, b.v.z);
        if (hs > 0.2) {
          const want = Math.atan2(b.v.x, b.v.z);
          b.roll = Math.max(-0.6, Math.min(0.6, angleDiff(b.yaw, want) * 2));
          b.yaw = want;
        }
        b.pitch = -Math.atan2(b.v.y, Math.max(0.3, hs)) * 0.6;
        b.flap = Math.sin(b.t * 22) * 0.9;
        if (b.state === "land" && dist < 0.12) {
          b.state = "ground";
          b.v.setAll(0);
          b.p.copyFrom(b.target);
        }
      } else if (b.state === "perch") {
        b.peck = Math.max(0, b.peck - dt);
        if (Math.random() < dt * 0.15) b.yaw += (Math.random() - 0.5) * 1.6;
        b.pitch = b.peck > 0 ? -0.3 + Math.sin(b.peck * 20) * 0.2 : 0;
        b.flap = -1.35;
        b.roll = 0;
      } else if (roost) {
        // kites roost in the trees beyond the town after dusk: out of the sky
        b.p.set(b.target.x, -50, b.target.z);
        b.flap = 0;
      } else {
        // kites: slow circles on the thermals, wings out, banked into the turn
        const R = 18 + (i % 3) * 6;
        const a = b.t * (0.11 + (i % 2) * 0.03);
        b.p.set(b.target.x + Math.sin(a) * R, b.target.y + Math.sin(b.t * 0.2) * 2, b.target.z + Math.cos(a) * R);
        b.yaw = a + Math.PI / 2;
        b.roll = -0.35;
        b.pitch = 0;
        b.flap = 0.12 + (Math.sin(b.t * 0.7) > 0.97 ? Math.sin(b.t * 14) * 0.5 : 0);
      }

      // matrices: body, then each wing hinged at the shoulder
      this.s.setAll(b.scale);
      Quaternion.FromEulerAnglesToRef(b.pitch, b.yaw, b.roll, this.q);
      // tilt (pecking, banking) about the middle of the body, so its breast never dips into the floor
      Matrix.ComposeToRef(this.s, this.q, b.p, this.m);
      if (b.pitch !== 0 || b.roll !== 0) {
        // world = pos + R·v + (Ryaw·P − R·P), P = the body's middle (R = yaw · pitch · roll)
        this.pivot.set(Math.sin(b.yaw) * 0.02 * b.scale, 0.1 * b.scale, Math.cos(b.yaw) * 0.02 * b.scale); // Ryaw·P
        this.pivotR.set(0, 0.1 * b.scale, 0.02 * b.scale).rotateByQuaternionToRef(this.q, this.pivotR); // R·P
        this.m.addTranslationFromFloats(this.pivot.x - this.pivotR.x, this.pivot.y - this.pivotR.y, this.pivot.z - this.pivotR.z);
      }
      this.m.copyToArray(this.mb, i * 16);
      for (const [side, buf] of [
        [-1, this.mL],
        [1, this.mR],
      ] as const) {
        Matrix.RotationZToRef(side * b.flap, this.w);
        this.w.setTranslationFromFloats(side * 0.055, 0.14, 0.02);
        this.w.multiplyToRef(this.m, this.w);
        this.w.copyToArray(buf, i * 16);
      }
    });
    this.bodyMesh.thinInstanceBufferUpdated("matrix");
    this.wingL.thinInstanceBufferUpdated("matrix");
    this.wingR.thinInstanceBufferUpdated("matrix");
  }

  meshes() {
    return [this.bodyMesh, this.wingL, this.wingR, this.grain];
  }
}
const RINGX = 42;

// =====================================================================================
// The menagerie
// =====================================================================================

/** Wandering cows, street dogs and birds, all cheap enough for a phone. */
export class Animals {
  readonly cows: Cow[] = [];
  readonly dogs: Dog[] = [];
  readonly birds: Birds;

  constructor(scene: Scene, audio: AudioSynth, low: boolean, ear: () => Vector3) {
    // two cows that wander across the ring road (traffic stops for them, as it does)
    const roams: Vector3[][] = [
      [new Vector3(-43.5, 0, -12), new Vector3(-56.5, 0, -10), new Vector3(-44, 0, 4), new Vector3(-57, 0, 6)],
      [new Vector3(-12, 0, 43.5), new Vector3(-16, 0, 56.5), new Vector3(-4, 0, 57), new Vector3(2, 0, 43.8)],
    ];
    for (const [i, r] of roams.entries()) {
      if (low && i > 0) break;
      const c = new Cow(scene, r[0].clone(), Math.random() * 6.3);
      c.roam = r;
      this.cows.push(c);
    }
    // dogs, each with its own patch of footpath
    const patches: Vector3[][] = [
      [new Vector3(-5.6, 0, -62), new Vector3(-6, 0, -70), new Vector3(-5.8, 0, -82), new Vector3(5.8, 0, -66), new Vector3(5.6, 0, -90)],
      [new Vector3(-10, 0, -36), new Vector3(-4, 0, -30), new Vector3(8, 0, -34), new Vector3(12, 0, -40), new Vector3(-14, 0, -43.5)],
      [new Vector3(-30, 0, OUTER + 1.5), new Vector3(-10, 0, OUTER + 1.5), new Vector3(10, 0, OUTER + 1.5), new Vector3(25, 0, OUTER + 1.5)],
      [new Vector3(16, 0, -(OUTER + 1.5)), new Vector3(22, 0, -(OUTER + 1.5)), new Vector3(30, 0, -(OUTER + 1.5)), new Vector3(36, 0, -(OUTER + 1.5))],
    ];
    patches.forEach((p, i) => {
      if (low && i > 2) return;
      this.dogs.push(new Dog(scene, p, i, audio, ear));
    });
    this.birds = new Birds(scene, low, audio);
  }

  update(dt: number, player: Vector3, playerSpeed: number, ear: Vector3, cars: { p: Vector3; speed: number }[]) {
    for (const c of this.cows) c.update(dt);
    for (const d of this.dogs) d.update(dt, player, playerSpeed, cars);
    // while they eat the grain he gave them, Arjun can walk among them gently; running still scares them
    const r = this.birds.feeding ? (playerSpeed > 2.6 ? 3.5 : 0) : playerSpeed > 3 ? 4.5 : 2.3;
    const scarers: { p: Vector3; r: number }[] = r ? [{ p: player, r }] : [];
    for (const c of cars) if (c.speed > 2) scarers.push({ p: c.p, r: 6 });
    for (const d of this.dogs) if (d.state === "wander") scarers.push({ p: d.position, r: 1.4 });
    this.birds.update(dt, ear, scarers);
  }

  /** For traffic: things to brake for. */
  obstacles() {
    return [...this.cows.map((c) => c.position), ...this.dogs.map((d) => d.position)];
  }

  /** Shadow casters (moving). */
  meshes(): Mesh[] {
    return [...this.cows.map((c) => c.mesh), ...this.dogs.map((d) => d.mesh)];
  }
}
