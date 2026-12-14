import { SkinnedBody, type FacePose, type PersonRig } from "./SkinnedBody";
import { Wind } from "../world/Wind";
import { adminSettings } from "../admin/settings";
import { AbstractMesh, Bone, BoundingInfo, Color3, Matrix, Mesh, MeshBuilder, type Node, Quaternion, Scene, Skeleton, StandardMaterial, TransformNode, Vector3, VertexBuffer } from "@babylonjs/core";

/**
 * Procedural low-poly person: a jointed skeleton of TransformNodes (hips, spine, head, shoulders,
 * elbows, thighs, knees) with rounded capsule body parts and a proper face. All parts are merged
 * into ONE vertex-coloured mesh skinned to a small skeleton whose bones follow the joints, so a
 * person costs a single draw call (plus one in the shadow map).
 * Stand-in until the Blender GLB characters arrive (M5). Faces +Z. Root pivot is at the feet.
 */
export const SKIN = {
  wheatish: "#c68a5a",
  medium: "#a8693f",
  brown: "#8a5532",
  deep: "#6b3f24",
};

export interface FaceShape {
  w: number; jaw: number; chin: number; nose: number; noseTip: number;
  eye: number; eyeGap: number; brow: number; ear: number; cheek: number; lip: number; neck: number;
}

/** Everyone's relaxed open hand, tuned by eye on Arjun with the ?hands panel against a standing
 *  reference photo: fingers long and side by side (curl c, spread fs), the hand turned (wt) so the
 *  palm faces the thigh with the thumb forward. Used wherever a hand just hangs or moves loosely. */
export const REST_HAND = adminSettings().hands; // the admin page (admin.html) can change it
/** The hand that holds someone else's (Arjun's right round Dadi's), also set from the admin page. */
export const HOLD_HAND = adminSettings().grip;
/** The hand on a run (a loose fist), blended in as a walk turns into a run; the admin studio tunes it. */
export const RUN_HAND = adminSettings().run;
/** The running hand behind the body and on the downswing: softly curled (never stretched open), the
 *  wrist turned so the back of the hand shows from the side, as in a run-cycle hand breakdown. */
const RUN_LOOSE = { c: 0.4, t: 0.5, fs: -0.98, wf: 0.15, wt: 0.3 };

/** A skin tone anywhere between the lightest and the deepest Indian tones (t 0..1). */
export function skinTone(t: number, warm = 0): string {
  const a = [0xd8, 0xa2, 0x74];
  const m = [0xa8, 0x69, 0x3f];
  const b = [0x58, 0x33, 0x1d];
  const c = t < 0.5 ? a.map((v, i) => v + (m[i] - v) * t * 2) : m.map((v, i) => v + (b[i] - v) * (t - 0.5) * 2);
  c[0] += warm * 10;
  c[2] -= warm * 6;
  return "#" + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("");
}

export interface PersonSpec {
  /** A baked Blender body to wear over this rig (game/public/assets/characters/<glb>.glb). */
  glb?: string;
  name: string;
  skin: string;
  top: string;
  /** Bare chest (priest, sadhu). */
  bareChest?: boolean;
  lower: string;
  lowerStyle: "pants" | "dhoti" | "saree" | "robe" | "shorts";
  hair: "short" | "shikha" | "jata" | "bun" | "long" | "bald";
  hairColour: string;
  beard?: string;
  /** "stubble" keeps a short jaw beard; "long" hangs onto the chest. Default: full short beard. */
  beardStyle?: "stubble" | "full" | "long" | "moustache";
  /** Face proportions (1 = average): makes every townsperson look like a different person. */
  face?: Partial<FaceShape>;
  /** 0..1: a paunch under the shirt. */
  belly?: number;
  height?: number;
  build?: number;
  female?: boolean;
  /** Length of a kurta / kurti below the waist, in metres. */
  topLength?: number;
  /** Forward stoop of an elderly person, in radians. */
  stoop?: number;
  extras?: (
    | "tilak" | "tripundra" | "bindi" | "janeu" | "mala" | "shawl" | "pallu" | "stick" | "glasses" | "kalava" | "gamcha"
    | "schoolbag" | "backpack" | "briefcase" | "tie" | "sunhat" | "camera" | "sack" | "plaits" | "cap"
  )[];
  accent?: string;
}

/** Aarti circles: [shoulder pitch at the circle's centre (more negative = higher), size]. */
const AARTI_ORDER: [number, number][] = [
  [-0.5, 0.75], [-0.5, 0.75], [-0.5, 0.75], [-0.5, 0.75], // feet
  [-0.85, 0.75], [-0.85, 0.75], // navel
  [-1.2, 0.7], // face
  [-0.85, 1.7], [-0.85, 1.7], [-0.85, 1.7], [-0.85, 1.7], // the whole form
];

export type Antic = "hum" | "squat" | "meditate" | "armCircles" | "sideBend" | "toeTouch" | "twist" | "neckRoll" | "stretch" | "kneeLift" | "garba";
/** Who sits doing what while seated cross-legged (pose "sit"): the sadhu under the peepal, the poor
 *  man by the mandir gate. Each move: its length range in seconds. */
export type SitIdle = "sadhu" | "poor";
const SIT_MOVES: Record<SitIdle, [string, number, number][]> = {
  sadhu: [["jap", 8, 14], ["bless", 3, 4], ["beard", 3, 4.5], ["dhyana", 8, 12], ["look", 4, 6], ["shoulders", 2.5, 3]],
  poor: [["beg", 3, 5], ["namaste", 2.5, 3.5], ["scratch", 2, 3], ["rubKnee", 3, 4], ["bowl", 2.5, 3.5], ["cough", 1.8, 2.4], ["look", 4, 6], ["wipe", 2, 3]],
};

/** A passing look on the face (`PersonModel.express`). */
export type Expression = "happy" | "sad" | "surprised" | "angry" | "pain";
const EXPRESSIONS: Record<Expression, Partial<FacePose>> = {
  happy: { smile: 0.8, brow: 0.25, lidL: 0.15, lidR: 0.15 },
  sad: { smile: -0.5, browIn: -0.75, brow: 0.1, lidL: 0.3, lidR: 0.3 },
  surprised: { brow: 1, lidL: -0.25, lidR: -0.25, jaw: 0.35, smile: 0 },
  angry: { browIn: 0.9, brow: -0.5, smile: -0.35, lidL: 0.2, lidR: 0.2 },
  pain: { browIn: 0.8, brow: -0.2, lidL: 0.65, lidR: 0.65, smile: -0.45, jaw: 0.25 },
};
const FACE_KEYS: (keyof FacePose)[] = ["lidL", "lidR", "jaw", "smile", "brow", "browIn"];

export const ANTIC_LEN: Record<Antic, number> = {
  hum: 11, squat: 13, meditate: 16, armCircles: 6, sideBend: 7, toeTouch: 5.5, twist: 6, neckRoll: 6.5, stretch: 4.5, kneeLift: 6, garba: 9,
};
/** Antics that come by themselves when he stands still; meditation and squats only on request
 *  (the meditation brings its tanpura drone, and both read as odd when nobody asked). */
// (garba is left out for now: its steps and claps need more work)
/** How long each idle gesture lasts: weight shift, hands clasped, looking round, hand to the neck. */
const IDLE_LEN = [5, 7, 5, 6.5];
const ANTICS: Antic[] = (Object.keys(ANTIC_LEN) as Antic[]).filter((a) => a !== "meditate" && a !== "squat" && a !== "garba");

export type Pose = "none" | "pranam" | "clap" | "dandavat" | "bless" | "aarti" | "sit" | "talk" | "wave" | "give" | "fallen" | "shoes" | "bench" | "push" | "call";

/** Joint angles of one frame. Angles in radians, hy/hz in metres. */
interface J {
  hy: number; // hip height above the feet
  hz: number; // hip forward offset
  hx: number; // whole-body pitch about the hips (+ = forward)
  sp: number; // spine bow (+ = forward)
  // the stride through the trunk: pelvis turn and tilt, and the chest turning and leaning back the
  // other way above it (walking and running; 0 standing)
  py: number; pr: number; tw: number; sz: number;
  hd: number; // head nod (+ = down)
  hdy: number; // head turn
  sLx: number; sLy: number; sLz: number; eL: number; eLz: number;
  sRx: number; sRy: number; sRz: number; eR: number; eRz: number;
  tLx: number; tLy: number; kL: number; kLz: number;
  tRx: number; tRy: number; kR: number; kRz: number;
  skirt: number; // skirt vertical scale (squashed when sitting)
  aL: number; aR: number; // ankle pitch (heel-toe roll; + = toes down)
  // hands (worn Blender bodies): finger curl (0 relaxed-open .. 1 fist, < 0 straight), thumb curl,
  // index finger straightened out of the curl (pointing), wrist flex (+ toward the palm),
  // wrist deviation (+ toward the thumb), forearm twist (+ palm turns up / forward)
  cL: number; cR: number; tL: number; tR: number; iL: number; iR: number;
  // finger spread from the Blender rest hand, which is already splayed: -1 fingers closed together,
  // 0 as modelled, 1 fanned wide (the thumb swings out with it)
  fsL: number; fsR: number;
  wfL: number; wfR: number; wdL: number; wdR: number; wtL: number; wtR: number;
  toeL: number; toeR: number; // toes bent up at the ball of the foot (push-off)
}
const KEYS = Object.keys({
  hy: 0, hz: 0, hx: 0, sp: 0, py: 0, pr: 0, tw: 0, sz: 0, hd: 0, hdy: 0,
  sLx: 0, sLy: 0, sLz: 0, eL: 0, eLz: 0, sRx: 0, sRy: 0, sRz: 0, eR: 0, eRz: 0,
  tLx: 0, tLy: 0, kL: 0, kLz: 0, tRx: 0, tRy: 0, kR: 0, kRz: 0, skirt: 0, aL: 0, aR: 0,
  cL: 0, cR: 0, tL: 0, tR: 0, iL: 0, iR: 0, fsL: 0, fsR: 0, wfL: 0, wfR: 0, wdL: 0, wdR: 0, wtL: 0, wtR: 0, toeL: 0, toeR: 0,
} satisfies J) as (keyof J)[];
/** Joint angles of one frame (the model studio reads and overrides them). */
export type Joints = J;
export const JOINT_KEYS: readonly (keyof J)[] = KEYS;

/** Sashtang dandavat pranam timeline, in seconds. */
const DANDAVAT_LEN = 6.2;

let sharedMat: StandardMaterial | null = null;
function personMat(scene: Scene) {
  if (sharedMat && sharedMat.getScene() === scene) return sharedMat;
  sharedMat = new StandardMaterial("personMat", scene);
  sharedMat.diffuseColor = Color3.White();
  sharedMat.specularColor = new Color3(0.07, 0.07, 0.07);
  sharedMat.specularPower = 24;
  return sharedMat;
}

function shade(hex: string, f: number) {
  const c = Color3.FromHexString(hex);
  return new Color3(Math.min(1, c.r * f), Math.min(1, c.g * f), Math.min(1, c.b * f)).toHexString();
}

/** Collects primitive parts per joint, then merges each joint's parts into one vertex-coloured mesh. */
class PartBuilder {
  private groups = new Map<TransformNode, Mesh[]>();
  constructor(private scene: Scene) {}

  add(node: TransformNode, m: Mesh, hex: string, pos?: [number, number, number], rot?: [number, number, number], scl?: [number, number, number]) {
    if (pos) m.position.set(...pos);
    if (rot) m.rotation.set(...rot);
    if (scl) m.scaling.set(...scl);
    const c = Color3.FromHexString(hex);
    const n = m.getTotalVertices();
    const cols = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) cols.set([c.r, c.g, c.b, 1], i * 4);
    m.setVerticesData(VertexBuffer.ColorKind, cols);
    let g = this.groups.get(node);
    if (!g) this.groups.set(node, (g = []));
    g.push(m);
    return m;
  }

  capsule(node: TransformNode, hex: string, len: number, r: number, pos: [number, number, number], rot?: [number, number, number], scl?: [number, number, number], rTop?: number) {
    const m = MeshBuilder.CreateCapsule(
      "p",
      { height: Math.max(len, 2 * Math.max(r, rTop ?? r) + 0.001), radius: r, radiusTop: rTop ?? r, radiusBottom: r, tessellation: 9, subdivisions: 1, capSubdivisions: 3 },
      this.scene,
    );
    return this.add(node, m, hex, pos, rot, scl);
  }
  sphere(node: TransformNode, hex: string, d: number, pos: [number, number, number], scl?: [number, number, number], slice?: number, rot?: [number, number, number]) {
    return this.add(node, MeshBuilder.CreateSphere("p", { diameter: d, segments: 7, slice }, this.scene), hex, pos, rot, scl);
  }
  box(node: TransformNode, hex: string, w: number, h: number, d: number, pos: [number, number, number], rot?: [number, number, number]) {
    return this.add(node, MeshBuilder.CreateBox("p", { width: w, height: h, depth: d }, this.scene), hex, pos, rot);
  }
  cone(node: TransformNode, hex: string, h: number, dTop: number, dBottom: number, pos: [number, number, number], scl?: [number, number, number], tess = 10) {
    return this.add(node, MeshBuilder.CreateCylinder("p", { height: h, diameterTop: dTop, diameterBottom: dBottom, tessellation: tess }, this.scene), hex, pos, undefined, scl);
  }
  /**
   * Part of a cone (an open, double-sided shell): `centre` is the direction it faces in the
   * x-z plane (0 = +x, PI/2 = front, PI = -x, -PI/2 = back), `arc` the fraction of a full turn.
   */
  panel(node: TransformNode, hex: string, h: number, dTop: number, dBottom: number, pos: [number, number, number], scl: [number, number, number] | undefined, centre: number, arc: number, tess = 12) {
    const m = MeshBuilder.CreateCylinder("p", { height: h, diameterTop: dTop, diameterBottom: dBottom, tessellation: tess, arc, enclose: false, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
    // turn the arc to face `centre` before any scaling, so elliptical skirts keep their shape
    m.bakeTransformIntoVertices(Matrix.RotationY(arc * Math.PI - centre));
    return this.add(node, m, hex, pos, undefined, scl);
  }
  torus(node: TransformNode, hex: string, d: number, t: number, pos: [number, number, number], rot?: [number, number, number], scl?: [number, number, number]) {
    return this.add(node, MeshBuilder.CreateTorus("p", { diameter: d, thickness: t, tessellation: 14 }, this.scene), hex, pos, rot, scl);
  }

  finish(owner: PersonModel) {
    const root = owner.root;
    const rootInv = root.computeWorldMatrix(true).clone().invert();
    // one bone per joint node, parents before children; each bone follows its node every frame
    const nodes = root.getDescendants(false, (n) => n instanceof TransformNode && !(n instanceof AbstractMesh)) as TransformNode[];
    const skel = new Skeleton(`${root.name}_skel`, `${root.name}_skel`, this.scene);
    const boneOf = new Map<TransformNode, Bone>();
    const rel = (n: TransformNode) => n.computeWorldMatrix(true).multiply(rootInv);
    for (const n of nodes) {
      const parentNode = n.parent as TransformNode;
      const parentBone = boneOf.get(parentNode) ?? null;
      const local = parentBone ? rel(n).multiply(rel(parentNode).clone().invert()) : rel(n);
      const b = new Bone(n.name, skel, parentBone, local);
      b.linkTransformNode(n);
      boneOf.set(n, b);
    }
    // bake each joint's parts into the body's rest space, rigidly weighted to that joint's bone
    const parts: Mesh[] = [];
    for (const [node, meshes] of this.groups) {
      const merged = Mesh.MergeMeshes(meshes, true, true);
      if (!merged) continue;
      merged.bakeTransformIntoVertices(rel(node));
      const n = merged.getTotalVertices();
      const idx = new Float32Array(n * 4);
      const w = new Float32Array(n * 4);
      const bi = skel.bones.indexOf(boneOf.get(node)!);
      for (let i = 0; i < n; i++) {
        idx[i * 4] = bi;
        w[i * 4] = 1;
      }
      merged.setVerticesData(VertexBuffer.MatricesIndicesKind, idx, false, 4);
      merged.setVerticesData(VertexBuffer.MatricesWeightsKind, w, false, 4);
      parts.push(merged);
    }
    this.groups.clear();
    const body = Mesh.MergeMeshes(parts, true, true)!;
    body.name = `${root.name}_body`;
    body.parent = root;
    body.material = personMat(this.scene);
    body.skeleton = skel;
    body.numBoneInfluencers = 1;
    body.metadata = { person: owner };
    // poses (lying in dandavat, sitting) move far from the rest pose: a fixed, generous box for culling
    body.setBoundingInfo(new BoundingInfo(new Vector3(-1.3, -0.3, -1.4), new Vector3(1.3, 2.3, 1.4)));
    owner.body = body;
  }
}

export class PersonModel {
  readonly root: TransformNode;
  readonly height: number;
  /** The whole person as one skinned mesh. */
  body!: Mesh;
  pose: Pose = "none";
  /** 0..1 breath while seated in dhyana (chest rises, shoulders lift); -1 = normal breathing. */
  breath = -1;
  /** Holding someone's hand: -1 = with the left hand (they are on our left), 1 = right, 0 = no. */
  holdHand = 0;
  /** True while this person is speaking a dialogue line: the mouth moves. */
  talking = false;
  /** The face at rest for this person: a little smile, or a worried brow (poor man), etc. */
  mood: Partial<FacePose> = { smile: 0.05 + Math.random() * 0.2 };
  /** The admin page: hold this face (only the keys given). */
  faceTune: Partial<FacePose> | null = null;
  /** The face now (smoothed), handed to the skinned body. */
  readonly face: FacePose = { lidL: 0.05, lidR: 0.05, jaw: 0, smile: 0, brow: 0, browIn: 0 };
  private expr: { kind: Expression; t: number; len: number } | null = null;
  private blinkIn = 1 + Math.random() * 4;
  private blinkT = -1;
  /** Walk or run on the spot at this speed (m/s) whatever the body really does (admin page). */
  forceSpeed: number | null = null;
  /** Seated idle moves (only in pose "sit"): set for the sadhu and the poor man. */
  sitIdle: SitIdle | null = null;
  private sitAct: { kind: string; t: number; len: number } | null = null;
  private sitWait = 2 + Math.random() * 4;
  private sitLast = "";
  private sitPhase = Math.random() * 10;
  /** Each person claps a little off the others' beat. */
  private clapPhase = Math.random() * 0.6;
  /** The Blender body, once loaded (the blocky stand-in body is hidden then). */
  skin: SkinnedBody | null = null;
  /** Idle antics (the player): after standing still a while he hums, squats desi-style,
   *  sits in meditation, warms up... Any movement ends it at once. */
  antics = false;
  /** Sound cues from the antics ("hum", "hum-end", "clap", "om", "om-end"). */
  onAntic: ((cue: string) => void) | null = null;
  private stillT = 0;
  private antic: { kind: Antic; t: number; len: number; cues: number } | null = null;
  private lastAntic: Antic | null = null;
  /** Carries something in the right hand (briefcase, walking stick): that hand grips. */
  private grip = false;
  /** Walks with a stick (Dadi): sitting, both hands rest on top of it. */
  private stick = false;
  /** Extra outward shoulder roll for the worn body's garment (see ARM_OUT). */
  private armOut = 0;
  /** This body's pranam-hands correction (NAMASTE_FIX). */
  private namasteFix: NamasteFix = {};
  /** Hand-held props that the Blender body lacks (Dadi's stick), shown with it. */
  private props: Mesh[] = [];

  private hips: TransformNode;
  private skirtNode: TransformNode;
  /** Cloth that hangs and sways: pallu / angavastram back fall, angavastram front fall, front pleats. */
  private clothBack: TransformNode;
  private clothFront: TransformNode;
  private pleats: TransformNode;
  /** Leg-driven cloth panels: skirt / saree / dhoti halves and the kurta's front and back. */
  private skL: TransformNode | null = null;
  private skR: TransformNode | null = null;
  private hemF: TransformNode | null = null;
  private hemB: TransformNode | null = null;
  private skF: TransformNode | null = null;
  private skB: TransformNode | null = null;
  private spine: TransformNode;
  private head: TransformNode;
  private mouth: TransformNode;
  private shL: TransformNode;
  private shR: TransformNode;
  private elL: TransformNode;
  private elR: TransformNode;
  /** Centre of each palm: attach things held in the hands (aarti thali, bell). */
  palmL!: TransformNode;
  palmR!: TransformNode;
  private thL: TransformNode;
  private anL!: TransformNode;
  private anR!: TransformNode;
  /** Shoes and bare feet on each ankle: one of the two is shown (scaled to zero otherwise). */
  private shoeNodes: TransformNode[] = [];
  private bareNodes: TransformNode[] = [];
  private shoesOn = true;
  private shoeDone: (() => void) | null = null;
  private shoeOff = false;
  private shoeFlip = [false, false];
  private thR: TransformNode;
  private knL: TransformNode;
  private knR: TransformNode;

  private j: J;
  private phase = 0;
  private poseT = 0;
  private t = Math.random() * 10;
  private hipY: number;
  /** Head turn (radians, relative to the body) the person wants to look at; set by Npc each frame. */
  look = 0;
  private lookS = 0;
  private idleT = 0;
  private idleNext = 2 + Math.random() * 4;
  private idleGesture = -1;
  private idleKind: "plain" | "priest" | "elder";
  private s: number;
  private poseDone: (() => void) | null = null;

  constructor(scene: Scene, readonly spec: PersonSpec) {
    const H = spec.height ?? (spec.female ? 1.56 : 1.7);
    const B = spec.build ?? 1;
    const s = H / 1.7;
    this.s = s;
    this.height = H;
    const fem = !!spec.female;
    const shoulderW = (fem ? 0.17 : 0.2) * B;
    const hipW = (fem ? 1.12 : 1) * B;

    const ankle = 0.07 * s;
    const shin = 0.42 * s;
    const thigh = 0.42 * s;
    const hipY = ankle + shin + thigh;
    this.hipY = hipY;
    const ex0 = spec.extras ?? [];
    this.idleKind = ex0.includes("stick") ? "elder" : ex0.includes("janeu") ? "priest" : "plain";
    this.grip = ex0.includes("briefcase") || ex0.includes("stick");
    this.stick = ex0.includes("stick");
    const torsoLen = 0.45 * s;
    const upperArm = 0.29 * s;
    const foreArm = 0.25 * s;

    const node = (name: string, parent: TransformNode | null, x = 0, y = 0, z = 0) => {
      const n = new TransformNode(`${spec.name}_${name}`, scene);
      if (parent) n.parent = parent;
      n.position.set(x, y, z);
      return n;
    };
    this.root = node("root", null);
    this.root.name = spec.name;
    this.hips = node("hips", this.root, 0, hipY, 0);
    this.skirtNode = node("skirt", this.hips, 0, 0.06, 0);
    this.spine = node("spine", this.hips, 0, 0.06, 0);
    this.clothBack = node("clothBack", this.spine, 0, torsoLen, -0.1);
    this.clothFront = node("clothFront", this.spine, -shoulderW * 0.78, torsoLen + 0.02, 0.095);
    this.pleats = node("pleats", this.hips, 0.03, 0.05, 0.17);
    this.head = node("head", this.spine, 0, torsoLen + 0.05 * s, 0);
    this.mouth = node("mouth", this.head, 0, 0.083 * s, 0.103 * s);
    this.shL = node("shL", this.spine, -shoulderW, torsoLen - 0.04, 0);
    this.shR = node("shR", this.spine, shoulderW, torsoLen - 0.04, 0);
    this.elL = node("elL", this.shL, 0, -upperArm, 0);
    this.elR = node("elR", this.shR, 0, -upperArm, 0);
    this.palmL = node("palmL", this.elL, 0, -foreArm - 0.07 * s, 0.01);
    this.palmR = node("palmR", this.elR, 0, -foreArm - 0.07 * s, 0.01);
    this.thL = node("thL", this.hips, -0.095 * hipW, -0.02, 0);
    this.thR = node("thR", this.hips, 0.095 * hipW, -0.02, 0);
    this.knL = node("knL", this.thL, 0, -thigh, 0);
    this.knR = node("knR", this.thR, 0, -thigh, 0);
    this.anL = node("anL", this.knL, 0, -shin, 0);
    this.anR = node("anR", this.knR, 0, -shin, 0);

    const P = new PartBuilder(scene);
    const skin = spec.skin;
    const lip = shade(skin, 0.72);
    const topCol = spec.bareChest ? skin : spec.top;
    const ex = spec.extras ?? [];
    // shorts: trousers to the knee (tourists), bare shins, shoes
    const shorts = spec.lowerStyle === "shorts";
    const pants = spec.lowerStyle === "pants" || shorts;
    const skirted = spec.lowerStyle === "saree" || spec.lowerStyle === "robe";

    // ---------------------------------------------------------------- legs
    for (const [th, kn, side] of [
      [this.thL, this.knL, -1],
      [this.thR, this.knR, 1],
    ] as const) {
      // under a saree or robe the legs are the petticoat / under-robe, never bare
      const under = skirted ? shade(spec.lower, 0.7) : skin;
      const thighCol = pants || spec.lowerStyle === "dhoti" ? spec.lower : under;
      const thighR = spec.lowerStyle === "dhoti" ? 0.095 : pants ? 0.078 : 0.07;
      P.capsule(th, thighCol, thigh + 0.06, thighR * B, [0, -thigh / 2, 0], undefined, undefined, thighR * B * 1.08);
      if (spec.lowerStyle === "dhoti") {
        // loose dhoti over the upper shin, bare ankle, saffron border
        P.capsule(kn, spec.lower, shin * 0.72, 0.082, [0, -shin * 0.33, 0]);
        P.capsule(kn, skin, shin * 0.5, 0.045, [0, -shin * 0.78, 0]);
        P.cone(kn, spec.accent ?? shade(spec.lower, 0.8), 0.05, 0.17, 0.17, [0, -shin * 0.68, 0]);
      } else {
        if (shorts) {
          P.capsule(kn, spec.lower, 0.1, 0.075, [0, -0.02, 0]);
          P.capsule(kn, skin, shin + 0.02, 0.048, [0, -shin / 2, 0], undefined, undefined, 0.055);
        } else P.capsule(kn, pants ? spec.lower : under, shin + 0.04, pants ? 0.064 : 0.05, [0, -shin / 2, 0], undefined, undefined, pants ? 0.07 : 0.058);
      }
      // feet: shoes for trousers, bare feet / chappals otherwise
      // +0.028 lifts the soles so they rest on the ground: the thigh joint sits 2 cm under the hips,
      // so without it the shoes clipped ~2.5 cm into the floor when standing.
      // feet hang off the ankle joint (heel-toe roll); y is relative to the ankle
      const footY = -ankle + 0.035 + 0.028;
      const an = side < 0 ? this.anL : this.anR;
      if (pants) {
        const shoe = node(side < 0 ? "shoeL" : "shoeR", an);
        const bare = node(side < 0 ? "bareL" : "bareR", an);
        P.capsule(shoe, "#2b2622", 0.25, 0.048, [0, footY + 0.005, 0.055], [Math.PI / 2, 0, 0], [1.05, 1, 0.75]);
        P.box(shoe, "#e8e4dc", 0.09, 0.018, 0.24, [0, footY - 0.03, 0.055]);
        // bare feet (in socks-off mode at the mandir) wait inside, scaled to nothing
        P.capsule(bare, skin, 0.22, 0.038, [0, footY - 0.012, 0.055], [Math.PI / 2, 0, 0], [1.1, 1, 0.7]);
        bare.scaling.setAll(0.001);
        this.shoeNodes.push(shoe);
        this.bareNodes.push(bare);
      } else {
        P.capsule(an, skin, 0.22, 0.038, [0, footY, 0.055], [Math.PI / 2, 0, 0], [1.1, 1, 0.7]);
        P.box(an, "#5b3a24", 0.09, 0.012, 0.23, [0, footY - 0.03, 0.055]);
      }
    }

    // ---------------------------------------------------------------- hips, skirt, kurta hem
    P.sphere(this.hips, pants ? spec.lower : spec.lowerStyle === "dhoti" ? spec.lower : skin, 0.34, [0, 0.03, 0], [hipW * 1.0, 0.62, 0.68]);
    if (skirted) {
      const len = hipY - 0.02;
      const dBottom = spec.lowerStyle === "saree" ? 0.62 : 0.56;
      // front and back panels carried by the leading and trailing legs, so a striding knee never
      // pokes through; a slightly darker inner layer (the petticoat) fills the sides as they part
      P.cone(this.skirtNode, shade(spec.lower, 0.78), len * 0.97, 0.32 * hipW, dBottom * 0.9, [0, -len / 2, 0], [0.98, 1, 0.8], 10);
      this.skF = node("skirtF", this.skirtNode);
      this.skB = node("skirtB", this.skirtNode);
      for (const [h, c] of [
        [this.skF, Math.PI / 2],
        [this.skB, -Math.PI / 2],
      ] as const) {
        P.panel(h, spec.lower, len, 0.34 * hipW, dBottom, [0, -len / 2, 0], [1, 1, 0.85], c, 0.62, 10);
        if (spec.accent) P.panel(h, spec.accent, 0.06, dBottom * 0.985, dBottom + 0.01, [0, -len + 0.03, 0], [1, 1, 0.85], c, 0.62, 10);
      }
      // pleats in front
      if (spec.lowerStyle === "saree") P.box(this.pleats, shade(spec.lower, 0.85), 0.12, len * 0.9, 0.02, [0, -len * 0.45, 0.03]);
    }
    if (spec.lowerStyle === "dhoti") {
      const [L, R] = this.skirtHalves(node);
      for (const [h, c] of [
        [L, Math.PI],
        [R, 0],
      ] as const) {
        P.panel(h, spec.lower, 0.3, 0.33 * B, 0.42 * B, [0, -0.13, 0], [1, 1, 0.8], c, 0.6, 8);
        if (spec.accent) P.panel(h, spec.accent, 0.05, 0.33 * B, 0.34 * B, [0, 0.01, 0], [1, 1, 0.8], c, 0.6, 8);
      }
      // the dhoti's front pleats (kachha folds) hang between the legs and swing as he walks
      const pl = hipY * 0.62;
      P.box(this.pleats, shade(spec.lower, 0.92), 0.1, pl, 0.025, [-0.03, -pl / 2, 0.0]);
      if (spec.accent) P.box(this.pleats, spec.accent, 0.1, 0.03, 0.027, [-0.03, -pl + 0.02, 0.0]);
    }
    const topLen = spec.topLength ?? 0;
    if (topLen > 0 && !spec.bareChest) {
      // a kurta is slit at the sides: front and back panels, pushed by whichever leg is ahead / behind
      this.hemF = node("hemF", this.skirtNode);
      this.hemB = node("hemB", this.skirtNode);
      for (const [h, c] of [
        [this.hemF, Math.PI / 2],
        [this.hemB, -Math.PI / 2],
      ] as const) {
        P.panel(h, spec.top, topLen, 0.32 * hipW, (0.36 + topLen * 0.35) * hipW, [0, 0.02 - topLen / 2, 0], [1, 1, 0.72], c, 0.56, 8);
      }
    }

    // ---------------------------------------------------------------- torso
    P.capsule(this.spine, topCol, torsoLen + 0.12, 0.14 * hipW, [0, torsoLen / 2, 0], undefined, [1, 1, 0.62], 0.175 * B * (fem ? 0.9 : 1));
    if (spec.belly && spec.belly > 0.05) {
      const bl = spec.belly;
      P.sphere(this.spine, topCol, 0.28 * B, [0, torsoLen * 0.22, 0.02 + 0.03 * bl], [0.95, 0.85, 0.55 + 0.25 * bl]); // paunch
    }
    if (!spec.bareChest && pants && !topLen) {
      // shirt tucked in: belt
      P.cone(this.spine, "#3b2a20", 0.04, 0.29 * hipW, 0.29 * hipW, [0, 0.0, 0], [1, 1, 0.66]);
    }
    if (!spec.bareChest && (pants || fem)) {
      // collar / neckline
      P.torus(this.spine, shade(topCol, 0.85), 0.13, 0.025, [0, torsoLen + 0.03, 0.01], [0.25, 0, 0], [1, 1, 0.8]);
    }
    if (spec.bareChest && !fem) {
      // chest and belly shaping
      P.sphere(this.spine, shade(skin, 0.97), 0.19, [-0.065 * B, torsoLen - 0.12, 0.055], [1, 0.7, 0.5]);
      P.sphere(this.spine, shade(skin, 0.97), 0.19, [0.065 * B, torsoLen - 0.12, 0.055], [1, 0.7, 0.5]);
      P.sphere(this.spine, shade(skin, 0.6), 0.02, [0, 0.12, 0.093], [1, 1, 0.3]); // navel
    }
    // shoulders (deltoids)
    for (const x of [-shoulderW, shoulderW]) P.sphere(this.spine, topCol, (fem ? 0.098 : 0.112) * B, [x * 0.95, torsoLen - 0.045, 0], [1, 0.85, 0.9]);
    // neck
    P.capsule(this.spine, skin, 0.16 * s, 0.052, [0, torsoLen + 0.06 * s, 0]);

    // ---------------------------------------------------------------- arms
    for (const [sh, el, side] of [
      [this.shL, this.elL, -1],
      [this.shR, this.elR, 1],
    ] as const) {
      const sleeve = spec.bareChest ? skin : spec.top;
      P.capsule(sh, sleeve, upperArm + 0.05, 0.05 * B, [0, -upperArm / 2, 0], undefined, undefined, 0.058 * B);
      const longSleeve = !spec.bareChest && (topLen > 0.25 || spec.lowerStyle === "robe");
      P.capsule(el, longSleeve ? spec.top : skin, foreArm + 0.04, 0.04 * B, [0, -foreArm / 2, 0], undefined, undefined, 0.046 * B);
      // hand + thumb (palm faces the thigh)
      P.capsule(el, skin, 0.15 * s, 0.036, [0, -foreArm - 0.07 * s, 0.005], undefined, [0.62, 1, 1]);
      P.capsule(el, skin, 0.07, 0.016, [0, -foreArm - 0.045 * s, 0.038], [0.5, 0, 0]);
      if (side > 0 && ex.includes("kalava")) P.torus(el, "#c0392b", 0.085, 0.014, [0, -foreArm + 0.02, 0]);
      if (side < 0 && fem) P.torus(el, "#d4ac0d", 0.085, 0.012, [0, -foreArm + 0.02, 0]); // bangles
      if (side < 0 && fem) P.torus(el, "#c0392b", 0.085, 0.012, [0, -foreArm + 0.04, 0]);
      if (side > 0 && ex.includes("briefcase")) {
        const hy = -foreArm - 0.07 * s;
        P.box(el, "#3e2b1e", 0.09, 0.3, 0.38, [0, hy - 0.2, 0.02]);
        P.box(el, "#2a1d14", 0.02, 0.05, 0.1, [0, hy - 0.04, 0.02]); // handle
        P.box(el, "#c9a227", 0.092, 0.02, 0.04, [0, hy - 0.1, 0.12]); // clasp
      }
      if (side > 0 && ex.includes("stick")) {
        const stickH = 0.9 * s - 0.05;
        const stickY = -foreArm - 0.07 * s - 0.36 * s + 0.025;
        P.cone(el, "#6e4b2a", stickH, 0.03, 0.03, [0, stickY, 0.03], undefined, 5);
        if (spec.glb) {
          // the Blender body has no stick: a prop of its own, shown once that body is worn
          const st = MeshBuilder.CreateCylinder(`${spec.name}_stick`, { height: stickH, diameter: 0.03, tessellation: 6 }, scene);
          const sm = new StandardMaterial("stickMat", scene);
          sm.diffuseColor = Color3.FromHexString("#6e4b2a");
          sm.specularColor = Color3.Black();
          st.material = sm;
          st.parent = el;
          st.position.set(0, stickY, 0.03);
          st.isPickable = false;
          st.setEnabled(false);
          this.props.push(st);
        }
      }
    }

    // ---------------------------------------------------------------- head
    const hs = s;
    const hd = this.head;
    const f: FaceShape = { w: 1, jaw: 1, chin: 1, nose: 1, noseTip: 1, eye: 1, eyeGap: 1, brow: 1, ear: 1, cheek: 1, lip: 1, neck: 1, ...spec.face };
    const browCol = spec.hairColour === "#c9c5bd" || spec.hairColour === "#8a8580" ? "#9a958c" : spec.beard === "#ece7db" ? "#d9d4c7" : "#1a120c";
    P.sphere(hd, skin, 0.215 * hs, [0, 0.145 * hs, -0.005], [0.86 * f.w, 1.02, 1]); // cranium
    P.sphere(hd, skin, 0.165 * hs, [0, 0.085 * hs, 0.022 * hs], [0.84 * f.jaw, 0.78 * (0.94 + f.chin * 0.06), 0.95]); // jaw
    P.sphere(hd, skin, 0.05 * hs * f.chin, [0, (0.055 - (f.chin - 1) * 0.012) * hs, 0.075 * hs], [1, 0.8, 0.8]); // chin
    const eyeX = 0.036 * hs * f.eyeGap;
    for (const x of [-1, 1]) {
      P.sphere(hd, "#f4efe6", 0.027 * hs * f.eye, [x * eyeX, 0.147 * hs, 0.088 * hs], [1, 0.62, 0.5]); // eye white
      P.sphere(hd, "#22150d", 0.015 * hs * f.eye, [x * eyeX, 0.147 * hs, 0.097 * hs], [1, 1, 0.5]); // iris
      P.box(hd, browCol, 0.038 * hs * (0.9 + f.brow * 0.1), 0.009 * f.brow, 0.014, [x * (eyeX + 0.001), 0.168 * hs, 0.097 * hs], [0, 0, -x * 0.12 * f.brow]); // brow
      P.sphere(hd, skin, 0.052 * hs * f.ear, [x * 0.096 * hs * f.w, 0.135 * hs, -0.005], [0.38, 1, 0.62]); // ear
      P.sphere(hd, skin, 0.042 * hs * f.cheek, [x * 0.048 * hs * f.w, 0.112 * hs, 0.064 * hs], [1, 0.75, 0.6]); // cheek
    }
    P.box(hd, skin, 0.024 * hs * f.nose, 0.052 * hs * (0.85 + f.nose * 0.15), 0.03 * hs * f.nose, [0, 0.125 * hs, 0.1 * hs], [-0.28, 0, 0]); // nose bridge
    P.sphere(hd, shade(skin, 0.97), 0.036 * hs * f.noseTip, [0, 0.104 * hs, 0.108 * hs + (f.noseTip - 1) * 0.008], [1.15, 0.78, 0.8]); // nose tip
    P.box(hd, lip, 0.044 * hs * f.lip, 0.011 * (0.8 + f.lip * 0.2), 0.012, [0, 0.09 * hs, 0.1 * hs]); // upper lip
    P.box(hd, lip, 0.04 * hs * f.lip, 0.012 * f.lip, 0.012, [0, 0.076 * hs, 0.099 * hs]); // lower lip
    // mouth opening: its own joint so it can animate while talking
    P.box(this.mouth, "#3a1f17", 0.034 * hs, 0.012, 0.006, [0, 0, 0.004]);
    this.mouth.scaling.y = 0.2;

    this.buildHair(P, hs);
    if (spec.beard) {
      const style = spec.beardStyle ?? "full";
      if (style === "long") {
        P.sphere(hd, spec.beard, 0.17 * hs, [0, 0.03 * hs, 0.05 * hs], [0.95, 1.9, 0.75]);
        P.box(hd, spec.beard, 0.07 * hs, 0.014, 0.016, [0, 0.096 * hs, 0.104 * hs]); // moustache
      } else if (style === "moustache") {
        P.box(hd, spec.beard, 0.066 * hs, 0.015, 0.016, [0, 0.097 * hs, 0.104 * hs], [0, 0, 0]); // a proper Indian moustache
        for (const x of [-1, 1]) P.box(hd, spec.beard, 0.02 * hs, 0.012, 0.014, [x * 0.036 * hs, 0.092 * hs, 0.101 * hs], [0, 0, x * 0.5]);
      } else {
        const thick = style === "stubble" ? 1.0 : 1.06;
        P.sphere(hd, spec.beard, 0.17 * hs, [0, 0.074 * hs, 0.02 * hs], [0.86 * thick, 0.62 * thick, 0.94 * thick], 0.62, [Math.PI, 0, 0]);
        P.box(hd, spec.beard, 0.058 * hs, style === "stubble" ? 0.008 : 0.013, 0.014, [0, 0.097 * hs, 0.103 * hs]);
      }
    }
    this.buildExtras(P, hs, B, torsoLen, shoulderW, ex);

    P.finish(this);
    this.j = this.standing();
    this.apply(this.j, 1);
    if (spec.glb) {
      this.armOut = ARM_OUT[spec.glb] ?? 0;
      this.namasteFix = NAMASTE_FIX[spec.glb] ?? {};
      this.wear(scene, spec.glb);
    }
  }

  /** Swap the stand-in body for a baked Blender body that follows these joints. */
  private async wear(scene: Scene, id: string) {
    try {
      this.skin = await SkinnedBody.create(
        scene,
        id,
        this.rig(),
        (bind) => {
          // bind in the standing pose, then return to whatever the person is doing now
          const now = { ...this.j };
          const skin = this.skin;
          this.skin = null;
          this.apply(this.standing(), 1);
          bind();
          this.apply(now, 1);
          this.skin = skin;
        },
        { person: this },
      );
      this.body.isVisible = false;
      if (this.shown) {
        // the body arrived while the person is hidden (in a car): it shows when they get out, the stand-in doesn't
        this.shown = this.shown.filter((m) => m !== this.body);
        for (const m of this.skin.meshes) if (m.isVisible) (m.isVisible = false), this.shown.push(m);
      }
      for (const p of this.props) p.setEnabled(true);
      this.skin.update(this.shoesOn, this.j);
    } catch (e) {
      console.warn(`Blender body "${id}" unavailable, keeping the stand-in`, e);
    }
  }

  /** The animated joints, for a skinned body to follow. */
  rig(): PersonRig {
    return {
      root: this.root, hips: this.hips, spine: this.spine, head: this.head,
      shL: this.shL, elL: this.elL, shR: this.shR, elR: this.elR,
      thL: this.thL, knL: this.knL, anL: this.anL, thR: this.thR, knR: this.knR, anR: this.anR,
      palmL: this.palmL, palmR: this.palmR,
      hipY: this.hipY,
    };
  }

  private buildHair(P: PartBuilder, hs: number) {
    const { hair, hairColour: hc } = this.spec;
    const hd = this.head;
    if (hair === "short" || hair === "long" || hair === "bun") {
      P.sphere(hd, hc, 0.232 * hs, [0, 0.152 * hs, -0.012], [0.9, 0.98, 1.02], 0.52, [-0.32, 0, 0]);
      P.sphere(hd, hc, 0.2 * hs, [0, 0.13 * hs, -0.045 * hs], [0.95, 0.82, 0.72]); // back of the head
      for (const x of [-1, 1]) P.box(hd, hc, 0.012, 0.04 * hs, 0.03, [x * 0.091 * hs, 0.14 * hs, 0.035 * hs]); // sideburns
    }
    if (hair === "bald") {
      // balding: a ring of hair round the back and sides
      P.sphere(hd, hc, 0.2 * hs, [0, 0.12 * hs, -0.05 * hs], [0.97, 0.7, 0.72]);
      for (const x of [-1, 1]) P.box(hd, hc, 0.012, 0.04 * hs, 0.03, [x * 0.091 * hs, 0.14 * hs, 0.035 * hs]);
    }
    if (hair === "long") P.box(hd, hc, 0.19 * hs, 0.34 * hs, 0.05, [0, -0.02 * hs, -0.085 * hs], [0.12, 0, 0]);
    if (hair === "bun") {
      P.sphere(hd, hc, 0.1 * hs, [0, 0.1 * hs, -0.115 * hs], [1, 0.9, 0.8]);
      P.torus(hd, "#f5f5f5", 0.1 * hs, 0.012, [0, 0.1 * hs, -0.12 * hs], [Math.PI / 2, 0, 0]); // mogra gajra
    }
    if (hair === "shikha") {
      P.sphere(hd, shade(this.spec.skin, 0.88), 0.218 * hs, [0, 0.15 * hs, -0.008], [0.87, 1.0, 1.0], 0.48, [-0.3, 0, 0]); // shaved scalp
      P.sphere(hd, hc, 0.045 * hs, [0, 0.235 * hs, -0.07 * hs]); // shikha knot
      P.capsule(hd, hc, 0.08 * hs, 0.012, [0, 0.21 * hs, -0.1 * hs], [0.6, 0, 0]);
    }
    if (hair === "jata") {
      P.sphere(hd, hc, 0.235 * hs, [0, 0.152 * hs, -0.01], [0.92, 1.0, 1.04], 0.55, [-0.25, 0, 0]);
      P.cone(hd, hc, 0.17 * hs, 0.1 * hs, 0.2 * hs, [0, 0.28 * hs, -0.02 * hs]); // piled jata
      P.torus(hd, "#5d3a1a", 0.17 * hs, 0.02, [0, 0.24 * hs, -0.02 * hs]); // rudraksha band
      P.box(hd, hc, 0.24 * hs, 0.46 * hs, 0.08, [0, -0.04 * hs, -0.09 * hs], [0.1, 0, 0]); // matted locks down the back
    }
  }

  private buildExtras(P: PartBuilder, hs: number, B: number, torsoLen: number, shoulderW: number, ex: NonNullable<PersonSpec["extras"]>) {
    const hd = this.head;
    const fz = 0.099 * hs;
    if (ex.includes("tripundra")) {
      for (let i = 0; i < 3; i++) P.box(hd, "#f2f2f2", 0.085 * hs, 0.006, 0.01, [0, 0.185 * hs + i * 0.013 * hs, fz - 0.006 - i * 0.002]);
      P.sphere(hd, "#c0392b", 0.016, [0, 0.198 * hs, fz - 0.001], [1, 1, 0.5]);
    }
    if (ex.includes("tilak")) P.box(hd, "#c0392b", 0.012, 0.035 * hs, 0.01, [0, 0.19 * hs, fz]);
    if (ex.includes("bindi")) P.sphere(hd, "#b03a2e", 0.016, [0, 0.172 * hs, fz + 0.002], [1, 1, 0.5]);
    if (ex.includes("glasses")) {
      for (const x of [-1, 1]) P.torus(hd, "#3b3b3b", 0.034 * hs, 0.006, [x * 0.036 * hs, 0.147 * hs, 0.107 * hs], [Math.PI / 2, 0, 0]);
      P.box(hd, "#3b3b3b", 0.02, 0.005, 0.005, [0, 0.15 * hs, 0.108 * hs]);
    }
    const sp = this.spine;
    if (ex.includes("janeu")) P.box(sp, "#f5f0dc", 0.012, 0.62, 0.012, [0, torsoLen * 0.5, 0.112], [0, 0, 0.62]);
    if (ex.includes("mala")) {
      P.torus(sp, "#5d3a1a", 0.25, 0.024, [0, torsoLen - 0.08, 0.06], [1.2, 0, 0], [1, 1, 1.25]);
      if (this.spec.hair === "jata") P.torus(sp, "#4a2c14", 0.32, 0.026, [0, torsoLen - 0.15, 0.06], [1.25, 0, 0], [1, 1, 1.3]);
    }
    if (ex.includes("shawl")) {
      // angavastram over the left shoulder, crossing the chest
      const c = this.spec.accent ?? "#e67e22";
      P.box(sp, c, 0.11, 0.025, 0.24 * B, [-shoulderW * 0.8, torsoLen + 0.025, 0]); // over the shoulder
      P.box(this.clothFront, c, 0.1, 0.42, 0.02, [0, -0.21, 0], [-0.05, 0, 0]); // front fall (sways)
      P.box(this.clothBack, c, 0.12, 0.5, 0.02, [-shoulderW * 0.7, -0.23, 0.005], [0.05, 0, 0]); // back fall (sways)
      P.box(sp, c, 0.075, 0.5, 0.02, [0.01, torsoLen * 0.5, 0.104], [0, 0, 0.62]); // across the chest
    }
    if (ex.includes("gamcha")) P.torus(sp, this.spec.accent ?? "#e74c3c", 0.17, 0.035, [0, torsoLen + 0.02, 0.01], [0.3, 0, 0]);
    const back = -0.11 * B;
    if (ex.includes("schoolbag") || ex.includes("backpack")) {
      const big = ex.includes("backpack");
      const c = this.spec.accent ?? (big ? "#2e4053" : "#1f618d");
      const w = (big ? 0.34 : 0.27) * B;
      const h = big ? 0.5 : 0.33;
      const d = big ? 0.2 : 0.12;
      P.box(sp, c, w, h, d, [0, torsoLen - 0.06 - h / 2, back - d / 2 + 0.01]);
      P.box(sp, shade(c, 0.8), w * 0.8, h * 0.35, 0.04, [0, torsoLen - 0.08 - h * 0.7, back - d - 0.01]); // front pocket
      for (const x of [-1, 1]) P.box(sp, shade(c, 0.7), 0.035, 0.03, 0.2 * B, [x * shoulderW * 0.45, torsoLen + 0.02, -0.02]); // straps over the shoulders
      if (big) P.cone(sp, "#7d6608", w * 0.95, 0.09, 0.09, [0, torsoLen + 0.04, back - d / 2], undefined, 8); // rolled mat on top
    }
    if (ex.includes("tie")) {
      const c = this.spec.accent ?? "#7b241c";
      P.box(sp, c, 0.03, 0.025, 0.012, [0, torsoLen - 0.03, 0.105 * B]);
      P.box(sp, c, 0.042, 0.3, 0.012, [0, torsoLen - 0.2, 0.108 * B], [-0.06, 0, 0]);
    }
    if (ex.includes("camera")) {
      P.torus(sp, "#1c1c1c", 0.26, 0.008, [0, torsoLen - 0.08, 0.02], [1.25, 0, 0], [1, 1, 1.3]);
      P.box(sp, "#1c1c1c", 0.12, 0.08, 0.06, [0.02, torsoLen - 0.24, 0.14 * B]);
      P.cone(sp, "#2b2b2b", 0.06, 0.05, 0.055, [0.02, torsoLen - 0.24, 0.14 * B + 0.05], undefined, 10);
    }
    if (ex.includes("sack")) {
      // a jute bundle carried on the left shoulder
      P.sphere(sp, "#b49a6a", 0.42, [-shoulderW * 0.75, torsoLen + 0.1, -0.06], [0.8, 0.62, 1.15]);
      P.torus(sp, "#8d7650", 0.22, 0.02, [-shoulderW * 0.75, torsoLen + 0.1, 0.04], [0, 0, 0.4]);
    }
    if (ex.includes("plaits")) {
      const hc = this.spec.hairColour;
      for (const x of [-1, 1]) {
        P.capsule(hd, hc, 0.3 * hs, 0.028, [x * 0.085 * hs, -0.02 * hs, -0.06 * hs], [0.15, 0, x * 0.08]);
        P.sphere(hd, "#e74c3c", 0.05, [x * 0.09 * hs, 0.14 * hs, -0.07 * hs]); // ribbons
      }
    }
    if (ex.includes("sunhat")) {
      const c = this.spec.accent ?? "#e8dcc0";
      P.cone(hd, c, 0.012, 0.46 * hs, 0.46 * hs, [0, 0.235 * hs, -0.005], undefined, 16);
      P.cone(hd, c, 0.12 * hs, 0.2 * hs, 0.24 * hs, [0, 0.29 * hs, -0.005], undefined, 12);
      P.cone(hd, "#5d4037", 0.025, 0.245 * hs, 0.245 * hs, [0, 0.25 * hs, -0.005], undefined, 12); // band
    }
    if (ex.includes("cap")) {
      const c = this.spec.accent ?? "#c0392b";
      P.sphere(hd, c, 0.235 * hs, [0, 0.17 * hs, -0.005], [0.95, 0.75, 1.0], 0.5);
      P.box(hd, c, 0.17 * hs, 0.012, 0.12 * hs, [0, 0.19 * hs, 0.12 * hs], [-0.12, 0, 0]); // peak
    }
    if (ex.includes("pallu")) {
      // pallu over the head: covers the crown and back, frames the face, falls to the shoulders
      P.sphere(hd, this.spec.lower, 0.25 * hs, [0, 0.15 * hs, -0.04 * hs], [0.97, 1.04, 1.06], 0.56, [-0.85, 0, 0]);
      for (const x of [-1, 1]) P.box(hd, this.spec.lower, 0.03, 0.2 * hs, 0.12 * hs, [x * 0.112 * hs, 0.06 * hs, -0.04 * hs], [0.15, 0, -x * 0.12]);
      P.box(this.clothBack, this.spec.lower, 0.3 * B, 0.5, 0.025, [0.0, -0.24, 0], [-0.06, 0, 0]); // pallu down the back (sways)
      P.box(sp, this.spec.lower, 0.08, 0.52, 0.02, [shoulderW * 0.35, torsoLen - 0.2, 0.09], [0, 0, 0.5]); // pallu across the chest
    }
  }

  // ------------------------------------------------------------------ animation

  private standing(): J {
    const st = this.spec.stoop ?? 0;
    return {
      hy: this.hipY, hz: 0, hx: 0, sp: st, py: 0, pr: 0, tw: 0, sz: 0, hd: -st * 0.6, hdy: 0,
      sLx: 0.02, sLy: 0, sLz: -0.08, eL: -0.14, eLz: 0,
      sRx: 0.02, sRy: 0, sRz: 0.08, eR: -0.14, eRz: 0,
      tLx: 0, tLy: 0, kL: 0.02, kLz: 0, tRx: 0, tRy: 0, kR: 0.02, kRz: 0, aL: -0.02, aR: -0.02,
      skirt: 1,
      // relaxed hands hanging beside the thighs, as in a standing reference photo: fingers long and
      // side by side (spread -0.98: together; c -0.05: all but straight), the hand turned (wt -0.47)
      // so the palm faces the thigh with the thumb forward. Tuned by eye on Arjun with the ?hands panel.
      cL: REST_HAND.c, cR: REST_HAND.c, tL: REST_HAND.t, tR: REST_HAND.t, iL: REST_HAND.i, iR: REST_HAND.i,
      fsL: REST_HAND.fs, fsR: REST_HAND.fs, wfL: REST_HAND.wf, wfR: REST_HAND.wf, wdL: REST_HAND.wd, wdR: REST_HAND.wd,
      wtL: REST_HAND.wt, wtR: REST_HAND.wt, toeL: 0, toeR: 0,
    };
  }

  /** Pranam hands: palms pressed flat together in front of the heart, fingers and thumbs straight up. Solved on
   *  Arjun by measuring the skin itself, with the hands held at heart height (wrists ~24 cm below the neck, fingertips
   *  ~8 cm below it): the heels of the palms, the palms, thumbs and little fingers meet and nothing passes through
   *  (the old pose touched only at the thumbs, the fingers ~7 cm apart; the fingers had a slight backward bend that
   *  opened a V between the hands, so they are straight now, the user: "make the fingers straight"). `join` 0..1
   *  brings the hands together: below 1 they are apart and a little open, so the pranam can close slowly. */
  private static namaste(j: J, join = 1) {
    const apart = 1 - join;
    j.sLx = -0.128; j.sLy = 0.437 - 0.3 * apart; j.sLz = 0.307; j.eL = -1.838;
    j.sRx = -0.128; j.sRy = -0.437 + 0.3 * apart; j.sRz = -0.307; j.eR = -1.838;
    j.wtL = j.wtR = -0.596; j.wfL = j.wfR = 0.113; j.wdL = j.wdR = -0.886;
    j.cL = j.cR = 0.085 + 0.15 * apart; j.tL = j.tR = 0.3 * apart;
    j.fsL = j.fsR = -1.6 + 1.2 * apart; // pressed closed (below -1), loosely apart while the hands come up
    return j;
  }

  /** `namaste` plus this body's correction (blended in with `join`). */
  private namasteFor(j: J, join = 1) {
    PersonModel.namaste(j, join);
    const f = this.namasteFix;
    const k = join;
    j.sLx += (f.sx ?? 0) * k; j.sRx += (f.sx ?? 0) * k;
    j.sLy += (f.sy ?? 0) * k; j.sRy -= (f.sy ?? 0) * k;
    j.sLz += (f.sz ?? 0) * k; j.sRz -= (f.sz ?? 0) * k;
    j.eL += (f.e ?? 0) * k; j.eR += (f.e ?? 0) * k;
    j.wtL += (f.wt ?? 0) * k; j.wtR += (f.wt ?? 0) * k;
    j.wfL += (f.wf ?? 0) * k; j.wfR += (f.wf ?? 0) * k;
    j.wdL += (f.wd ?? 0) * k; j.wdR += (f.wd ?? 0) * k;
    j.cL += (f.c ?? 0) * k; j.cR += (f.c ?? 0) * k;
    return j;
  }
  /** Conversational hands: the right hand opens and turns palm-up as a point is made, now and
   *  then the fingertips gather for emphasis; the left stays loose. */
  private static talkHands(j: J, t: number) {
    j.cR = 0.15 + 0.2 * (0.5 + 0.5 * Math.sin(t * 1.9));
    j.tR = 0.2;
    j.wtR = 0.55 + 0.45 * Math.sin(t * 2.2);
    j.wfR = -0.05 + 0.15 * Math.sin(t * 3.1);
    // now and then the fingers gather together (the "samjho na" bunched-fingertips emphasis)
    const bunch = Math.max(0, Math.min(1, (Math.sin(t * 0.83) - 0.6) * 3));
    j.cR += bunch * 0.35;
    j.tR += bunch * 0.45;
    j.fsR = 0.15 - 0.35 * Math.sin(t * 1.9) - bunch * 0.7; // opens as the point is made, gathers in the bunch
    j.cL = REST_HAND.c + 0.06 * Math.sin(t * 1.3);
  }

  /** Arms stretched out beyond the head with the palms pressed together (the bow and the lying part of the
   *  dandavat; they used to cross at the wrists). Solved on Arjun lying down by measuring the skin: palms and
   *  fingers meet, heels ~1 cm. The arms are not pushed out for wide clothes here (that would part the hands). */
  private overheadJoined(j: J) {
    const ao = this.skin ? this.armOut : 0;
    const z = 0.3 + ao + (this.namasteFix.oz ?? 0);
    j.sLx = -3.024; j.sLy = 0.074; j.sLz = z; j.eL = -0.058;
    j.sRx = -3.024; j.sRy = -0.074; j.sRz = -z; j.eR = -0.058;
    j.wtL = j.wtR = 2.248; j.wfL = j.wfR = -0.197; j.wdL = j.wdR = -0.2;
    j.cL = j.cR = 0.052; j.tL = j.tR = 0.188; j.fsL = j.fsR = -1.6;
    return j;
  }

  /** Sashtang dandavat: namaste, kneel, bow, lie flat with arms stretched overhead, rise. */
  private dandavatAt(t: number): J {
    const stand = this.namasteFor(this.standing());
    stand.sp = 0.15;
    stand.hd = 0.25;
    const kneel = this.namasteFor(this.standing());
    Object.assign(kneel, { hy: 0.49 * this.s, sp: 0.22, hd: 0.25, tLx: 0, tRx: 0, kL: 1.57, kR: 1.57 });
    const bow = this.overheadJoined(this.standing());
    Object.assign(bow, { hy: 0.45 * this.s, hx: 0.6, tLx: -0.6, tRx: -0.6, kL: 1.57, kR: 1.57, sp: 0.85, hd: 0.1 });
    const flat = this.overheadJoined(this.standing());
    Object.assign(flat, { hy: 0.12, hz: -0.35, hx: Math.PI / 2, sp: 0, hd: 0.05, tLx: 0.02, tRx: 0.02, kL: 0.05, kR: 0.05, tLy: 0.05, tRy: -0.05 });
    const keys: [number, J][] = [
      [0, stand],
      [0.6, stand],
      [1.3, kneel],
      [2.0, bow],
      [2.7, flat],
      [4.0, flat],
      [4.6, bow],
      [5.2, kneel],
      [5.9, stand],
      [DANDAVAT_LEN, stand],
    ];
    let i = 0;
    while (i < keys.length - 2 && t > keys[i + 1][0]) i++;
    const [t0, a] = keys[i];
    const [t1, b] = keys[i + 1];
    const u = Math.min(1, Math.max(0, (t - t0) / (t1 - t0)));
    const k = u * u * (3 - 2 * u);
    const out = { ...a };
    for (const key of KEYS) out[key] = a[key] + (b[key] - a[key]) * k;
    if (t > 2.7 && t < 4.0) out.sp = Math.sin((t - 2.7) * 3) * 0.01; // breathing while prostrate
    return out;
  }

  /** Show shoes or bare feet on one foot (0 = left, 1 = right). */
  private footwear(i: number, on: boolean) {
    if (!this.shoeNodes[i]) return;
    this.shoeNodes[i].scaling.setAll(on ? 1 : 0.001);
    this.bareNodes[i].scaling.setAll(on ? 0.001 : 1);
  }

  /** True if this person wears shoes that can come off (trousers + shoes). */
  get hasShoes() {
    return this.shoeNodes.length > 0;
  }

  /** Instantly wear shoes or go barefoot (loading a save, leaving the compound). */
  setShoes(on: boolean) {
    if (this.pose === "shoes" || on === this.shoesOn) return;
    this.shoesOn = on;
    this.footwear(0, on);
    this.footwear(1, on);
  }

  /** Bend down and take the shoes off (or put them on), one foot at a time. */
  changeShoes(off: boolean): Promise<void> {
    this.shoeDone?.();
    this.shoeOff = off;
    this.shoesOn = !off;
    this.shoeFlip = [false, false];
    this.setPose("shoes");
    return new Promise((res) => (this.shoeDone = res));
  }

  /** Plays the full sashtang dandavat pranam once; resolves when the person is standing again. */
  prostrate(): Promise<void> {
    this.poseDone?.();
    this.setPose("dandavat");
    return new Promise((res) => (this.poseDone = res));
  }

  /** Procedural animation. speed in m/s. */
  update(dt: number, speed: number) {
    if (this.forceSpeed !== null) speed = this.forceSpeed;
    this.t += dt;
    this.faceStep(dt);
    this.poseT += dt;
    const t = this.poseT;

    if (this.pose === "dandavat") {
      if (t >= DANDAVAT_LEN) {
        this.setPose("none");
        const done = this.poseDone;
        this.poseDone = null;
        done?.();
      } else {
        this.apply(this.dandavatAt(t), 1);
        this.animateMouth(dt);
        return;
      }
    }

    const j = this.standing();
    const moving = speed > 0.15 && this.pose !== "fallen" && this.pose !== "sit" && this.pose !== "bench";
    // r: 0 = walking, 1 = running. Between 2.2 and 3.8 m/s the walk turns into a run.
    const r = moving ? Math.max(0, Math.min(1, (speed - 2.2) / 1.6)) : 0;
    if (moving) this.phase += dt * (3.2 + Math.min(speed, 4.5) * 1.7 - r * 1.2);
    const swing = moving ? Math.min(0.75, 0.32 + speed * 0.1) * (1 - r) + 0.8 * r : 0;
    const ph = this.phase;
    const sw = Math.sin(ph) * swing;
    if (moving) {
      // thighs (+x = back). Run: more reach in front than behind (hip extension stays small).
      const runTh = (p: number) => -0.2 + 0.55 * Math.sin(p);
      j.tLx = sw * (1 - r) + r * runTh(ph);
      j.tRx = -sw * (1 - r) + r * runTh(ph + Math.PI);
      // walk: a light bend as the leg swings through
      const kickL = Math.max(0, Math.sin(ph + 1.4));
      const kickR = Math.max(0, Math.sin(ph + 1.4 + Math.PI));
      // run: the stance leg (moving back under the body, phase -pi/2..pi/2) stays nearly straight,
      // giving a little as it takes the weight; after toe-off the heel folds up behind, most as the
      // thigh comes through, and the leg opens again to land (it used to fold the knee in stance and
      // swing a straight leg forward: a crouching shuffle)
      const runKnee = (p: number) => 0.28 + 0.22 * Math.max(0, Math.cos(p)) + 1.45 * Math.max(0, Math.sin(p - 1.3)) ** 1.5;
      j.kL = (0.05 + swing * 1.3 * kickL) * (1 - r) + r * runKnee(ph);
      j.kR = (0.05 + swing * 1.3 * kickR) * (1 - r) + r * runKnee(ph + Math.PI);
      // feet roll heel -> flat -> toe: heel strike with the toes up, push off from the toes,
      // toes lifted to clear the ground on the swing (pointed when running)
      const foot = (phase: number, th: number, kn: number) => {
        const c = Math.sin(phase); // -1 = leg ahead (heel strike) .. +1 = leg behind (toe-off)
        const stance = Math.cos(phase) > 0;
        const pitch = stance ? (c < 0 ? 0.28 * c : 0.55 * c * c) : -0.18 * (1 - r) + 0.45 * r;
        return pitch - (th + kn) * (stance ? 1 : 0.55);
      };
      j.aL = foot(ph, j.tLx, j.kL);
      j.aR = foot(ph + Math.PI, j.tRx, j.kR);
      // arms: loose swing when walking. Running: elbows held near 90 degrees, arms close to the
      // body, swinging from the shoulder more behind than in front; hands stay below the chest.
      // (+x on a shoulder = arm back, -x = forward)
      const w = Math.sin(ph);
      const walkL = -sw * 0.75;
      const walkR = sw * 0.75;
      // a fuller arm drive from the shoulder, opposite to the legs
      const runL = -w * 0.55 + 0.14;
      const runR = w * 0.55 + 0.14;
      j.sLx = walkL * (1 - r) + runL * r;
      j.sRx = walkR * (1 - r) + runR * r;
      j.eL = (-0.2 - swing * 0.35 - Math.max(0, -sw) * 0.4) * (1 - r) + r * (-1.4 - Math.max(0, w) * 0.18);
      j.eR = (-0.2 - swing * 0.35 - Math.max(0, sw) * 0.4) * (1 - r) + r * (-1.4 - Math.max(0, -w) * 0.18);
      // hands: loose and soft on a walk (wrists trail the swing a little). On a run the hand changes
      // through the swing, as in a run-cycle breakdown: it closes into a loose fist as the arm comes
      // up in front (thumb on top, palm to the body: RUN_HAND, the studio's running-hand sliders),
      // opens and trails on the downswing with the wrist dropping past the hip, and is open and gently
      // curled behind, palm turned back. (One fixed fist for the whole cycle looked wrong somewhere
      // in every version: a claw from the front, fingers merging, a palm-up waiter's hand.)
      const RH = RUN_HAND;
      const runHand = (front: number, drag: number) => {
        const k = front ** 0.8;
        return {
          c: RUN_LOOSE.c + (RH.c - RUN_LOOSE.c) * k,
          t: RUN_LOOSE.t + (RH.t - RUN_LOOSE.t) * k,
          fs: RUN_LOOSE.fs + (RH.fs - RUN_LOOSE.fs) * k,
          wf: RUN_LOOSE.wf + (RH.wf - RUN_LOOSE.wf) * k - 1.2 * drag, // the hand drops from the wrist on the downswing
          wt: RUN_LOOSE.wt + (RH.wt - RUN_LOOSE.wt) * k,
        };
      };
      // how far forward each arm is (0 behind/level .. 1 at the front), and whether it is swinging back
      const hL = runHand(Math.max(0, w), Math.max(0, -Math.cos(ph)) * (1 - Math.max(0, w)));
      const hR = runHand(Math.max(0, -w), Math.max(0, Math.cos(ph)) * (1 - Math.max(0, -w)));
      j.cL = REST_HAND.c + r * (hL.c - REST_HAND.c);
      j.cR = REST_HAND.c + r * (hR.c - REST_HAND.c);
      j.tL = 0.3 + r * (hL.t - 0.3);
      j.tR = 0.3 + r * (hR.t - 0.3);
      j.fsL = REST_HAND.fs + r * (hL.fs - REST_HAND.fs);
      j.fsR = REST_HAND.fs + r * (hR.fs - REST_HAND.fs);
      j.wfL = (0.1 + walkL * 0.12) * (1 - r) + r * hL.wf;
      j.wfR = (0.1 + walkR * 0.12) * (1 - r) + r * hR.wf;
      j.wtL = REST_HAND.wt + r * (hL.wt - REST_HAND.wt); // palms toward the thighs (as standing)
      j.wtR = REST_HAND.wt + r * (hR.wt - REST_HAND.wt);
      // the wrist straightens sideways on a run: the standing hand's sideways bend (lets it hang along
      // the thigh) bent a running hand up and forward off the bent arm, a palm-up cup behind the body
      j.wdL = j.wdR = REST_HAND.wd * (1 - r);
      // toes bend at the ball of the foot as the heel lifts to push off (stance, leg behind)
      const toe = (phase: number) => (Math.cos(phase) > 0 && Math.sin(phase) > 0 ? Math.min(0.75, (0.7 + r * 0.4) * Math.sin(phase) ** 2) : 0);
      j.toeL = toe(ph);
      j.toeR = toe(ph + Math.PI);
      // walk: highest as the legs pass; run: lowest on the landing, airborne between steps
      const walkBob = Math.abs(Math.cos(ph)) * 0.035 * Math.min(speed, 4);
      const runBob = Math.abs(Math.sin(ph)) * 0.075 - 0.045;
      j.hy = this.hipY - 0.006 + walkBob * (1 - r) + runBob * r;
      j.sp += Math.min(0.22, speed * 0.035) * (1 - r) + r * 0.16;
      j.hd -= r * 0.1; // eyes stay on the road while leaning in
      j.hdy = Math.sin(ph) * 0.04 * (1 - r * 0.6);
      // the neck takes each landing: a small nod down as the foot strikes, back up in the air
      j.hd += r * 0.045 * Math.cos(2 * ph) + (1 - r) * 0.012 * Math.cos(2 * ph);
      // the back works with the stride: the pelvis turns with the leg that swings forward and drops
      // on the side of the swinging leg; the chest turns the other way (with the opposite arm) and
      // leans back over the hips; the head stays on the road. (It used to ride on a stiff back.)
      const s1 = Math.sin(ph), c1 = Math.cos(ph);
      const pyA = 0.07 + 0.04 * r; // pelvis turn
      const chA = 0.06 + 0.07 * r; // the chest's own turn (from straight ahead)
      const rollA = 0.035 + 0.02 * r;
      j.py = -pyA * s1;
      j.tw = (chA + pyA) * s1;
      j.hdy -= chA * s1;
      j.pr = -rollA * c1;
      j.sz = rollA * 0.8 * c1;
    } else {
      // breathing: chest rises, shoulders lift a little
      const br = Math.sin(this.t * 1.7);
      j.sp += br * 0.01;
      j.sLz -= br * 0.015;
      j.sRz += br * 0.015;
      j.cL += br * 0.02;
      j.cR -= br * 0.02;
      if (this.pose === "none" && !this.talking) {
        if (!this.anticsStep(j, dt)) this.idle(j, dt);
      }
    }
    if (moving || this.pose !== "none" || this.talking) this.stopAntic();
    // look at whoever the Npc wants to look at (the player), a little delayed like a real glance
    this.lookS += (this.look - this.lookS) * Math.min(1, dt * 3.5);
    j.hdy += moving ? 0 : this.lookS;

    switch (this.pose) {
      case "pranam":
      {
        // the hands rise apart, then the palms close slowly and press together (the user: "touch each other slowly")
        const k = Math.min(1, Math.max(0, (this.poseT - 0.35) / 0.9));
        this.namasteFor(j, k * k * (3 - 2 * k));
        j.hd = 0.28 * Math.min(1, this.poseT / 1.1);
        j.sp += 0.08;
        break;
      }
      case "clap": {
        // taali with the aarti: palms meet in front of the chest about twice a second
        const meet = 1 - Math.abs(Math.sin(this.t * Math.PI * 2.1 + this.clapPhase));
        j.sLx = -0.5; j.sLy = 0.18 + 0.36 * meet; j.eL = -1.7;
        j.sRx = -0.5; j.sRy = -0.18 - 0.36 * meet; j.eR = -1.7;
        j.hd = 0.08;
        j.cL = j.cR = -0.04 + 0.12 * (1 - meet); j.tL = j.tR = 0.1; j.fsL = j.fsR = -0.4;
        j.wdL = j.wdR = 0.25; j.wtL = j.wtR = 0;
        break;
      }
      case "bless":
        j.sRx = -0.55; j.sRy = -0.2; j.eR = -1.75; j.eRz = 0.1;
        j.hd = 0.05;
        // abhaya mudra: open palm raised, facing forward, fingers together and up
        j.cR = -0.05; j.tR = 0.1; j.wfR = -0.35; j.wtR = 1.2; j.wdR = 0.2; j.fsR = -0.75; // abhaya: fingers together
        break;
      case "aarti": {
        // The thali goes round clockwise in the traditional order: four circles at the deity's
        // feet, two at the navel, one at the face, then large circles over the whole form.
        const w = t * 4.0;
        const n = w / (Math.PI * 2);
        const k = Math.min(AARTI_ORDER.length - 1, Math.floor(n));
        const a = AARTI_ORDER[k];
        const b = AARTI_ORDER[Math.min(AARTI_ORDER.length - 1, k + 1)];
        const fr = n - Math.floor(n);
        const m = fr > 0.75 ? (1 - Math.cos(((fr - 0.75) / 0.25) * Math.PI)) / 2 : 0; // glide to the next height
        const centre = a[0] + (b[0] - a[0]) * m;
        const size = a[1] + (b[1] - a[1]) * m;
        j.sRx = centre - Math.cos(w) * 0.22 * size;
        j.sRy = -0.28 + Math.sin(w) * 0.3 * size;
        j.eR = -0.75 - Math.cos(w) * 0.1 * size;
        j.sp += 0.04;
        // left hand rings the ghanti, held up out to the side (clear of the circling thali)
        j.sLx = -0.55; j.sLy = 0.05; j.eL = -1.25 + Math.sin(t * 11) * 0.1;
        j.hd = 0.06 + Math.cos(w) * 0.03 * size; // eyes follow the flame
        // right hand holds the thali by its rim: palm down, thumb on top, fingers together under
        // the plate (AartiThali puts the rim there). Left hand a full fist round the ghanti's
        // handle, the thumb resting along it (a bigger thumb curl hooks it), the wrist ringing.
        // Tuned close up on Pandit-ji in the model studio.
        j.cR = 0.35; j.tR = 0; j.fsR = -0.8; j.wtR = 0.6; j.wfR = 0;
        j.cL = 1; j.tL = 0.15; j.fsL = -1; j.wfL = Math.sin(t * 11) * 0.25;
        break;
      }
      case "shoes": {
        // bend, lift one foot, pull the shoe off (or slip it on) with that hand; then the other foot
        const SH = 2.6;
        const win = (a: number, b: number) => (t > a && t < b ? Math.sin(((t - a) / (b - a)) * Math.PI) ** 2 : 0);
        const lean = win(0, SH);
        const l = win(0.25, 1.35);
        const rr = win(1.3, 2.4);
        // the foot comes up in front (thigh raised, shin hanging), the body folds over it and the
        // same-side hand goes down to the heel
        j.sp += 0.3 * lean + 0.3 * Math.max(l, rr);
        j.hd += 0.3 * lean;
        j.tLx = -1.05 * l; j.kL = 0.05 + 1.45 * l; j.aL = 0.4 * l;
        j.tRx = -1.05 * rr; j.kR = 0.05 + 1.45 * rr; j.aR = 0.4 * rr;
        j.sLx = -0.2 - 0.55 * l; j.eL = -0.15 - 0.35 * l; j.sLz -= 0.4 * rr; // left hand to the left heel; out for balance after
        j.sRx = -0.2 - 0.55 * rr; j.eR = -0.15 - 0.35 * rr; j.sRz += 0.4 * l;
        // fingers hook round the heel of the shoe while the hand is down there
        j.cL = REST_HAND.c + (0.75 - REST_HAND.c) * l; j.tL = 0.3 + 0.4 * l;
        j.cR = REST_HAND.c + (0.75 - REST_HAND.c) * rr; j.tR = 0.3 + 0.4 * rr;
        // the moment each hand is at the foot, the shoe comes off / goes on
        if (t > 0.8 && !this.shoeFlip[0]) {
          this.shoeFlip[0] = true;
          this.footwear(0, !this.shoeOff);
        }
        if (t > 1.85 && !this.shoeFlip[1]) {
          this.shoeFlip[1] = true;
          this.footwear(1, !this.shoeOff);
        }
        if (t > SH) {
          this.setPose("none");
          const done = this.shoeDone;
          this.shoeDone = null;
          done?.();
        }
        break;
      }
      case "talk":
        j.sRx = -0.2 + Math.sin(t * 2.7) * 0.12;
        j.eR = -1.0 + Math.sin(t * 3.4) * 0.3;
        j.sLx = -0.1 + Math.sin(t * 2.1 + 1) * 0.08;
        j.eL = -0.6 + Math.sin(t * 2.9 + 2) * 0.2;
        j.hd = Math.sin(t * 2.6) * 0.07;
        PersonModel.talkHands(j, t);
        break;
      case "wave":
        j.sRz = 2.5; j.sRx = -0.2; j.eRz = 0.35 * Math.sin(t * 9) - 0.2; j.eR = -0.25;
        // open hand, palm out, the wrist rocking with the wave
        j.cR = -0.08; j.tR = 0.05; j.wtR = 1.0; j.wdR = 0.3 * Math.sin(t * 9);
        j.fsR = 0.5 + 0.1 * Math.sin(t * 9 + 1); // fingers fanned wide
        break;
      case "give":
        j.sRx = -1.25; j.eR = -0.35; j.hd = 0.15;
        // offering with an open palm turned up (the left hand supports the right forearm: respect)
        j.cR = 0.12; j.tR = 0.15; j.wtR = 1.45; j.wfR = -0.1; j.fsR = -0.5; // a cupped, offering palm
        j.sLx = -0.6; j.sLy = -0.35; j.eL = -1.3; j.cL = 0.2; j.wtL = 0.6;
        break;
      case "push":
        // pushing a laari: leaning in, both hands round the handles at the hips, short swing
        j.sLx = -0.62 + Math.sin(this.phase) * 0.04; j.sRx = -0.62 - Math.sin(this.phase) * 0.04;
        j.sLz = -0.1; j.sRz = 0.1; j.eL = -0.55; j.eR = -0.55;
        j.sp += 0.14; j.hd -= 0.1;
        j.cL = j.cR = 0.85; j.tL = j.tR = 0.7; j.wtL = j.wtR = -0.6;
        break;
      case "call":
        // calling down the lane: one hand cupped beside the mouth, chin up
        j.sRx = -1.15; j.sRy = -0.55; j.sRz = 0.15; j.eR = -2.25;
        j.cR = 0.35; j.tR = 0.2; j.wtR = 0.9; j.wfR = -0.2; j.fsR = 0.2;
        j.hd = -0.12; j.hdy += Math.sin(t * 0.8) * 0.3;
        break;
      case "bench":
        // sitting on a bench: thighs on the seat, shins down, hands resting on the knees
        Object.assign(j, {
          hy: 0.6, hz: -0.02, tLx: -1.3, tRx: -1.3, tLy: -0.06, tRy: 0.06, kL: 1.3, kR: 1.3, aL: 0.02, aR: 0.02,
          // hands resting folded in the lap, loosely curled (tuned on Dadi and Arjun close up: the
          // old values held the hands up off the thighs, palms up and fingers spread)
          sLx: -0.45, sLz: 0.06, eL: -0.6, sRx: -0.45, sRz: -0.06, eR: -0.62, skirt: 0.85,
          cL: 0.5, cR: 0.5, tL: 0.3, tR: 0.3, fsL: -0.8, fsR: -0.8, wtL: 1.9, wtR: 1.9, wfL: 0.2, wfR: 0.2,
        });
        // sitting back against the bench: an elder's stoop eases (Dadi was folded over her lap)
        j.sp = (this.spec.stoop ?? 0) * 0.4 + 0.06 + Math.sin(this.t * 1.5) * 0.008;
        j.hd = 0.04;
        if (this.stick) {
          // an elder with a stick: it stands between the feet (putStick) and both hands rest on
          // its top, one over the other, knees together (tuned on Dadi in the model studio)
          Object.assign(j, {
            sLx: -0.85, sRx: -0.85, eL: -0.45, eR: -0.45, sLy: 0.38, sRy: -0.38, sLz: 0, sRz: 0,
            cL: 0.55, cR: 0.6, tL: 0.4, tR: 0.4, fsL: -0.8, fsR: -0.8, wtL: 0.3, wtR: 0.3, wfL: 0.35, wfR: 0.35,
            tLy: -0.02, tRy: 0.02,
          });
        }
        break;
      case "sit":
        // cross-legged (sukhasana), hands resting on the knees
        Object.assign(j, {
          hy: 0.16, tLx: -1.4, tRx: -1.4, tLy: -0.65, tRy: 0.65, kL: 0.2, kR: 0.2, kLz: 2.0, kRz: -2.0,
          sLx: -0.45, sLz: -0.28, eL: -0.35, sRx: -0.45, sRz: 0.28, eR: -0.35, skirt: 0.22,
          // hands resting on the knees in chin mudra: index curled to meet the thumb, the other
          // fingers loose, wrists dropped so the hands lie on the knees
          cL: 0.25, cR: 0.25, tL: 0.6, tR: 0.6, iL: -0.6, iR: -0.6, fsL: -0.4, fsR: -0.4, wfL: 0.6, wfR: 0.6,
        });
        j.sp = 0.04 + Math.sin(this.t * 0.9) * 0.01;
        j.hd = 0.08;
        if (this.breath >= 0) {
          // dhyana: tall spine, chest and shoulders rise with each breath in, chin slightly down
          j.sp = 0.01 - this.breath * 0.035;
          j.sLz -= this.breath * 0.05;
          j.sRz += this.breath * 0.05;
          j.hy += this.breath * 0.008;
          j.hd = 0.14 - this.breath * 0.04;
        }
        if (this.sitIdle && this.breath < 0) this.seatedIdle(j, dt);
        break;
      case "fallen":
        Object.assign(j, { hy: 0.13, hz: -0.5, hx: Math.PI / 2, sp: 0, hd: -0.3, sLz: -1.3, sRz: 1.3, sLx: -0.4, sRx: -0.4, eL: -0.6, eR: -0.6, tLy: -0.15, tRy: 0.15, kL: 0.4, kR: 0.1, cL: 0.15, cR: 0.15, wtL: -1.2, wtR: -1.2, wfL: -0.4, wfR: -0.4 });
        break;
    }
    if (this.talking && this.pose === "none") {
      j.eR = -0.7 + Math.sin(this.t * 3.1) * 0.25;
      j.sRx = -0.15;
      j.hd += Math.sin(this.t * 2.4) * 0.05;
      PersonModel.talkHands(j, this.t);
    }
    // walking someone across: that arm reaches out and down to their hand, swinging less
    if (this.holdHand < 0) {
      j.sLx = -0.22 + (j.sLx + 0.22) * 0.25;
      j.sLz = -0.36;
      j.eL = -0.42;
    } else if (this.holdHand > 0) {
      j.sRx = -0.22 + (j.sRx + 0.22) * 0.25;
      j.sRz = 0.36;
      j.eR = -0.42;
    }
    // a hand that holds someone's hand closes round theirs
    const H = HOLD_HAND;
    if (this.holdHand < 0) { j.cL = H.c; j.tL = H.t; j.fsL = H.fs; j.wtL = H.wt; }
    if (this.holdHand > 0) { j.cR = H.c; j.tR = H.t; j.fsR = H.fs; j.wtR = H.wt; }
    // carried things are gripped: briefcase handle or walking stick in the right hand
    if (this.grip && this.pose !== "pranam" && this.pose !== "dandavat" && this.pose !== "clap" && !this.stickDown) {
      j.cR = 0.9; j.tR = 0.8; j.iR = 0;
    }
    // development: joint values to try live from the console, e.g. game.player.model.tune = { wfR: 0.5 }
    if (this.tune) Object.assign(j, this.tune);
    this.apply(j, Math.min(1, dt * (this.pose === "fallen" ? 6 : 11)));
    this.animateCloth(moving ? speed : 0, swing, sw);
    this.animateMouth(dt);
  }

  /** Show a feeling on the face for a few seconds (fades in and out). */
  express(kind: Expression, seconds = 2.5) {
    this.expr = { kind, t: 0, len: seconds };
  }

  /** Where the face wants to be this frame: mood, what the body is doing, speech, a passing
   *  expression, blinks; then smoothed so it never snaps. */
  private faceStep(dt: number) {
    const f: FacePose = { lidL: 0.06, lidR: 0.06, jaw: 0, smile: 0, brow: 0, browIn: 0, ...this.mood };
    const set = (o: Partial<FacePose>, k = 1) => {
      for (const key of FACE_KEYS) if (o[key] !== undefined) f[key] += (o[key]! - f[key]) * k;
    };
    // what the body is doing
    const sit = this.sitAct?.kind;
    if (this.pose === "pranam" || this.pose === "dandavat") set({ lidL: 0.6, lidR: 0.6, smile: 0.3 });
    else if (this.pose === "bless") set({ smile: 0.45, lidL: 0.2, lidR: 0.2 });
    else if (this.pose === "aarti") set({ lidL: 0.25, lidR: 0.25, smile: 0.25, brow: 0.15 });
    else if (this.pose === "clap") set({ smile: 0.55 });
    else if (this.pose === "fallen") set(EXPRESSIONS.pain);
    else if (this.pose === "sit" && this.breath >= 0) set({ lidL: 0.92, lidR: 0.92, smile: 0.15, browIn: -0.1 });
    if (sit === "jap" || sit === "dhyana") set({ lidL: 0.85, lidR: 0.85, smile: 0.2 });
    else if (sit === "bless") set({ smile: 0.5 });
    else if (sit === "beg") set({ browIn: -0.8, brow: 0.35, smile: -0.2 });
    else if (sit === "namaste") set({ smile: 0.35, lidL: 0.4, lidR: 0.4 });
    else if (sit === "cough") set({ lidL: 0.7, lidR: 0.7, browIn: 0.5, jaw: 0.3 });
    else if (sit === "scratch" || sit === "rubKnee") set({ browIn: 0.35, lidL: 0.25, lidR: 0.25 });
    else if (sit === "wipe") set({ lidL: 0.5, lidR: 0.5, browIn: 0.3 });
    // speaking: the jaw moves with the syllables, the brows lift on the stressed words
    if (this.talking) {
      f.jaw = 0.12 + 0.45 * Math.abs(Math.sin(this.t * 13) * Math.sin(this.t * 7.3 + 1));
      f.brow += 0.3 * Math.max(0, Math.sin(this.t * 1.7));
    }
    // a passing feeling
    if (this.expr) {
      const e = this.expr;
      e.t += dt;
      if (e.t >= e.len) this.expr = null;
      else set(EXPRESSIONS[e.kind], Math.min(1, e.t / 0.3, (e.len - e.t) / 0.5));
    }
    // blinks every few seconds (sometimes twice), less often with the eyes half shut
    this.blinkIn -= dt;
    if (this.blinkIn <= 0 && this.blinkT < 0) {
      this.blinkT = 0;
      this.blinkIn = Math.random() < 0.15 ? 0.3 : 2 + Math.random() * 4.5;
    }
    if (this.blinkT >= 0) {
      this.blinkT += dt;
      const b = this.blinkT >= 0.16 ? 0 : Math.sin((this.blinkT / 0.16) * Math.PI);
      if (this.blinkT >= 0.16) this.blinkT = -1;
      f.lidL = Math.max(f.lidL, b);
      f.lidR = Math.max(f.lidR, b);
    }
    if (this.faceTune) set(this.faceTune);
    const k = Math.min(1, dt * 14);
    for (const key of FACE_KEYS) {
      // lids snap shut in a blink; everything else glides
      const fast = (key === "lidL" || key === "lidR") && f[key] > this.face[key];
      this.face[key] += (f[key] - this.face[key]) * (fast ? Math.min(1, dt * 40) : k);
    }
  }

  /** Seated life: breathing and a wandering gaze always, and every few seconds one small move. */
  private seatedIdle(j: J, dt: number) {
    j.sp += Math.sin(this.t * 1.1 + this.sitPhase) * 0.012;
    j.hdy += Math.sin(this.t * 0.23 + this.sitPhase) * 0.12;
    j.hd += Math.sin(this.t * 0.31 + this.sitPhase) * 0.03;
    const quiet = this.talking; // spoken to: hands back to the knees, attention on the speaker
    if (!this.sitAct) {
      this.sitWait -= dt;
      if (this.sitWait > 0 || quiet) return;
      const pool = SIT_MOVES[this.sitIdle!].filter((m) => m[0] !== this.sitLast);
      const [kind, lo, hi] = pool[Math.floor(Math.random() * pool.length)];
      this.sitLast = kind;
      this.sitAct = { kind, t: 0, len: lo + Math.random() * (hi - lo) };
    }
    const a = this.sitAct;
    a.t += dt;
    if (quiet) a.len = Math.min(a.len, a.t + 0.8);
    if (a.t >= a.len) {
      this.sitAct = null;
      this.sitWait = 4 + Math.random() * 6;
      return;
    }
    const k = Math.min(1, a.t / 0.9, (a.len - a.t) / 0.8);
    const e = k * k * (3 - 2 * k);
    const to = this.sitMove(a.kind, a.t, a.len, j);
    for (const key of Object.keys(to) as (keyof J)[]) j[key] = j[key] + ((to[key] as number) - j[key]) * e;
  }

  /** Target joints of a seated move at time t (blended over the sitting pose by the caller). */
  private sitMove(kind: string, t: number, len: number, j: J): Partial<J> {
    const S = Math.sin;
    switch (kind) {
      // ---- the sadhu
      case "jap": // telling the rudraksha mala at the chest, the thumb pulling a bead every beat
        return {
          sRx: -0.75, sRy: -0.15, sRz: 0.12, eR: -1.55, wtR: 0.9, wfR: 0.2, cR: 0.45, iR: 0.2,
          tR: 0.45 + 0.35 * Math.max(0, S(t * Math.PI * 2 * 1.3)), hd: 0.2, sp: j.sp + 0.02,
        };
      case "bless": // abhaya to whoever passes, a slow nod
        return { sRx: -0.55, sRy: -0.2, eR: -1.75, cR: -0.05, tR: 0.1, wfR: -0.35, wtR: 1.2, wdR: 0.2, fsR: -0.75, hd: 0.05 + 0.08 * S(t * 1.4) };
      case "beard": // strokes his beard, chin up a little
        return { sRx: -0.95, sRy: -0.25, eR: -2.05 + 0.18 * S(t * 2.6), wfR: 0.3 * S(t * 2.6), cR: 0.35, tR: 0.4, hd: -0.1 };
      case "dhyana": { // deep, slow breaths, eyes down
        const b = S(t * 0.9);
        return { sp: 0.01 - 0.03 * b, hd: 0.24, hdy: j.hdy * 0.3, sLz: j.sLz - 0.05 * b, sRz: j.sRz + 0.05 * b, hy: j.hy + 0.006 * b };
      }
      case "shoulders": { // rolls the stiffness out of his shoulders
        const r = 0.5 - 0.5 * Math.cos((t / len) * Math.PI * 4);
        return { sLz: j.sLz - 0.14 * r, sRz: j.sRz + 0.14 * r, sp: j.sp - 0.05 * r, hd: j.hd - 0.12 * r };
      }
      // ---- the poor man
      case "beg": // cupped hands held out to a passer-by, looking up at them
        return {
          sLx: -1.0, sRx: -1.0, sLy: 0.15, sRy: -0.15, eL: -0.6, eR: -0.6, wtL: 1.45, wtR: 1.45, wfL: -0.1, wfR: -0.1,
          cL: 0.15, cR: 0.15, tL: 0.15, tR: 0.15, fsL: -0.5, fsR: -0.5, hd: -0.12 + 0.05 * S(t * 2.2), sp: j.sp + 0.1,
        };
      case "namaste": {
        const q = { ...j };
        this.namasteFor(q);
        return { ...q, hd: 0.25, sp: j.sp + 0.08 };
      }
      case "scratch": // scratches his head
        return { sRx: -1.2, sRz: 0.75, eR: -2.4, wfR: 0.25 * S(t * 14), cR: 0.45, tR: 0.3, hd: 0.15, hdy: j.hdy - 0.2 };
      case "rubKnee": // rubs his aching knees
        return { sLx: -0.5 + 0.08 * S(t * 5), sRx: -0.5 - 0.08 * S(t * 5), eL: -0.35, eR: -0.35, sp: j.sp + 0.12, hd: 0.25 };
      case "bowl": // leans to his steel bowl and straightens it
        return { sp: j.sp + 0.35, sRx: -0.8, sRz: 0.1, eR: -0.25, hd: 0.35, wfR: 0.2 + 0.15 * S(t * 6), cR: 0.4, tR: 0.4 };
      case "cough": { // a dry cough into his fist
        const c = Math.abs(S(t * 9)) * Math.max(0, 1 - t / len);
        return { sRx: -1.15, sRy: -0.2, eR: -2.2, cR: 0.6, tR: 0.5, sp: j.sp + 0.06 + 0.07 * c, hd: 0.2 + 0.08 * c };
      }
      case "wipe": // wipes the sweat from his brow with his forearm
        return { sRx: -1.35, sRz: 0.35, sRy: -0.3 + 0.35 * S(t * 2), eR: -2.3, hd: -0.05, cR: 0.3 };
      // ---- both
      case "look": // watches the street: a slow turn one way, then the other
        return { hdy: j.hdy + 0.6 * S(t * 0.7), sp: j.sp - 0.02 };
    }
    return {};
  }

  /** Start (or, pressed again, end) meditation or a set of squats where he stands. */
  /** The warm-up (or other antic) playing now, if any. */
  get anticKind(): Antic | null {
    return this.antic?.kind ?? null;
  }

  /** End the current antic at once (hand-tuning panel). */
  stopAnticNow() {
    if (this.antic) this.stopAntic();
  }

  /** Keep the idle antics away for now (hand-tuning panel). */
  holdStill() {
    this.stillT = -1e9;
  }

  doAntic(kind: Antic) {
    if (!this.antics) return;
    if (this.antic?.kind === kind) return this.stopAntic();
    this.stopAntic();
    // sits in meditation until he moves (or ~5 minutes); squats: one set
    this.antic = { kind, t: 0, len: kind === "meditate" ? 300 : ANTIC_LEN[kind], cues: 0 };
    this.lastAntic = kind;
    if (kind === "meditate") this.onAntic?.("om");
  }

  private stopAntic() {
    this.stillT = 0;
    if (!this.antic) return;
    if (this.antic.kind === "hum" || this.antic.kind === "garba") this.onAntic?.("hum-end");
    if (this.antic.kind === "meditate") this.onAntic?.("om-end");
    this.antic = null;
  }

  /** Runs the current antic (choosing one after ~8 s of standing still). true = it set the pose. */
  private anticsStep(j: J, dt: number): boolean {
    if (!this.antics) {
      if (this.antic) this.stopAntic(); // a cutscene took over: end it (and its hum) now
      return false;
    }
    this.stillT += dt;
    if (!this.antic) {
      if (this.stillT < 8) return false;
      const pool = ANTICS.filter((a) => a !== this.lastAntic);
      const kind = pool[Math.floor(Math.random() * pool.length)];
      this.lastAntic = kind;
      this.antic = { kind, t: 0, len: ANTIC_LEN[kind], cues: 0 };
      if (kind === "hum" || kind === "garba") this.onAntic?.("hum");
    }
    const a = this.antic;
    a.t += dt;
    if (a.t >= a.len) {
      this.stopAntic();
      this.stillT = 4 + Math.random() * 3; // next one comes a little sooner
      return false;
    }
    const t = a.t;
    // in and out of the antic over ~0.8 s (1.4 s for the low ones)
    const ramp = a.kind === "squat" || a.kind === "meditate" ? 1.4 : 0.8;
    const k = Math.min(1, t / ramp, (a.len - t) / ramp);
    const e = k * k * (3 - 2 * k);
    const to = this.anticPose(a, t, j);
    for (const key of Object.keys(to) as (keyof J)[]) j[key] = j[key] + ((to[key] as number) - j[key]) * e;
    return true;
  }

  /** The target joints of an antic at time t (blended over the standing pose by the caller). */
  private anticPose(a: { kind: Antic; t: number; len: number; cues: number }, t: number, j: J): Partial<J> {
    const S = this.hipY;
    switch (a.kind) {
      case "hum": {
        // humming a tune: head sways with it, weight rocks, fingers tap the beat on the thigh,
        // one foot keeps time
        const beat = t * Math.PI * 2 * 1.6;
        return {
          hdy: Math.sin(beat / 4) * 0.18, hd: -0.05 + Math.sin(beat / 2) * 0.05,
          hy: j.hy - 0.01 - Math.abs(Math.sin(beat / 2)) * 0.01, kL: 0.1 + Math.max(0, Math.sin(beat / 4)) * 0.12,
          sp: j.sp - 0.03, sRx: -0.05, eR: -0.25, cR: REST_HAND.c + Math.max(0, Math.sin(beat)) * 0.4,
          wfR: Math.max(0, Math.sin(beat)) * 0.3, toeR: Math.max(0, Math.sin(beat)) * 0.35,
          sLx: 0.05, eL: -0.3, cL: REST_HAND.c,
        };
      }
      case "squat": {
        // desi squat: heels flat, knees wide, forearms resting on the knees, looking about;
        // now and then the right hand idly draws in the dust
        const T = 0.42 * (S / 0.92), th = 1.95, kn = 2.5;
        const drop = T * (Math.cos(th) + Math.cos(th - kn));
        const draw = Math.max(0, Math.sin(t * 0.7 - 1.5));
        return {
          hy: S - T * 2 + drop, hz: -T * (Math.sin(th) + Math.sin(th - kn)) * 0.9, sp: 0.55, hd: -0.35 + Math.sin(t * 0.5) * 0.1,
          hdy: Math.sin(t * 0.37) * 0.5,
          tLx: -th, tRx: -th, tLy: -0.38, tRy: 0.38, kL: kn, kR: kn, aL: kn - th - 0.1, aR: kn - th - 0.1,
          sLx: -0.75, sLz: -0.12, eL: -0.9, cL: 0.45, wfL: 0.4,
          sRx: -0.75 - draw * 0.35, sRz: 0.12, eR: -0.9 + draw * 0.55, cR: 0.45 - draw * 0.2, iR: draw * 0.9, wfR: 0.4 + draw * 0.3,
          skirt: 0.5,
        };
      }
      case "meditate": {
        // sits down cross-legged, closes the eyes and breathes slow and deep
        const br = Math.sin(t * 0.9);
        return {
          hy: 0.16, tLx: -1.4, tRx: -1.4, tLy: -0.65, tRy: 0.65, kL: 0.2, kR: 0.2, kLz: 2.0, kRz: -2.0, aL: 0, aR: 0,
          sLx: -0.45, sLz: -0.28 - br * 0.04, eL: -0.35, sRx: -0.45, sRz: 0.28 + br * 0.04, eR: -0.35, skirt: 0.22,
          cL: 0.25, cR: 0.25, tL: 0.6, tR: 0.6, iL: -0.6, iR: -0.6, fsL: -0.4, fsR: -0.4, wfL: 0.6, wfR: 0.6,
          sp: 0.01 - br * 0.035, hd: 0.14 - br * 0.04,
        };
      }
      case "armCircles": {
        const w = t * 4.2;
        return {
          sLz: -1.45 + Math.sin(w) * 0.25, sLx: Math.cos(w) * 0.5, sRz: 1.45 - Math.sin(w) * 0.25, sRx: Math.cos(w) * 0.5,
          eL: -0.05, eR: -0.05, cL: REST_HAND.c, cR: REST_HAND.c, tL: 0.2, tR: 0.2, fsL: REST_HAND.fs, fsR: REST_HAND.fs, hd: -0.02,
        };
      }
      case "sideBend": {
        // reaches up and over to one side, then the other (hips stay square)
        const side = Math.sin(((t - 0.6) / (a.len - 1.2)) * Math.PI * 2);
        const l = Math.max(0, side), r = Math.max(0, -side);
        return {
          sRz: 0.08 + 2.7 * l, sRx: -0.15 * l, eR: -0.15, sLz: -0.08 - 2.7 * r, sLx: -0.15 * r, eL: -0.15,
          hx: 0, sp: j.sp + 0.02, hdy: 0, hd: -0.05,
          // the spine has no side bend: let the hips sway out the other way to sell it
          hz: 0, tLy: -0.05 * l, tRy: 0.05 * r, cL: REST_HAND.c, cR: REST_HAND.c, tL: 0.2, tR: 0.2, fsL: REST_HAND.fs, fsR: REST_HAND.fs,
        };
      }
      case "toeTouch": {
        // bends forward with straight knees, fingers toward the toes, holds, rolls back up
        const down = Math.sin(Math.min(1, t / (a.len - 0.8)) * Math.PI);
        return {
          hx: 1.15 * down, hz: -0.12 * down, sp: 0.35 * down, hd: 0.25 * down,
          sLx: -1.0 * down, sRx: -1.0 * down, sLz: -0.05, sRz: 0.05, eL: -0.05, eR: -0.05,
          // hx tips the legs with the hips: thighs turn back by the same so the legs stay planted
          tLx: -1.15 * down, tRx: -1.15 * down, aL: 0, aR: 0, cL: REST_HAND.c, cR: REST_HAND.c, tL: 0.2, tR: 0.2, fsL: REST_HAND.fs, fsR: REST_HAND.fs,
        };
      }
      case "twist": {
        // hands on the hips, upper body turns side to side (the head leads the look)
        const w = Math.sin(t * 2.4);
        return {
          sLx: 0.15, sLz: -0.55, eL: -1.7, sRx: 0.15, sRz: 0.55, eR: -1.7, wtL: -0.6, wtR: -0.6, cL: 0.35, cR: 0.35,
          hdy: w * 0.85, sLy: w * 0.3, sRy: w * 0.3, tLy: w * 0.12, tRy: w * 0.12, hd: 0,
        };
      }
      case "neckRoll": {
        const w = t * 1.8;
        return { hd: Math.sin(w) * 0.32, hdy: Math.cos(w) * 0.55, sLz: -0.12, sRz: 0.12, sLx: 0.05, sRx: 0.05 };
      }
      case "stretch": {
        // a big stretch with the fingers laced overhead, up on the toes, then a yawn
        const up = Math.sin(Math.min(1, t / (a.len - 0.6)) * Math.PI);
        return {
          sLx: -2.95 * up, sRx: -2.95 * up, sLy: 0.25 * up, sRy: -0.25 * up, eL: -0.25, eR: -0.25,
          wtL: 1.3 * up, wtR: 1.3 * up, cL: REST_HAND.c, cR: REST_HAND.c, tL: 0.25, tR: 0.25, fsL: REST_HAND.fs, fsR: REST_HAND.fs, hd: -0.35 * up, sp: -0.08 * up,
          aL: 0.35 * up, aR: 0.35 * up, hy: j.hy + 0.035 * up, toeL: 0.5 * up, toeR: 0.5 * up,
        };
      }
      case "kneeLift": {
        // marching high knees on the spot, arms pumping
        const w = t * 6.5;
        const l = Math.max(0, Math.sin(w)), r = Math.max(0, -Math.sin(w));
        return {
          tLx: -1.35 * l, kL: 1.5 * l + 0.05, aL: 0.4 * l, tRx: -1.35 * r, kR: 1.5 * r + 0.05, aR: 0.4 * r,
          sLx: 0.45 * l - 0.45 * r, sRx: 0.45 * r - 0.45 * l, eL: -1.4, eR: -1.4, cL: 0.75, cR: 0.75, tL: 0.6, tR: 0.6,
          hy: j.hy + 0.02 * (l + r), sp: j.sp + 0.03,
        };
      }
      case "garba": {
        // a few garba steps to his own hum: step-together, turn the body, clap on the beat
        const beat = 1.45; // beats per second
        const b = t * beat;
        const ph = (b % 2) / 2; // a two-beat step
        const meet = Math.max(0, Math.cos(b * Math.PI * 2)) ** 6;
        const due = Math.min(Math.floor(b), Math.floor((a.len - 1) * beat));
        while (a.cues < due) {
          a.cues++;
          this.onAntic?.("clap"); // palms meet on each whole beat
        }
        const sideStep = Math.sin(ph * Math.PI * 2);
        return {
          tLx: -0.35 * Math.max(0, sideStep), kL: 0.6 * Math.max(0, sideStep) + 0.12, tRx: -0.35 * Math.max(0, -sideStep), kR: 0.6 * Math.max(0, -sideStep) + 0.12,
          aL: 0.3 * Math.max(0, sideStep), aR: 0.3 * Math.max(0, -sideStep),
          hy: j.hy - 0.03, sp: j.sp + 0.12 * Math.abs(sideStep), hdy: sideStep * 0.25, hd: 0.05,
          sLx: -0.6 - 0.4 * Math.abs(sideStep), sLy: 0.2 + 0.36 * meet, eL: -1.5, sRx: -0.6 - 0.4 * Math.abs(sideStep), sRy: -0.2 - 0.36 * meet, eR: -1.5,
          sLz: -0.25 * sideStep, sRz: -0.25 * sideStep, cL: REST_HAND.c, cR: REST_HAND.c, fsL: REST_HAND.fs, fsR: REST_HAND.fs, wdL: 0.25, wdR: 0.25,
        };
      }
    }
  }

  /** Small life-like gestures while standing: weight shifts, clasped hands, looking around,
   * mala japa (priest), adjusting the pallu and leaning on the stick (elder). */
  private idle(j: J, dt: number) {
    this.idleT += dt;
    if (this.idleT > this.idleNext) {
      this.idleT = 0;
      this.idleGesture = Math.floor(Math.random() * 4);
      this.idleNext = IDLE_LEN[this.idleGesture] + 2 + Math.random() * 5;
    }
    // a gesture rises slowly (about 1.8 s), is held, and comes back as slowly: unhurried, like
    // someone with time on their hands (it used to go up and down in 3.6 s, which looked jerky)
    const dur = IDLE_LEN[this.idleGesture] ?? 5;
    const u = this.idleGesture >= 0 ? Math.min(1, this.idleT / dur) : 1;
    const ramp = Math.min(1, this.idleT / 1.8, (dur - this.idleT) / 1.8);
    const k = this.idleGesture >= 0 && this.idleT < dur ? Math.max(0, ramp) ** 2 * (3 - 2 * Math.max(0, ramp)) : 0;
    const t = this.t;
    if (this.idleKind === "elder") {
      j.sp += 0.07; // stooped, leaning on the stick
      j.sRx = -0.32; j.eR = -0.5; j.sRz = 0.12; // right hand on the stick
      j.kL += 0.06; j.kR += 0.06;
    }
    if (this.idleKind === "priest") {
      // mala japa: right hand at the chest, beads slipping through the fingers
      j.sRx = -0.42; j.sRy = -0.35; j.eR = -1.85 + Math.sin(t * 5.5) * 0.05; j.sRz = 0.05;
    }
    const blend = (to: Partial<J>) => {
      for (const key of Object.keys(to) as (keyof J)[]) j[key] = j[key] + ((to[key] as number) - j[key]) * k;
    };
    switch (this.idleGesture) {
      case 0: // weight shift onto one leg
        blend({ kL: j.kL + 0.2, hy: j.hy - 0.012, sp: j.sp + 0.02, hd: j.hd + 0.04 });
        break;
      case 1:
        if (this.idleKind === "priest") blend({ sLx: -0.35, sLy: 0.55, sLz: 0, eL: -1.95, sRx: -0.35, sRy: -0.55, sRz: 0, eR: -1.95, hd: 0.12 });
        else if (this.idleKind === "elder") blend({ sLx: -2.2, sLy: 0.5, sLz: -0.2, eL: -2.0, hd: 0.08 }); // adjusts the pallu
        else blend({ sLx: -0.3, sLy: 0.4, eL: -1.15, sRx: -0.3, sRy: -0.4, eR: -1.15 }); // hands clasped in front
        break;
      case 2: // looks around
        j.hdy += Math.sin(u * Math.PI * 2) * 0.55 * Math.sin(Math.PI * u);
        j.hd += 0.04 * k;
        break;
      case 3:
        if (this.idleKind === "elder") blend({ sLx: 0.35, sLz: -0.1, eL: -1.3, sp: j.sp + 0.06 }); // hand on the aching back
        else if (this.idleKind === "priest") blend({ sLx: -1.25, sLy: 0.7, eL: -2.15, hd: -0.03 }); // straightens the angavastram
        else {
          // strokes his chin, thinking: the elbow bends first so the hand comes up close to the body
          // (not out on a straight arm), and while it's held the fingers work the stubble a little.
          // (This was a rub of the back of the neck, but without an upper-arm twist in the rig the hand
          // could only reach over the top of the head or up beside it, like a salute or a wave.)
          const r = Math.max(0, Math.min(1, ramp * 1.7));
          const kE = r * r * (3 - 2 * r);
          j.eR += (-2.45 + Math.sin(t * 2.6) * 0.06 * k - j.eR) * kE;
          j.eRz += (-0.65 - j.eRz) * kE;
          j.wfR += (0.35 - j.wfR) * kE;
          j.wtR += (-1.25 - j.wtR) * kE;
          j.cR += (0.45 - j.cR) * kE;
          blend({ sRx: -1.0, sRy: -0.25, sRz: 0.4, hd: 0.06, hdy: j.hdy - 0.12 });
        }
        break;
    }
  }

  private skirtHalves(node: (name: string, parent: TransformNode | null) => TransformNode): [TransformNode, TransformNode] {
    if (!this.skL) {
      this.skL = node("skirtL", this.skirtNode);
      this.skR = node("skirtR", this.skirtNode);
    }
    return [this.skL, this.skR!];
  }

  private animateCloth(speed: number, swing: number, sw: number) {
    const t = this.t;
    const v = Math.min(speed, 4.5);
    const breeze = Math.sin(t * 1.3) * 0.035 + Math.sin(t * 3.1 + 1.7) * 0.015;
    const bounce = Math.abs(Math.cos(this.phase)) * 0.05 * Math.min(v, 2);
    this.clothBack.rotation.set(v * 0.09 + breeze + bounce, 0, Math.sin(this.phase) * 0.06 * swing);
    this.clothFront.rotation.set(-0.02 + v * 0.03 - breeze * 0.7, 0, Math.sin(this.phase + 0.5) * 0.08 * swing + breeze * 0.4);
    this.pleats.rotation.set(-Math.abs(sw) * 0.45 + breeze * 0.6 + v * 0.03, 0, sw * 0.12);
    // the skirt trails, sways with the hips and flares as the legs part
    const flare = 1 + Math.abs(sw) * 0.14;
    this.skirtNode.rotation.set(v * 0.035 + breeze * 0.4, 0, Math.sin(this.phase) * 0.045 * swing);
    this.skirtNode.scaling.x *= flare;
    this.skirtNode.scaling.z *= 1 + Math.abs(sw) * 0.08;
  }

  private animateMouth(dt: number) {
    const target = this.talking ? 0.3 + 1.5 * Math.abs(Math.sin(this.t * 13) * Math.sin(this.t * 7.3 + 1)) : 0.2;
    this.mouth.scaling.y += (target - this.mouth.scaling.y) * Math.min(1, dt * 25);
  }

  private apply(target: J, k: number) {
    const j = this.j ?? target;
    for (const key of KEYS) j[key] = j === target ? target[key] : j[key] + (target[key] - j[key]) * k;
    this.j = j;
    this.hips.position.set(0, j.hy, j.hz);
    this.hips.rotation.set(j.hx, j.py, j.pr);
    this.spine.rotation.set(j.sp, j.tw, j.sz);
    this.head.rotation.set(j.hd, j.hdy, 0);
    // a worn Blender body with a wide saree / robe / kameez: arms hang a touch outward so the hands
    // stay outside the cloth (not while binding: the skin is detached then)
    const ao = this.skin ? this.armOut : 0;
    this.shL.rotation.set(j.sLx, j.sLy, j.sLz - ao);
    this.shR.rotation.set(j.sRx, j.sRy, j.sRz + ao);
    this.elL.rotation.set(j.eL, 0, j.eLz);
    this.elR.rotation.set(j.eR, 0, j.eRz);
    this.thL.rotation.set(j.tLx, j.tLy, 0);
    this.thR.rotation.set(j.tRx, j.tRy, 0);
    this.knL.rotation.set(j.kL, 0, j.kLz);
    this.knR.rotation.set(j.kR, 0, j.kRz);
    this.anL.rotation.x = j.aL;
    this.anR.rotation.x = j.aR;
    this.skirtNode.scaling.set(1 + (1 - j.skirt) * 0.9, j.skirt, 1 + (1 - j.skirt) * 0.9);
    // cloth carried by the legs (less of it once seated: then the skirt is squashed instead)
    const f = Math.max(0, (j.skirt - 0.3) / 0.7);
    const clampA = (a: number) => Math.max(-1.1, Math.min(0.8, a));
    if (this.skL && this.skR) {
      this.skL.rotation.set(clampA(j.tLx * 0.82 + Math.max(0, j.kL) * 0.14) * f, 0, -Math.max(0, -j.tLx) * 0.06 * f);
      this.skR.rotation.set(clampA(j.tRx * 0.82 + Math.max(0, j.kR) * 0.14) * f, 0, Math.max(0, -j.tRx) * 0.06 * f);
    }
    const ahead = Math.min(j.tLx, j.tRx, 0);
    const behind = Math.max(j.tLx, j.tRx, 0);
    const kneeBack = Math.max(j.kL, j.kR, 0);
    if (this.hemF && this.hemB) {
      this.hemF.rotation.x = clampA(ahead * 0.85) * f;
      this.hemB.rotation.x = clampA(behind * 0.75 + kneeBack * 0.12) * f;
    }
    if (this.skF && this.skB) {
      // a long saree hem: the knee leads it more than the thigh does
      this.skF.rotation.x = clampA(ahead * 0.7) * f;
      this.skB.rotation.x = clampA(behind * 0.55 + kneeBack * 0.16) * f;
    }
    this.skin?.update(this.shoesOn, this.j, this.face, Wind.gust);
  }

  setPose(p: Pose) {
    if (p !== this.pose) {
      if (this.pose === "dandavat" && p !== "dandavat" && this.poseDone) {
        const done = this.poseDone;
        this.poseDone = null;
        done();
      }
      this.pose = p;
      this.poseT = 0;
      this.putStick();
    }
  }

  /** The walking stick while its owner sits: where it was in the hand (null while in the hand). */
  private stickDown: { parent: Node | null; pos: Vector3 } | null = null;

  /**
   * Sitting down, an elder doesn't keep the stick in the fist (it went diagonally through her lap):
   * on a bench it stands between her feet under both hands, sitting on the ground it lies beside her. Standing
   * up, it goes back in the hand.
   */
  private putStick() {
    const st = this.props.find((m) => m.name.endsWith("_stick"));
    if (!st) return;
    const seat = this.pose === "bench" ? "bench" : this.pose === "sit" ? "ground" : null;
    if (!seat) {
      if (this.stickDown) {
        st.parent = this.stickDown.parent;
        st.position.copyFrom(this.stickDown.pos);
        st.rotationQuaternion = null;
        st.rotation.setAll(0);
        this.stickDown = null;
      }
      return;
    }
    this.stickDown ??= { parent: st.parent, pos: st.position.clone() };
    st.parent = this.root;
    // ends of the stick in the person's own frame (+x their right, +z forward), metres
    const [a, b] =
      seat === "bench"
        ? [new Vector3(0, 0.01, 0.55), new Vector3(0, 0.78, 0.43)] // between the feet, both hands on top
        : [new Vector3(0.42, 0.02, 0.35), new Vector3(0.4, 0.02, -0.5)]; // lying alongside
    const d = b.subtract(a);
    const len = d.length();
    st.position.copyFrom(a.add(b).scale(0.5));
    st.rotationQuaternion ??= new Quaternion();
    Quaternion.FromUnitVectorsToRef(Vector3.Up(), d.scale(1 / len), st.rotationQuaternion);
  }

  /** True while a full-body pose is playing that must not be interrupted by walking. */
  get busy() {
    return this.pose === "dandavat" || this.pose === "shoes";
  }

  get position(): Vector3 {
    return this.root.position;
  }

  /** Development only: joint overrides applied on top of the current pose every frame. */
  tune: Partial<J> | null = null;

  /** The joints as last applied (smoothed): the model studio shows them. */
  get joints(): Readonly<J> {
    return this.j;
  }

  /** Meshes that were showing when the person was hidden (null = not hidden). */
  private shown: AbstractMesh[] | null = null;

  /**
   * Hide or show the whole person (getting into a car). Showing restores exactly what was showing
   * before: the stand-in body stays hidden under a Blender body (it used to come back too, so
   * Arjun had two bodies after leaving the car or the hospital).
   */
  setVisible(v: boolean) {
    if (!v) {
      if (this.shown) return; // already hidden: keep the first record
      this.shown = this.root.getChildMeshes().filter((m) => m.isVisible);
      for (const m of this.shown) m.isVisible = false;
    } else if (this.shown) {
      for (const m of this.shown) if (!m.isDisposed()) m.isVisible = true;
      this.shown = null;
    }
  }

  meshes(): AbstractMesh[] {
    return this.skin ? [...this.skin.meshes, ...this.props] : [this.body];
  }
}

/** Cast of characters (stand-ins). */
export const CAST: Record<string, PersonSpec> = {
  arjun: {
    name: "Arjun",
    glb: "arjun",
    skin: SKIN.wheatish,
    top: "#521209", // rust-red casual shirt, sleeves rolled (Blender body: outfit "casual")
    lower: "#17171b", // charcoal pant
    lowerStyle: "pants",
    hair: "short",
    hairColour: "#15110e",
    beard: "#2a1f18",
    beardStyle: "stubble",
    topLength: 0,
    extras: ["kalava"],
  },
  priest: {
    glb: "pandit",
    name: "Pandit-ji",
    skin: SKIN.medium,
    top: "#f1e6cf",
    bareChest: true,
    lower: "#f1e6cf",
    lowerStyle: "dhoti",
    hair: "shikha",
    hairColour: "#1b1714",
    accent: "#e67e22",
    build: 1.08,
    height: 1.67,
    stoop: 0.04,
    extras: ["tripundra", "janeu", "mala", "shawl"],
  },
  sadhu: {
    glb: "sadhu",
    name: "Sadhu Baba",
    skin: SKIN.deep,
    top: "#c8641d",
    lower: "#c8641d",
    lowerStyle: "robe",
    hair: "jata",
    hairColour: "#7d6e5c", // ash-brown matted jata
    beard: "#ece7db",
    beardStyle: "long",
    accent: "#a04000",
    build: 0.92,
    stoop: 0.06,
    extras: ["tripundra", "mala", "shawl"],
  },
  dadi: {
    glb: "dadi",
    name: "Dadi",
    skin: SKIN.brown,
    top: "#a93226",
    lower: "#1f7a8c",
    lowerStyle: "saree",
    hair: "bun",
    hairColour: "#c9c5bd",
    height: 1.5,
    female: true,
    stoop: 0.22,
    accent: "#f4d03f",
    extras: ["bindi", "pallu", "glasses", "stick"],
  },
  walletMan: {
    glb: "mehta",
    name: "Mehta-bhai",
    skin: SKIN.medium,
    top: "#aed6f1",
    lower: "#34495e",
    lowerStyle: "pants",
    hair: "short",
    hairColour: "#1c1c1c",
    beard: "#1c1c1c",
    beardStyle: "stubble",
    build: 1.12,
    extras: ["tilak", "glasses"],
  },
  chaiwala: {
    glb: "ramesh",
    name: "Ramesh Chaiwala",
    skin: SKIN.brown,
    top: "#ecf0f1",
    lower: "#7f8c8d",
    lowerStyle: "pants",
    hair: "short",
    hairColour: "#141414",
    beard: "#1e1e1e",
    accent: "#e74c3c",
    extras: ["gamcha"],
  },
  flowerSeller: {
    glb: "kamla",
    name: "Kamla-ben",
    skin: SKIN.brown,
    top: "#f1c40f",
    lower: "#8e44ad",
    lowerStyle: "saree",
    hair: "bun",
    hairColour: "#121212",
    height: 1.55,
    female: true,
    accent: "#f39c12",
    extras: ["bindi", "pallu"],
  },
  dairyman: {
    glb: "gopal",
    name: "Gopal-bhai",
    skin: SKIN.medium,
    top: "#fdfefe",
    lower: "#fdfefe",
    lowerStyle: "pants",
    hair: "short",
    hairColour: "#202020",
    beard: "#202020",
    build: 1.15,
    topLength: 0.4,
    extras: ["tilak"],
  },
};

/** How far (rad) each Blender body's arms hang out to clear its lower garment. */
const ARM_OUT: Record<string, number> = {
  kamla: 0.13, dadi: 0.12, lady_saree1: 0.13, lady_saree2: 0.14, sadhu: 0.1,
  lady_salwar1: 0.09, lady_salwar2: 0.1, student_girl: 0.05, pandit: 0.06,
  biz_bundi: 0.08, shop_kurta: 0.07, gopal: 0.07,
};

/** Per-body correction to the pranam hands (added to `namaste`): every Blender body has its own shoulders, arm
 *  length, hand size and arm-out, so the same angles left some bodies' palms 3–4 cm apart and others' fingers
 *  crossing. Each was solved in the model studio by measuring the skin, so the heels of the palms, palms, thumbs
 *  and fingers meet (within ~1–2 cm at the index tips) with the hands at heart height. `oz`: the same for the
 *  arms stretched out beyond the head in the dandavat (how far they come in, so the palms just press). */
type NamasteFix = Partial<Record<"sx" | "sy" | "sz" | "e" | "wt" | "wf" | "wd" | "c" | "oz", number>>;
const NAMASTE_FIX: Record<string, NamasteFix> = {
  arjun: { wd: -0.02 },
  pandit: { sx: -0.1, sz: 0.07, e: -0.01, wt: 0.09, wf: 0.03, wd: 0.09, c: -0.02, oz: 0.016 },
  kamla: { sx: -0.09, sy: 0.08, sz: -0.02, e: -0.02, wt: 0.01, wd: -0.06, c: -0.09, oz: -0.004 },
  dadi: { sx: -0.09, sy: 0.12, sz: 0.01, e: -0.09, wt: 0.13, wf: 0.04, wd: -0.12, c: -0.01, oz: 0.004 },
  ramesh: { sx: -0.01, sz: 0.01, wd: 0.03, oz: 0.004 },
  mehta: { sx: -0.01, sz: 0.01, wt: 0.06, wf: -0.01, wd: -0.02, c: -0.02, oz: 0.004 },
  gopal: { sx: -0.03, sz: 0.04, e: 0.01, wt: 0.02, wf: -0.15, wd: -0.13, c: -0.09 },
  sadhu: { sx: -0.13, sy: 0.01, sz: 0.09, e: 0.03, wt: 0.1, wd: -0.1, oz: 0.02 },
  lady_saree1: { sx: -0.12, sy: 0.01, sz: 0.04, e: 0.03, wt: -0.04, wf: -0.14, wd: -0.22, c: -0.06, oz: -0.008 },
  lady_saree2: { sx: -0.12, sy: 0.07, sz: -0.02, e: 0.01, wf: 0.08, wd: 0.01, c: -0.08 },
  lady_salwar1: { sx: -0.03, sy: 0.07, sz: 0.09, e: -0.03, wt: -0.08, wf: 0.01, wd: -0.06, c: -0.09, oz: -0.012 },
  lady_salwar2: { sx: -0.1, sy: -0.04, sz: 0.1, e: 0.04, wt: -0.04, wf: -0.06, c: -0.07, oz: -0.004 },
  student_girl: { sx: -0.04, sy: 0.03, sz: 0.05, e: -0.01, wt: -0.14, wf: -0.15, wd: -0.12, c: -0.06, oz: -0.016 },
  young_man: { sy: 0.01, sz: -0.04, e: -0.01, wt: 0.05, wf: -0.03, wd: -0.15, c: 0.01, oz: -0.008 },
  biz_tie: { sx: 0.03, sy: 0.01, e: -0.01, wt: 0.03, wf: -0.1, wd: -0.14, c: -0.02 },
  biz_bundi: { sx: -0.07, sz: 0.06, e: 0.02, wt: 0.02, wf: -0.16, wd: -0.15, c: -0.07, oz: 0.008 },
  shop_halfshirt: { sx: -0.07, sz: 0.05, e: -0.03, wt: 0.14, wf: -0.1, wd: -0.22, c: 0.03, oz: 0.012 },
  shop_kurta: { sx: -0.04, sy: 0.06, sz: -0.03, wt: 0.04, wf: 0.04, wd: -0.05, c: -0.04, oz: 0.008 },
  // the street folk's Blender bodies (2026-12-15): palms within about a centimetre, like Arjun's
  poor_elder: { sy: 0.03 },
  labourer: {},
  school_boy: { sy: 0.02 },
  school_girl: { sy: -0.08 },
  tourist_m: { sy: 0.04 },
  tourist_f: { sy: -0.02 },
  tourist_m2: { sy: -0.01 },
};

/** Random townsfolk for crowds: every face, body, skin tone and outfit differs. */
export function randomTownsperson(R: () => number, i: number): PersonSpec {
  const pick = <T,>(a: T[]) => a[Math.floor(R() * a.length)];
  const vary = (amt: number) => 1 + (R() * 2 - 1) * amt;
  const tops = ["#e74c3c", "#3498db", "#f1c40f", "#1abc9c", "#ecf0f1", "#9b59b6", "#e67e22", "#2ecc71", "#fdebd0", "#5d6d7e", "#a93226", "#117a65", "#d4ac0d", "#f5cba7", "#85c1e9"];
  const female = R() > 0.5;
  // a guaranteed mix: one in five is an elder, and shirt colours rotate so neighbours differ
  const old = i % 5 === 3 || R() < 0.06;
  const top = tops[(i * 7 + Math.floor(R() * 2)) % tops.length];
  // skin anywhere from fair-wheatish to deep brown, weighted to the middle
  const skin = skinTone(Math.min(1, Math.max(0, (R() + R() + R()) / 3 + (R() - 0.5) * 0.3)), R() - 0.5);
  const greyHair = old ? pick(["#8a8580", "#c9c5bd"]) : R() < 0.08 ? "#4a3a2e" : pick(["#141210", "#1c1612", "#231a14"]);
  const face = {
    w: vary(0.08), jaw: vary(0.12), chin: vary(0.2), nose: vary(0.18), noseTip: vary(0.2), eye: vary(0.12),
    eyeGap: vary(0.08), brow: vary(0.3), ear: vary(0.15), cheek: vary(0.18), lip: vary(0.15), neck: 1,
  };
  const thin = R();
  const build = 0.84 + thin * 0.34; // 0.84 thin .. 1.18 heavy
  const belly = build > 1.06 && R() > 0.3 ? (build - 1.0) * 5 : 0;
  const extras: NonNullable<PersonSpec["extras"]> = [];
  if (old && R() > 0.4) extras.push("glasses");
  if (female) {
    const saree = old ? R() > 0.15 : R() > 0.45;
    extras.push("bindi");
    if (saree) extras.push("pallu");
    return {
      name: `Townsperson${i}`,
      skin, top, face, build,
      lower: saree ? pick(tops) : pick(["#2c3e50", "#1b2631", "#566573", "#7b241c"]),
      lowerStyle: saree ? "saree" : "pants",
      hair: saree ? "bun" : "long",
      hairColour: greyHair,
      female: true,
      topLength: saree ? 0 : 0.3,
      height: 1.47 + R() * 0.17 - (old ? 0.03 : 0),
      stoop: old ? 0.04 + R() * 0.08 : 0,
      accent: saree ? pick(["#f4d03f", "#c0392b", "#ecf0f1", "#1e8449"]) : undefined,
      extras,
    };
  }
  const kurta = R() > 0.6;
  if (R() > 0.7) extras.push("tilak");
  const hair: PersonSpec["hair"] = old && R() > 0.4 ? "bald" : "short";
  const beardRoll = R();
  return {
    name: `Townsperson${i}`,
    skin, top, face, build, belly,
    lower: pick(["#2c3e50", "#34495e", "#7f8c8d", "#566573", "#d5c4a1", "#1b2631"]),
    lowerStyle: "pants",
    hair,
    hairColour: greyHair,
    beard: beardRoll > 0.3 ? (old ? greyHair : pick(["#1e1a17", "#16120f"])) : undefined,
    beardStyle: beardRoll > 0.75 ? "moustache" : beardRoll > 0.5 ? "stubble" : "full",
    topLength: kurta ? 0.32 : 0,
    height: 1.6 + R() * 0.2 - (old ? 0.03 : 0),
    stoop: old ? 0.03 + R() * 0.06 : 0,
    extras,
  };
}
