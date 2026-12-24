import {
  Mesh,
  MeshBuilder,
  PhysicsBody,
  PhysicsMotionType,
  PhysicsShapeBox,
  Quaternion,
  Scene,
  TransformNode,
  Vector3,
} from "@babylonjs/core";
import { GROUP, angleDiff, dist2D, mat } from "../core/helpers";
import { skinMerge } from "../core/rigidMerge";
import { Npc } from "./Npc";

const COAT = "#d8cdb8";
const COAT_SHADE = "#c2b6a0";
const LEG_SHADE = "#a99d88";
const MUZZLE = "#3d332c";
const HOOF = "#2b231d";

type Leg = { hip: TransformNode; knee: TransformNode; front: boolean; side: number };

/**
 * Gau mata: an Indian zebu (Gir / Kankrej look) standing in the market street.
 * Built from rounded parts on a small joint hierarchy so she can breathe, chew the cud,
 * flick her ears, swish flies with her tail, look around, graze, rest a hind leg and walk.
 */
export class Cow {
  readonly root: TransformNode;
  readonly name = "Gau mata";
  fallenTimer = 0;
  /** The whole cow as one skinned mesh (one draw). */
  mesh!: Mesh;
  /** Roaming: waypoints she ambles between, pausing to graze. */
  roam: Vector3[] | null = null;
  private roamWait = 4;
  /** Seconds left of eating the grass Arjun bought. */
  happy = 0;

  private body: TransformNode;
  private neck: TransformNode;
  private head: TransformNode;
  private jaw: TransformNode;
  private earL: TransformNode;
  private earR: TransformNode;
  private tail: TransformNode[] = [];
  private legs: Leg[] = [];
  private grass: Mesh | null = null;
  private collider: Mesh;
  private t = Math.random() * 10;
  private yaw: number;
  private target: Vector3 | null = null;
  private phase = 0;
  private idleT = 0;
  private idleNext = 3;
  private idleAct = 0;
  private earFlick = [0, 0];
  private swat = 0;
  private lookYaw = 0;

  /** Set before any cow is built (Game.build): coarser meshes on Low graphics. */
  static lowDetail = false;

  constructor(private scene: Scene, pos: Vector3, yaw: number) {
    this.yaw = yaw;
    const node = (name: string, parent: TransformNode, x: number, y: number, z: number) => {
      const n = new TransformNode(name, scene);
      n.parent = parent;
      n.position.set(x, y, z);
      return n;
    };
    const part = <T extends Mesh>(m: T, parent: TransformNode, hex: string, p: [number, number, number], r?: [number, number, number], s?: [number, number, number]) => {
      m.parent = parent;
      m.position.set(...p);
      if (r) m.rotation.set(...r);
      if (s) m.scaling.set(...s);
      m.material = mat(scene, hex);
      return m;
    };
    // phones: coarser parts (about a third of the triangles; she's a soft shape either way)
    const lo = Cow.lowDetail;
    const sphere = (d: number, seg = 12) => MeshBuilder.CreateSphere("cowPart", { diameter: d, segments: lo ? Math.min(seg, 7) : seg }, scene);
    const capsule = (len: number, r: number, rTop?: number) =>
      MeshBuilder.CreateCapsule("cowPart", { height: Math.max(len, 2 * Math.max(r, rTop ?? r) + 0.01), radius: r, radiusTop: rTop ?? r, radiusBottom: r, tessellation: lo ? 8 : 12, capSubdivisions: lo ? 2 : 4 }, scene);

    this.root = new TransformNode("cow", scene);
    this.root.position.copyFrom(pos);
    Npc.obstacles.push({ p: this.root.position, r: 0.95 });
    this.root.rotation.y = yaw;
    this.body = node("cowBody", this.root, 0, 0, 0);

    // barrel, shoulders, hindquarters, belly
    // one deep, long barrel; shoulder and rump masses blend into it
    part(capsule(1.7, 0.37), this.body, COAT, [0, 1.0, -0.03], [Math.PI / 2, 0, 0], [0.8, 1.12, 1]);
    part(sphere(0.6), this.body, COAT, [0, 1.07, 0.52], undefined, [0.95, 1.05, 0.9]);
    part(sphere(0.62), this.body, COAT, [0, 1.07, -0.62], undefined, [0.98, 1.0, 0.85]);
    // the zebu hump and the hanging dewlap
    part(sphere(0.36), this.body, "#d9d0bf", [0, 1.38, 0.47], [-0.35, 0, 0], [0.8, 1.1, 1]);
    part(sphere(0.5), this.body, COAT_SHADE, [0, 0.82, 0.8], [0.25, 0, 0], [0.16, 1.25, 0.95]);
    // marigold garland and a little bell round the neck
    const g1 = MeshBuilder.CreateTorus("cowGarland", { diameter: 0.5, thickness: 0.07, tessellation: 18 }, scene);
    part(g1, this.body, "#f39c12", [0, 1.12, 0.84], [1.15, 0, 0]);
    const g2 = MeshBuilder.CreateTorus("cowGarland2", { diameter: 0.56, thickness: 0.05, tessellation: 18 }, scene);
    part(g2, this.body, "#f1c40f", [0, 1.06, 0.82], [1.1, 0, 0]);
    part(MeshBuilder.CreateCylinder("cowBell", { diameterTop: 0.05, diameterBottom: 0.09, height: 0.09, tessellation: 10 }, scene), this.body, "#c9a227", [0, 0.86, 0.98]);

    // neck -> head
    this.neck = node("cowNeck", this.body, 0, 1.18, 0.72);
    part(capsule(0.6, 0.22, 0.16), this.neck, COAT, [0, 0.04, 0.2], [-1.1, 0, 0]);
    this.head = node("cowHead", this.neck, 0, 0.2, 0.42);
    part(capsule(0.52, 0.12, 0.15), this.head, COAT, [0, -0.08, 0.14], [1.25, 0, 0], [1, 1, 0.92]); // long face
    part(sphere(0.27), this.head, COAT, [0, 0.03, 0.0], undefined, [1.05, 0.9, 0.9]); // forehead dome
    part(sphere(0.2), this.head, MUZZLE, [0, -0.22, 0.36], undefined, [1, 0.8, 0.95]); // dark muzzle
    for (const x of [-0.04, 0.04]) part(sphere(0.035, 6), this.head, "#120d0a", [x, -0.2, 0.45]); // nostrils
    this.jaw = node("cowJaw", this.head, 0, -0.27, 0.22);
    part(capsule(0.24, 0.06), this.jaw, COAT_SHADE, [0, 0, 0.06], [1.45, 0, 0]);
    for (const x of [-1, 1]) {
      part(sphere(0.06, 8), this.head, "#0b0806", [x * 0.105, -0.0, 0.12]); // dark, gentle eyes
      part(sphere(0.07, 8), this.head, COAT_SHADE, [x * 0.1, 0.03, 0.12], undefined, [1, 0.45, 1]); // lids
    }
    // long drooping Gir ears
    this.earL = node("cowEarL", this.head, -0.14, 0.02, 0.02);
    this.earR = node("cowEarR", this.head, 0.14, 0.02, 0.02);
    for (const [ear, x] of [[this.earL, -1], [this.earR, 1]] as const) {
      part(sphere(0.3, 10), ear, COAT, [x * 0.05, -0.13, 0.02], [0, 0, x * 0.35], [0.38, 1, 0.16]);
      part(sphere(0.24, 8), ear, "#d8a899", [x * 0.058, -0.12, 0.035], [0, 0, x * 0.35], [0.26, 0.85, 0.08]); // pink inner ear
    }
    // horns sweep back and up, painted at the tips as on festival days
    for (const x of [-1, 1]) {
      const base = node("cowHorn", this.head, x * 0.1, 0.12, -0.04);
      part(capsule(0.2, 0.035, 0.028), base, "#6b5741", [x * 0.05, 0.06, -0.03], [-0.5, 0, -x * 0.85]);
      part(capsule(0.17, 0.027, 0.012), base, "#e67e22", [x * 0.11, 0.17, -0.1], [-0.9, 0, -x * 0.25]);
    }
    const tilak = MeshBuilder.CreatePlane("cowTilak", { width: 0.05, height: 0.12 }, scene);
    part(tilak, this.head, "#c0392b", [0, 0.06, 0.13], [-0.35, Math.PI, 0]);
    tilak.material = mat(scene, "#c0392b", { emissive: 0.2 });

    // legs: hip / shoulder joint, knee joint, hoof
    for (const [x, z, front] of [
      [-0.2, 0.52, true],
      [0.2, 0.52, true],
      [-0.2, -0.58, false],
      [0.2, -0.58, false],
    ] as const) {
      const hip = node("cowHip", this.body, x, 0.92, z);
      part(capsule(0.5, front ? 0.12 : 0.14, 0.085), hip, COAT, [0, -0.22, 0]);
      const knee = node("cowKnee", hip, 0, -0.44, 0);
      part(capsule(0.46, 0.065, 0.055), knee, LEG_SHADE, [0, -0.2, 0]);
      part(MeshBuilder.CreateCylinder("hoof", { diameterTop: 0.1, diameterBottom: 0.12, height: 0.07, tessellation: 10 }, scene), knee, HOOF, [0, -0.445, 0.015]);
      this.legs.push({ hip, knee, front, side: x > 0 ? 1 : -1 });
    }

    // tail: three joints and a dark switch
    let parent: TransformNode = this.body;
    let p: [number, number, number] = [0, 1.25, -0.9];
    for (let i = 0; i < 3; i++) {
      const seg = node("cowTail" + i, parent, ...p);
      part(capsule(0.3, 0.025, 0.02), seg, i < 2 ? COAT : "#9a8f7c", [0, -0.14, 0]);
      this.tail.push(seg);
      parent = seg;
      p = [0, -0.28, 0];
    }
    part(sphere(0.12, 8), this.tail[2], "#2e2620", [0, -0.32, 0], undefined, [0.55, 1.4, 0.55]);
    // ~45 parts -> one skinned mesh: the joints above still animate her
    this.mesh = skinMerge(scene, this.root);

    // kinematic collider so the car bumps into her (follows her when she moves)
    this.collider = MeshBuilder.CreateBox("cowCol", { width: 0.8, height: 1.5, depth: 2.2 }, scene);
    this.collider.isVisible = false;
    this.collider.metadata = { npc: this };
    this.collider.rotationQuaternion = Quaternion.Identity();
    const body = new PhysicsBody(this.collider, PhysicsMotionType.ANIMATED, false, scene);
    const shape = new PhysicsShapeBox(Vector3.Zero(), Quaternion.Identity(), new Vector3(0.8, 1.5, 2.2), scene);
    shape.filterMembershipMask = GROUP.NPC;
    body.shape = shape;
    body.disablePreStep = false;
    this.syncCollider();
  }

  get position() {
    return this.root.position;
  }

  knockDown() {
    this.fallenTimer = 2;
  }

  say(_t: string) {
    /* cows don't talk */
  }

  /** Arjun bought grass: a fresh green pile appears at her mouth and she eats. */
  feed(seconds = 9) {
    this.happy = seconds;
    this.grass?.dispose();
    const pile = MeshBuilder.CreateSphere("grassPile", { diameter: 0.5, segments: 6 }, this.scene);
    pile.scaling.set(1, 0.35, 0.8);
    pile.material = mat(this.scene, "#5d8a2a");
    const fwd = new Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    pile.position.copyFrom(this.position).addInPlace(fwd.scale(1.15)).addInPlaceFromFloats(0, 0.07, 0);
    for (let i = 0; i < 9; i++) {
      const blade = MeshBuilder.CreateCylinder("grassBlade", { diameterTop: 0, diameterBottom: 0.03, height: 0.3, tessellation: 3 }, this.scene);
      blade.parent = pile;
      blade.position.set((Math.random() - 0.5) * 0.7, 0.4, (Math.random() - 0.5) * 0.7);
      blade.rotation.set((Math.random() - 0.5) * 0.9, 0, (Math.random() - 0.5) * 0.9);
      blade.scaling.y = 2.6;
      blade.material = mat(this.scene, i % 2 ? "#6fa035" : "#4e7f22");
    }
    this.grass = pile;
  }

  /** Walk to a point (and stop there); null: stand. */
  goTo(p: Vector3 | null) {
    this.target = p ? new Vector3(p.x, this.position.y, p.z) : null;
  }

  /** Reached the last goTo (or never sent anywhere). */
  get arrived() {
    return this.target === null;
  }

  /** Turn to face a point (eases round). */
  faceTo(p: Vector3) {
    this.faceYaw = Math.atan2(p.x - this.position.x, p.z - this.position.z);
  }

  /** Head stretched forward and down to something at a cart's height (the sabzi-wala's greens). */
  nibble = false;
  private faceYaw: number | null = null;
  private reach = 0;

  /** Shooed away: she ambles off the road to the side. */
  shoo() {
    const side = new Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    this.target = this.position.add(side.scale(3.5)).add(new Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)).scale(1.5));
  }

  private syncCollider() {
    const p = this.root.position;
    this.collider.position.set(p.x, p.y + 0.75, p.z);
    Quaternion.RotationAxisToRef(Vector3.Up(), this.yaw, this.collider.rotationQuaternion!);
  }

  update(dt: number) {
    this.t += dt;
    const t = this.t;
    let speed = 0;

    // roaming between waypoints, with long pauses (grazing, chewing, staring at traffic)
    if (this.roam && !this.target && this.happy <= 0) {
      this.roamWait -= dt;
      if (this.roamWait <= 0) {
        this.target = this.roam[Math.floor(Math.random() * this.roam.length)].clone();
        this.roamWait = 8 + Math.random() * 14;
      }
    }
    // walking (after being shooed, or roaming)
    if (this.target) {
      const d = dist2D(this.position, this.target);
      if (d < 0.15) this.target = null;
      else {
        const want = Math.atan2(this.target.x - this.position.x, this.target.z - this.position.z);
        this.yaw += angleDiff(this.yaw, want) * Math.min(1, dt * 1.8);
        speed = Math.abs(angleDiff(this.yaw, want)) < 0.6 ? 0.8 : 0.3;
        this.position.x += Math.sin(this.yaw) * speed * dt;
        this.position.z += Math.cos(this.yaw) * speed * dt;
      }
      this.root.rotation.y = this.yaw;
      this.syncCollider();
    } else if (this.faceYaw !== null) {
      const d = angleDiff(this.yaw, this.faceYaw);
      this.yaw += Math.sign(d) * Math.min(Math.abs(d), dt * 1.2);
      if (Math.abs(d) < 0.02) this.faceYaw = null;
      this.root.rotation.y = this.yaw;
      this.syncCollider();
    }
    if (this.target) this.faceYaw = null;
    const eating = this.happy > 0;
    if (eating) {
      this.happy -= dt;
      if (this.grass) {
        const k = Math.max(0.05, this.happy / 9);
        this.grass.scaling.set(k, 0.35 * k, 0.8 * k);
        if (this.happy <= 0) {
          this.grass.dispose();
          this.grass = null;
        }
      }
    }

    // pick a new idle action every few seconds
    this.idleT += dt;
    if (this.idleT > this.idleNext) {
      this.idleT = 0;
      this.idleNext = 4 + Math.random() * 5;
      this.idleAct = Math.floor(Math.random() * 4); // 0 chew & look, 1 sniff the ground, 2 look around, 3 rest a hind leg
      if (Math.random() < 0.6) this.earFlick[Math.random() < 0.5 ? 0 : 1] = 0.5;
      if (Math.random() < 0.5) this.swat = 0.9;
    }
    const k = Math.sin(Math.PI * Math.min(1, this.idleT / 3.5)) ** 2;

    // breathing
    const br = Math.sin(t * 1.4);
    this.body.scaling.set(1 + br * 0.008, 1 + br * 0.012, 1);

    // head & neck
    let neckX = -0.05 + Math.sin(t * 0.6) * 0.04;
    let headY = Math.sin(t * 0.35) * 0.15;
    const me = Npc.player;
    if (me && dist2D(this.position, me) < 6 && !eating && !this.target) {
      const rel = angleDiff(this.yaw, Math.atan2(me.x - this.position.x, me.z - this.position.z));
      this.lookYaw += (Math.max(-0.9, Math.min(0.9, rel)) - this.lookYaw) * Math.min(1, dt * 2);
    } else this.lookYaw += (0 - this.lookYaw) * Math.min(1, dt * 1.5);
    headY += this.lookYaw;
    if (eating) {
      neckX = 1.2 + Math.sin(t * 2.2) * 0.05; // head down in the grass
      headY = Math.sin(t * 0.8) * 0.12;
    } else if (!this.target) {
      if (this.idleAct === 1) neckX += 0.85 * k; // sniffs / grazes the ground
      if (this.idleAct === 2) headY += Math.sin(this.idleT * 1.8) * 0.5 * k;
    }
    // reaching for the greens on a cart: the neck out and down a little, the head working at them
    this.reach += ((this.nibble && !eating ? 1 : 0) - this.reach) * Math.min(1, dt * 2.5);
    if (this.reach > 0.01) {
      neckX += this.reach * (0.5 + Math.sin(t * 3.1) * 0.06);
      headY *= 1 - this.reach * 0.8;
    }
    this.neck.rotation.set(neckX, headY * 0.5, 0);
    this.head.rotation.set(eating ? 0.25 : 0.05, headY * 0.5, Math.sin(t * 0.5) * 0.04);
    // chewing: the jaw grinds sideways and up-down (cud while idle, grass when fed)
    const chew = eating ? 7 : 3.2;
    this.jaw.rotation.set(0.06 + Math.abs(Math.sin(t * chew)) * 0.12, Math.sin(t * chew) * 0.08, 0);

    // ears hang and twitch; flicks come at random
    for (let i = 0; i < 2; i++) this.earFlick[i] = Math.max(0, this.earFlick[i] - dt);
    const fl = (i: number) => (this.earFlick[i] > 0 ? Math.sin(this.earFlick[i] * 40) * 0.35 : 0);
    this.earL.rotation.set(0.1 + Math.sin(t * 1.1) * 0.03, 0, -0.15 + fl(0));
    this.earR.rotation.set(0.1 + Math.sin(t * 1.3 + 1) * 0.03, 0, 0.15 - fl(1));

    // tail: lazy sway with a delay down the joints, a hard swat at flies now and then
    this.swat = Math.max(0, this.swat - dt);
    const sw = this.swat > 0 ? Math.sin(this.swat * 12) * 0.6 : 0;
    this.tail.forEach((seg, i) => {
      seg.rotation.set(i === 0 ? 0.25 : 0.05, 0, Math.sin(t * 1.6 - i * 0.7) * (0.12 + i * 0.06) + sw * (0.5 + i * 0.3));
    });

    // legs: walk cycle, or a resting hind leg
    if (speed > 0) this.phase += dt * speed * 5.5;
    for (const L of this.legs) {
      const off = (L.front ? 0 : Math.PI) + (L.side > 0 ? Math.PI / 2 : 0);
      if (speed > 0) {
        const s = Math.sin(this.phase + off);
        L.hip.rotation.x = s * 0.35;
        L.knee.rotation.x = (L.front ? -1 : 1) * Math.max(0, Math.cos(this.phase + off)) * 0.45;
      } else {
        const rest = !L.front && L.side > 0 && this.idleAct === 3 ? k : 0;
        L.hip.rotation.x += (0.05 * rest - L.hip.rotation.x) * Math.min(1, dt * 6);
        L.knee.rotation.x += (0.35 * rest - L.knee.rotation.x) * Math.min(1, dt * 6);
      }
    }
    // a resting leg drops the hip a little
    this.body.rotation.z = !this.target && this.idleAct === 3 ? -0.025 * k : 0;
    this.body.position.y = !this.target && this.idleAct === 3 ? -0.012 * k : speed > 0 ? Math.abs(Math.sin(this.phase)) * 0.02 : 0;

    if (this.fallenTimer > 0) {
      this.fallenTimer -= dt;
      this.root.rotation.z = Math.sin(t * 20) * 0.04;
    } else this.root.rotation.z = 0;
  }
}
