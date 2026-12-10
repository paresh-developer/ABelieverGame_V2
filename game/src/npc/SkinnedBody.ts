import "@babylonjs/loaders/glTF";
import {
  AbstractMesh,
  AssetContainer,
  BoundingInfo,
  Color3,
  LoadAssetContainerAsync,
  Matrix,
  Quaternion,
  Scene,
  StandardMaterial,
  Texture,
  TransformNode,
  Vector3,
  Mesh,
  VertexBuffer,
  type FloatArray,
} from "@babylonjs/core";
import { adminSettings } from "../admin/settings";
import { retintAtlas } from "../admin/skinShift";

/**
 * A Blender character (MPFB body, baked to one atlas, ~8k triangles) worn over a PersonModel.
 *
 * The PersonModel keeps doing all the animation (walk, run, pranam, sitting, holding hands, shoes):
 * its joints are still posed every frame, only its blocky body is hidden. Each frame the matching
 * MPFB bones copy those joints' rotations (pelvis also its position). Hands, fingers, thumbs and
 * toes are posed on top of their rest pose from the person's hand state (curl, wrist, twist, toes),
 * each about a bend axis found from the skeleton itself when the body is bound. The GLB was exported posed like the PersonModel's standing pose, so a
 * single offset per bone, measured once in that pose, maps one skeleton onto the other.
 */

export interface PersonRig {
  root: TransformNode;
  hips: TransformNode;
  spine: TransformNode;
  head: TransformNode;
  shL: TransformNode;
  elL: TransformNode;
  shR: TransformNode;
  elR: TransformNode;
  thL: TransformNode;
  knL: TransformNode;
  anL: TransformNode;
  thR: TransformNode;
  knR: TransformNode;
  anR: TransformNode;
  palmL: TransformNode;
  palmR: TransformNode;
  hipY: number;
}

/** Hand and foot detail the PersonModel animates (angles: see PersonModel's joint set). */
export interface HandPose {
  cL: number; cR: number; tL: number; tR: number; iL: number; iR: number;
  fsL?: number; fsR?: number;
  wfL: number; wfR: number; wdL: number; wdR: number; wtL: number; wtR: number;
  toeL: number; toeR: number;
}

/** A bone bent about fixed axes of its own rest frame: local = R(axis, angle)... x rest. */
interface Bend {
  node: TransformNode;
  rest: Matrix; // rest local rotation
  axes: Vector3[]; // in the bone's own frame
}

/** Per finger segment: how far (rad) it bends at full curl (base, middle, tip). */
const SEG = [1.15, 1.45, 0.95];
/** Index .. pinky: the little finger curls more than the index (a relaxed hand's natural cascade). */
const FINGERS: [string, number][] = [["index", 0.85], ["middle", 1.0], ["ring", 1.12], ["pinky", 1.25]];
/** Index .. pinky: each finger's angle (rad, + toward the thumb) from the middle finger, in the
 *  palm's plane, for spread -1 (together), 0 (relaxed) and 1 (fanned). The fingers are aimed at these
 *  angles from their measured rest angles, so a splayed Blender rest hand doesn't leak through. */
const FAN: [number, number, number][] = [
  [0.03, 0.12, 0.38],
  [0, 0, 0],
  [-0.03, -0.1, -0.3],
  [-0.08, -0.24, -0.62],
];
const fanAt = (f: number, s: number) => {
  const [a, b, c] = FAN[f];
  return s < 0 ? b + (b - a) * s : b + (c - b) * s;
};

/** MPFB game_engine bone ← PersonModel joint (and whether it also takes the joint's position). */
const MAP: [string, keyof PersonRig, boolean][] = [
  ["pelvis", "hips", true],
  ["spine_01", "spine", false],
  ["head", "head", false],
  ["upperarm_l", "shL", false],
  ["lowerarm_l", "elL", false],
  ["upperarm_r", "shR", false],
  ["lowerarm_r", "elR", false],
  ["thigh_l", "thL", false],
  ["calf_l", "knL", false],
  ["foot_l", "anL", false],
  ["thigh_r", "thR", false],
  ["calf_r", "knR", false],
  ["foot_r", "anR", false],
];

/**
 * Limb bones aimed along the rig's limb at bind time (bone → its child bone, joint → its child
 * joint): the Blender rest pose has relaxed, bent elbows that the rig's poses don't expect.
 */
const AIM: Record<string, [string, keyof PersonRig, keyof PersonRig]> = {
  upperarm_l: ["lowerarm_l", "shL", "elL"],
  lowerarm_l: ["hand_l", "elL", "palmL"],
  upperarm_r: ["lowerarm_r", "shR", "elR"],
  lowerarm_r: ["hand_r", "elR", "palmR"],
  thigh_l: ["calf_l", "thL", "knL"],
  calf_l: ["foot_l", "knL", "anL"],
  thigh_r: ["calf_r", "thR", "knR"],
  calf_r: ["foot_r", "knR", "anR"],
};

let lowTextures = false;
/** Phones: the light bodies (<id>_lo.glb, ~2500 triangles) with half-resolution atlases.
 *  Call before characters load. */
export function setCharacterTextures(low: boolean) {
  lowTextures = low;
}
const file = (id: string) => (lowTextures ? `${id}_lo` : id);

const containers = new Map<string, Promise<AssetContainer>>();
const materials = new Map<string, { atlas: StandardMaterial; detail: StandardMaterial }>();

function load(scene: Scene, id: string) {
  let p = containers.get(id);
  if (!p) {
    p = LoadAssetContainerAsync(`assets/characters/${file(id)}.glb`, scene).then((c) => {
      loosenSkirts(c.meshes.filter((m): m is Mesh => m instanceof Mesh));
      return c;
    });
    containers.set(id, p);
  }
  return p;
}

/**
 * Skirts (saree, lehenga, robe) are lofted tubes that the Blender script weights wholly to the
 * pelvis: rigid, so a walking leg swings out through the front and a seated thigh goes straight
 * through. Below the hips their weight is shared out to the legs here, once per model: the
 * further down, the more each side follows the thigh on its side (and, below the knee, the shin),
 * while the middle front and back follow both thighs equally and so stay closed. The cloth then
 * moves with the legs, drapes over the lap when seated and hangs with the shins.
 * Works in the mesh's own (bind) space: leg landmarks are found from the body's own vertices.
 */
function loosenSkirts(meshes: Mesh[]) {
  type Data = { mesh: Mesh; pos: FloatArray; idx: FloatArray; wts: FloatArray; b: number[] };
  const all: Data[] = [];
  for (const mesh of meshes) {
    const sk = mesh.skeleton;
    const pos = mesh.getVerticesData(VertexBuffer.PositionKind);
    const idx = mesh.getVerticesData(VertexBuffer.MatricesIndicesKind);
    const wts = mesh.getVerticesData(VertexBuffer.MatricesWeightsKind);
    if (!sk || !pos || !idx || !wts) continue;
    const b = ["pelvis", "thigh_l", "thigh_r", "calf_l", "calf_r"].map((n) => sk.getBoneIndexByName(n));
    if (b.some((x) => x < 0)) continue;
    all.push({ mesh, pos, idx, wts, b });
  }
  // landmarks from the legs' own skin (all meshes, in the shared bind space): thigh centroids give
  // the side-to-side axis, the top of the thighs' influence the hip crease, the shins' the knee
  const cL = new Vector3(), cR = new Vector3();
  let nL = 0, nR = 0, topL = -Infinity, topR = -Infinity, knee = -Infinity;
  for (const { pos, idx, wts, b } of all) {
    for (let i = 0; i < pos.length / 3; i++) {
      if (wts[i * 4] < 0.6) continue;
      const bi = idx[i * 4];
      const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
      if (bi === b[1]) { cL.addInPlaceFromFloats(x, y, z); nL++; topL = Math.max(topL, y); }
      else if (bi === b[2]) { cR.addInPlaceFromFloats(x, y, z); nR++; topR = Math.max(topR, y); }
      else if (bi === b[3] || bi === b[4]) knee = Math.max(knee, y);
    }
  }
  if (nL < 20 || nR < 20 || !isFinite(knee)) return;
  cL.scaleInPlace(1 / nL);
  cR.scaleInPlace(1 / nR);
  const hipTop = Math.min(topL, topR);
  const span = hipTop - knee;
  if (!(span > 0.05)) return;
  const mid = cL.add(cR).scale(0.5);
  const axis = cL.subtract(cR);
  const half = axis.length() / 2;
  axis.normalize();
  for (const { mesh, pos, idx, wts, b } of all) {
    const [pelvis, thL, thR, caL, caR] = b;
    let changed = 0;
    for (let i = 0; i < pos.length / 3; i++) {
      if (idx[i * 4] !== pelvis || wts[i * 4] < 0.99) continue;
      const y = pos[i * 3 + 1];
      const h = (hipTop - 0.02 - y) / span; // 0 at the hip crease, 1 at the knee
      if (h <= 0) continue;
      const side = ((pos[i * 3] - mid.x) * axis.x + (y - mid.y) * axis.y + (pos[i * 3 + 2] - mid.z) * axis.z) / (half * 1.6);
      const sL = 0.5 + 0.5 * Math.max(-1, Math.min(1, side)); // 1 = all left, 0 = all right
      const u = Math.min(1, h);
      const follow = 0.82 * u * u * (3 - 2 * u); // smoothstep: none at the waist, most by the knee
      const shin = Math.max(0, Math.min(1, (h - 1) / 0.7)) * 0.55; // the part of it carried by a shin
      // only the nearer shin carries cloth; both thighs share the rest by side
      const left = sL >= 0.5;
      const wP = 1 - follow;
      let wL = follow * sL;
      let wR = follow * (1 - sL);
      const wC = follow * shin;
      if (left) wL -= wC;
      else wR -= wC;
      idx[i * 4] = pelvis;
      idx[i * 4 + 1] = thL;
      idx[i * 4 + 2] = thR;
      idx[i * 4 + 3] = left ? caL : caR;
      const sum = wP + Math.max(0, wL) + Math.max(0, wR) + wC;
      wts[i * 4] = wP / sum;
      wts[i * 4 + 1] = Math.max(0, wL) / sum;
      wts[i * 4 + 2] = Math.max(0, wR) / sum;
      wts[i * 4 + 3] = wC / sum;
      changed++;
    }
    if (!changed) continue;
    mesh.setVerticesData(VertexBuffer.MatricesIndicesKind, idx, false, 4);
    mesh.setVerticesData(VertexBuffer.MatricesWeightsKind, wts, false, 4);
  }
}

function mats(scene: Scene, id: string) {
  let m = materials.get(id);
  if (m) return m;
  const atlas = new StandardMaterial(`${id}_atlas`, scene);
  atlas.diffuseTexture = new Texture(`assets/characters/${file(id)}_atlas${lowTextures ? "_512" : ""}.jpg`, scene, { invertY: false });
  atlas.specularColor = new Color3(0.07, 0.07, 0.07);
  atlas.specularPower = 24;
  atlas.backFaceCulling = false; // single-layer cloth (kurta hem, dhoti, saree) seen from inside
  atlas.twoSidedLighting = true; // ...lit as its own side, not as the dark back of the outside
  const detail = new StandardMaterial(`${id}_detail`, scene);
  const dt = new Texture(`assets/characters/${file(id)}_detail${lowTextures ? "_256" : ""}.png`, scene, { invertY: false });
  dt.hasAlpha = true;
  detail.diffuseTexture = dt;
  detail.useAlphaFromDiffuseTexture = false; // alpha test (cut-out hair cards, cornea)
  detail.alphaCutOff = 0.45;
  detail.specularColor = new Color3(0.12, 0.12, 0.12);
  detail.backFaceCulling = false;
  m = { atlas, detail };
  materials.set(id, m);
  // the player's skin tone as set on the admin page (nothing to do unless it was changed)
  if (id === "arjun") {
    const sk = adminSettings().skin;
    if (sk.tone || sk.warm) void retintAtlas(scene, atlas, sk.tone, sk.warm);
  }
  return m;
}

interface Driven {
  node: TransformNode;
  joint: TransformNode;
  full: boolean;
  offset: Matrix;
  restPos: Vector3;
  /** Unmapped ancestors between this bone and the previous mapped one (top-down), refreshed first. */
  chain: TransformNode[];
}

export class SkinnedBody {
  readonly meshes: AbstractMesh[] = [];
  private driven: Driven[] = [];
  private hands: { wrist: Bend; fingers: Bend[][]; thumb: Bend[]; restFan: number[] }[] = [];
  /** Seconds, for the fingers' small idle drift; each person drifts out of step with the others. */
  private clock = 0;
  private readonly seed = Math.random() * 10;
  private toes: Bend[] = [];
  private mA = new Matrix();
  private mB = new Matrix();
  private mC = new Matrix();
  private shoes: AbstractMesh[] = [];
  private tmpL = new Matrix();
  private tmpW = new Matrix();
  private tmpI = new Matrix();
  private s = new Vector3();
  private q = new Quaternion();
  private t = new Vector3();

  private constructor(
    readonly root: TransformNode,
    private rig: PersonRig,
  ) {}

  /**
   * Load the character's GLB (once per id) and dress the rig with it. `standing` must put the
   * rig into its standing pose for the duration of the call it is given (the binding moment).
   */
  static async create(scene: Scene, id: string, rig: PersonRig, standing: (bind: () => void) => void, meta: unknown) {
    const container = await load(scene, id);
    const inst = container.instantiateModelsToScene((n) => `${rig.root.name}_${n}`, false, { doNotInstantiate: true });
    const root = inst.rootNodes[0] as TransformNode;
    const body = new SkinnedBody(root, rig);
    const m = mats(scene, id);
    for (const mesh of root.getChildMeshes(false)) {
      const placeholder = mesh.material;
      const name = placeholder?.name ?? "";
      mesh.material = name.includes("detail") ? m.detail : m.atlas;
      placeholder?.dispose(true, true);
      if (name.includes("shoes")) body.shoes.push(mesh);
      mesh.receiveShadows = true;
      mesh.isPickable = false;
      mesh.metadata = meta;
      // poses (dandavat, sitting) move far from the rest pose: a fixed, generous box for culling
      mesh.setBoundingInfo(new BoundingInfo(new Vector3(-1.6, -0.6, -1.6), new Vector3(1.6, 2.4, 1.6)));
      body.meshes.push(mesh);
    }
    root.parent = rig.root;
    root.position.setAll(0);
    standing(() => body.bind());
    return body;
  }

  private bind() {
    const rig = this.rig;
    const nodes = new Map<string, TransformNode>();
    for (const n of this.root.getDescendants(false) as TransformNode[]) nodes.set(n.name, n);
    const byBone = (bone: string) => {
      for (const [name, n] of nodes) if (name === `${rig.root.name}_${bone}` || name.endsWith(`_${bone}`) || name === bone) return n;
      return undefined;
    };
    // scale the body so its hips sit where the rig's hips are (legs then reach the ground)
    rig.root.computeWorldMatrix(true);
    const pelvis = byBone("pelvis");
    if (!pelvis) throw new Error("GLB has no pelvis bone");
    this.refresh(pelvis);
    const rootInv = rig.root.getWorldMatrix().clone().invert();
    const pelvisY = Vector3.TransformCoordinates(pelvis.getAbsolutePosition(), rootInv).y;
    const k = rig.hipY / Math.max(0.3, pelvisY);
    this.root.scaling.scaleInPlace(k);
    // reference: both skeletons standing
    const mapped = new Set<TransformNode>();
    for (const [bone, key, full] of MAP) {
      const node = byBone(bone);
      const joint = rig[key] as TransformNode;
      if (!node) continue;
      this.refresh(node);
      this.refresh(joint);
      const aim = AIM[bone];
      const child = aim && byBone(aim[0]);
      if (aim && child) this.aim(node, child, rig[aim[1]] as TransformNode, rig[aim[2]] as TransformNode);
      const offset = node.getWorldMatrix().multiply(joint.getWorldMatrix().clone().invert());
      const chain: TransformNode[] = [];
      for (let a = node.parent as TransformNode | null; a && !mapped.has(a); a = a.parent as TransformNode | null) {
        chain.unshift(a);
        if (a === this.root) break;
      }
      node.rotationQuaternion ??= Quaternion.FromEulerVector(node.rotation);
      this.driven.push({ node, joint, full, offset, restPos: node.position.clone(), chain });
      mapped.add(node);
    }
    try {
      this.bindHands(byBone);
    } catch (e) {
      console.warn("hands not rigged", e); // bodies without finger bones keep their rest hands
      this.hands = [];
      this.toes = [];
    }
  }

  /** Find each hand's and foot's bend axes from the skeleton standing at rest. */
  private bindHands(byBone: (b: string) => TransformNode | undefined) {
    const P = (b: string) => {
      const n = byBone(b);
      if (!n) throw new Error("no bone " + b);
      this.refresh(n);
      return n.getAbsolutePosition().clone();
    };
    const rootW = this.rig.root.getWorldMatrix();
    const fwd = Vector3.TransformNormal(new Vector3(0, 0, 1), rootW).normalize();
    const up = Vector3.TransformNormal(new Vector3(0, 1, 0), rootW).normalize();
    const bend = (bone: string, axesW: Vector3[]): Bend => {
      const node = byBone(bone)!;
      this.refresh(node);
      node.rotationQuaternion ??= Quaternion.FromEulerVector(node.rotation);
      const inv = node.getWorldMatrix().clone().invert();
      const rest = new Matrix();
      node.rotationQuaternion.toRotationMatrix(rest);
      return { node, rest, axes: axesW.map((a) => Vector3.TransformNormal(a, inv).normalize()) };
    };
    for (const sd of ["l", "r"]) {
      const H = P(`hand_${sd}`);
      const M1 = P(`middle_01_${sd}`);
      const handDir = M1.subtract(H).normalize();
      // flex axis from the fingers' own rest curl (they curl toward the palm)
      const sum = new Vector3();
      const fingerAxes: Vector3[] = [];
      for (const [f] of FINGERS) {
        const p1 = P(`${f}_01_${sd}`), p2 = P(`${f}_02_${sd}`), p3 = P(`${f}_03_${sd}`);
        const ax = Vector3.Cross(p2.subtract(p1), p3.subtract(p2));
        fingerAxes.push(ax.length() > 1e-6 ? ax.normalize() : ax);
        if (ax.length() > 1e-6) sum.addInPlace(sum.length() > 0 && Vector3.Dot(sum, ax) < 0 ? ax.scale(-1) : ax);
      }
      if (sum.length() < 1e-6) {
        // straight rest fingers: assume the palm faces the thigh
        const local = Vector3.TransformCoordinates(H, rootW.clone().invert());
        const medial = Vector3.TransformNormal(new Vector3(-Math.sign(local.x || 1), 0, 0), rootW).normalize();
        sum.copyFrom(Vector3.Cross(handDir, medial));
      }
      const flexW = sum.normalize();
      const palmN = Vector3.Cross(flexW, handDir).normalize(); // the way the fingers curl to
      // twist (+ = supinate: palm turns forward from hanging at the side)
      const twistW = handDir.clone();
      if (Vector3.Dot(Vector3.Cross(twistW, palmN), fwd) < 0) twistW.scaleInPlace(-1);
      // deviation (+ = toward the thumb)
      const T1 = P(`thumb_01_${sd}`);
      const thumbSide = T1.subtract(H);
      thumbSide.subtractInPlace(handDir.scale(Vector3.Dot(thumbSide, handDir)));
      const devW = palmN.clone();
      if (Vector3.Dot(Vector3.Cross(devW, handDir), thumbSide) < 0) devW.scaleInPlace(-1);
      const wrist = bend(`hand_${sd}`, [flexW, devW, twistW]);
      // each finger's rest angle from the middle finger in the palm's plane (+ toward the thumb)
      // (the palm's plane from the knuckle line: the fingers' bend axes tilt out of it)
      const fanN = Vector3.Cross(P(`index_01_${sd}`).subtract(P(`pinky_01_${sd}`)), handDir).normalize();
      const inPalm = (v: Vector3) => v.subtract(fanN.scale(Vector3.Dot(v, fanN))).normalize();
      const midDir = inPalm(P(`middle_02_${sd}`).subtract(M1));
      const thumbWay = inPalm(thumbSide);
      // spread axis: + swings a finger toward the thumb (pose() turns the opposite way to a
      // quaternion about the same axis: measured on Arjun close up)
      const test = midDir.applyRotationQuaternion(Quaternion.RotationAxis(fanN, 0.1));
      const spreadW = Vector3.Dot(test.subtract(midDir), thumbWay) >= 0 ? fanN.scale(-1) : fanN;
      const fanOf = (f: string) => {
        const d = inPalm(P(`${f}_02_${sd}`).subtract(P(`${f}_01_${sd}`)));
        const a = Math.acos(Math.max(-1, Math.min(1, Vector3.Dot(d, midDir))));
        return Vector3.Dot(d.subtract(midDir), thumbWay) >= 0 ? a : -a;
      };
      const restFan = FINGERS.map(([f]) => fanOf(f));
      const fingers = FINGERS.map(([f], k) => {
        const a = fingerAxes[k].length() > 0 && Vector3.Dot(fingerAxes[k], flexW) > 0.3 ? fingerAxes[k] : flexW;
        // the knuckle also swings sideways in the palm's plane (spread); the other joints only bend
        return [1, 2, 3].map((n) => bend(`${f}_0${n}_${sd}`, n === 1 ? [a, spreadW] : [a]));
      });
      // calibrate: a knuckle's swing isn't exactly in the palm's plane (part of it twists the finger),
      // so aim each finger straight along the middle one, measure where it lands and correct; then
      // back to rest
      for (let it = 0; it < 3; it++) {
        FINGERS.forEach((_, k) => k !== 1 && this.pose(fingers[k][0], [0, -restFan[k]]));
        FINGERS.forEach(([f], k) => k !== 1 && (restFan[k] += fanOf(f)));
      }
      for (const segs of fingers) this.pose(segs[0], [0, 0]);
      // thumb: curls across toward the palm's centre
      const t1 = T1, t2 = P(`thumb_02_${sd}`), t3 = P(`thumb_03_${sd}`);
      const toward = H.add(M1).scale(0.5).subtract(t2);
      let tAx = Vector3.Cross(t2.subtract(t1), t3.subtract(t2));
      if (tAx.length() < 1e-6) tAx = Vector3.Cross(t3.subtract(t2), toward);
      tAx.normalize();
      if (Vector3.Dot(Vector3.Cross(tAx, t3.subtract(t2)), toward) < 0) tAx.scaleInPlace(-1);
      // the thumb's base also swings out, away from the index, as the hand opens (devW: + toward the thumb side)
      const thumb = [1, 2, 3].map((n) => bend(`thumb_0${n}_${sd}`, n === 1 ? [tAx, spreadW] : [tAx]));
      this.hands.push({ wrist, fingers, thumb, restFan });
    }
    // toes: bend up (dorsiflex) at the ball of the foot
    const toeAx = Vector3.Cross(fwd, up).normalize();
    for (const sd of ["l", "r"]) if (byBone(`ball_${sd}`)) this.toes.push(bend(`ball_${sd}`, [toeAx]));
  }

  /** local = R(axis0, a0) x R(axis1, a1) x ... x rest (row vectors: applied in the bone's own frame). */
  private pose(b: Bend, angles: number[]) {
    this.mA.copyFrom(b.rest);
    for (let i = angles.length - 1; i >= 0; i--) {
      if (angles[i] === 0) continue;
      Matrix.RotationAxisToRef(b.axes[i], angles[i], this.mB);
      this.mB.multiplyToRef(this.mA, this.mC);
      this.mA.copyFrom(this.mC);
    }
    Quaternion.FromRotationMatrixToRef(this.mA, b.node.rotationQuaternion!);
  }

  private poseHands(h: HandPose) {
    for (let side = 0; side < this.hands.length; side++) {
      const H = this.hands[side];
      const L = side === 0;
      const c = Math.max(-0.2, Math.min(1.05, L ? h.cL : h.cR));
      const t = Math.max(-0.1, Math.min(1, L ? h.tL : h.tR));
      const ix = L ? h.iL : h.iR;
      this.pose(H.wrist, [L ? h.wfL : h.wfR, L ? h.wdL : h.wdR, L ? h.wtL : h.wtR]);
      // spread closes as the hand curls (a fist has its fingers together)
      // (the MPFB rest hand is already splayed: below 0 closes the fingers in from it)
      const cc = Math.max(0, Math.min(1, c));
      const sp = Math.max(-1, Math.min(1, (L ? h.fsL : h.fsR) ?? -0.45)) * (1 - cc) - 0.6 * cc;
      // life: relaxed hands are never quite still (tiny, slow, out-of-step finger drift); none in
      // a fist or a held mudra, where the hand is set
      const life = Math.max(0, 1 - Math.abs(c - 0.3) * 2.2) * 0.045;
      for (let f = 0; f < H.fingers.length; f++) {
        // the index can come straight out of the curl (pointing) or curl in further (mudra)
        const cf = (f === 0 ? (ix >= 0 ? c * (1 - ix) : c + (1 - c) * -ix * 0.9) : c) * FINGERS[f][1];
        const drift = life * Math.sin(this.clock * (1.1 + f * 0.23) + f * 1.7 + side * 2.3 + this.seed);
        const segs = H.fingers[f];
        this.pose(segs[0], [(cf + drift) * SEG[0], fanAt(f, sp) - H.restFan[f]]);
        for (let k = 1; k < 3; k++) this.pose(segs[k], [(cf + drift) * SEG[k]]);
      }
      this.pose(H.thumb[0], [t * 0.35, Math.max(0, sp) * 0.45 * (1 - 0.6 * Math.max(0, t))]);
      this.pose(H.thumb[1], [t * 0.6]);
      this.pose(H.thumb[2], [t * 0.75]);
    }
    for (let i = 0; i < this.toes.length; i++) this.pose(this.toes[i], [-(i === 0 ? h.toeL : h.toeR)]);
  }

  /** Turn a bone about its head so that it points the way the rig's joint → child joint does. */
  private aim(node: TransformNode, child: TransformNode, joint: TransformNode, jointChild: TransformNode) {
    this.refresh(child);
    this.refresh(jointChild);
    const P = node.getAbsolutePosition().clone();
    const from = child.getAbsolutePosition().subtract(P).normalize();
    const to = jointChild.getAbsolutePosition().subtract(joint.getAbsolutePosition()).normalize();
    const q = new Quaternion();
    Quaternion.FromUnitVectorsToRef(from, to, q);
    const R = new Matrix();
    q.toRotationMatrix(R);
    const world = node.getWorldMatrix().multiply(Matrix.Translation(-P.x, -P.y, -P.z)).multiply(R).multiply(Matrix.Translation(P.x, P.y, P.z));
    const local = world.multiply((node.parent as TransformNode).getWorldMatrix().clone().invert());
    local.decompose(this.s, this.q, this.t);
    node.rotationQuaternion = this.q.clone();
    this.refresh(child);
  }

  /** Recompute a node's world matrix with fresh ancestors. */
  private refresh(n: TransformNode) {
    const up: TransformNode[] = [];
    for (let a: TransformNode | null = n; a; a = a.parent as TransformNode | null) up.unshift(a);
    for (const a of up) a.computeWorldMatrix(true);
  }

  /** Follow the rig (call after the PersonModel has posed its joints). */
  update(shoesOn: boolean, hands?: HandPose) {
    const rig = this.rig;
    rig.root.computeWorldMatrix(true);
    // the rig's joints, parents first (MAP order is parent-first on the PersonModel side)
    for (const [, key] of MAP) {
      const j = rig[key] as TransformNode;
      j.computeWorldMatrix(true);
    }
    for (const d of this.driven) {
      for (const a of d.chain) a.computeWorldMatrix(true);
      // target world = offset x joint world; local = world x inverse(parent world)
      d.offset.multiplyToRef(d.joint.getWorldMatrix(), this.tmpW);
      (d.node.parent as TransformNode).getWorldMatrix().invertToRef(this.tmpI);
      this.tmpW.multiplyToRef(this.tmpI, this.tmpL);
      this.tmpL.decompose(this.s, this.q, this.t);
      d.node.rotationQuaternion!.copyFrom(this.q);
      d.node.position.copyFrom(d.full ? this.t : d.restPos);
      d.node.computeWorldMatrix(true);
    }
    if (hands && this.hands.length) {
      // fingers only matter close up: beyond ~14 m (9 m on phones) the hands keep their last pose
      const cam = this.root.getScene().activeCamera;
      const far = lowTextures ? 81 : 196;
      if (!cam || Vector3.DistanceSquared(cam.globalPosition, this.root.getAbsolutePosition()) < far) {
        this.clock = performance.now() / 1000;
        this.poseHands(hands);
      }
    }
    for (const m of this.shoes) m.setEnabled(shoesOn);
  }

  dispose() {
    this.root.dispose(false, false);
  }
}
