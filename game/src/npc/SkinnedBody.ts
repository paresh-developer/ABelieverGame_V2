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
  TransformNode,
  Vector3,
  Mesh,
  VertexBuffer,
  type FloatArray,
} from "@babylonjs/core";
import { adminSettings } from "../admin/settings";
import { gpuTexture } from "../core/ktx2";
import { retintAtlas } from "../admin/skinShift";
import { CharacterLight } from "../core/CharacterLight";
import { clothFloorOn, watchClothFloor } from "./clothFloor";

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
  pL?: number; pR?: number;
  fsL?: number; fsR?: number;
  wfL: number; wfR: number; wdL: number; wdR: number; wtL: number; wtR: number;
  toeL: number; toeR: number;
}

/** The face, each 0 at rest: lids 1 = shut, below 0 wide open; jaw 1 = open (talking reaches ~0.5); smile -1
 *  (corners down) .. 1 (a laugh goes past 1); brow -1 (lowered) .. 1 (raised); browIn -1 (worried, inner ends up)
 *  .. 1 (frown). The rest is 0 when left out: browSide + raises the left brow and lowers the right (a sceptic's
 *  brow), smileSide + lifts the left corner more (a smirk), cheek 1 = cheeks up and the lower lids with them (a
 *  laughing squint), lipUp 1 = upper lip off the teeth (grin, snarl), oh 1 = corners drawn in (a round "oh"). */
export interface FacePose {
  lidL: number; lidR: number; jaw: number; smile: number; brow: number; browIn: number;
  browSide?: number; smileSide?: number; cheek?: number; lipUp?: number; oh?: number;
}

/** Full-range angles (rad) of the face bones (the export places them: see 15_game_export.py 2b). */
// (smile, brows, cheeks and lip widened for the user's expression sheet: the old range read as barely moved)
const FACE_MAX = { lid: 0.46, jaw: 0.2, browUp: 0.13, browTilt: 0.26, smileUp: 0.24, smileBack: 0.16, cheek: 0.22, lipUp: 0.3 };

/** A bone bent about fixed axes of its own rest frame: local = R(axis, angle)... x rest. */
interface Bend {
  node: TransformNode;
  rest: Matrix; // rest local rotation
  axes: Vector3[]; // in the bone's own frame
}

/** Per finger segment: how far (rad) it bends at full curl (base, middle, tip). */
const SEG = [1.15, 1.45, 0.95];
/** The most a finger's knuckle bends (rad), whatever the curl and the little finger's cascade ask. */
const KNUCKLE_MAX = 1.25;
/** Index .. pinky: how far (rad) each finger's hinge is tilted so it draws in toward the middle
 *  finger as it curls (none for the middle finger; signed by which side of it the finger lies). */
const CONVERGE = [0.17, 0, 0.11, 0.2];
const CONVERGE_SIGN = -1;
/** Index .. pinky: the little finger curls more than the index (a relaxed hand's natural cascade). */
const FINGERS: [string, number][] = [["index", 0.85], ["middle", 1.0], ["ring", 1.12], ["pinky", 1.25]];
/** Index .. pinky: each finger's angle (rad, + toward the thumb) from the middle finger, in the
 *  palm's plane, for spread -1 (together), 0 (relaxed) and 1 (fanned). The fingers are aimed at these
 *  angles from their measured rest angles, so a splayed Blender rest hand doesn't leak through.
 *  "Together" angles each finger in a little toward the middle one: these fingers are slimmer than
 *  the knuckle spacing, so parallel fingers showed a gap between each pair (a splayed look). */
const FAN: [number, number, number][] = [
  [-0.06, 0.12, 0.38],
  [0, 0, 0],
  [0.04, -0.1, -0.3],
  [0.05, -0.24, -0.62],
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
/** Whether the light (phone) bodies are in use. */
export const isLowTextures = () => lowTextures;
const file = (id: string) => (lowTextures ? `${id}_lo` : id);

const containers = new Map<string, Promise<AssetContainer>>();
/** Tests (tests/bones.test.ts): read the bodies from somewhere other than the server, and leave their textures
 *  out (a headless engine has no GPU). Never set in the game. */
export const bodySource: { load: ((scene: Scene, file: string) => Promise<AssetContainer>) | null; noTextures: boolean } = {
  load: null,
  noTextures: false,
};
const materials = new Map<string, { atlas: StandardMaterial; detail: StandardMaterial }>();

function load(scene: Scene, id: string) {
  let p = containers.get(id);
  if (!p) {
    p = (bodySource.load ? bodySource.load(scene, file(id)) : LoadAssetContainerAsync(`assets/characters/${file(id)}.glb`, scene)).then((c) => {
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
/** Fewer thigh vertices than this on a side: the legs were removed under the cloth (see loosenSkirts). */
const LEG_SKIN = 150;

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
  let hipTop = Math.min(topL, topR);
  if (nL < LEG_SKIN || nR < LEG_SKIN || !isFinite(knee)) {
    // little leg skin left (under a full-length saree the export removes the legs, which would
    // otherwise come up through the lap seated): the landmarks from the leg bones instead
    const sk = all[0]?.mesh.skeleton;
    if (!sk) return;
    const head = (n: string) => {
      const bone = sk.bones[sk.getBoneIndexByName(n)];
      return bone ? bone.getAbsoluteInverseBindMatrix().clone().invert().getTranslation() : null;
    };
    const [tl, tr, kl, kr] = ["thigh_l", "thigh_r", "calf_l", "calf_r"].map(head);
    if (!tl || !tr || !kl || !kr) return;
    cL.copyFrom(tl.add(kl).scale(0.5));
    cR.copyFrom(tr.add(kr).scale(0.5));
    nL = nR = 1;
    hipTop = Math.min(tl.y, tr.y);
    knee = Math.max(kl.y, kr.y) + 0.03;
  }
  cL.scaleInPlace(1 / nL);
  cR.scaleInPlace(1 / nR);
  const span = hipTop - knee;
  if (!(span > 0.05)) return;
  const mid = cL.add(cR).scale(0.5);
  const axis = cL.subtract(cR);
  const half = axis.length() / 2;
  axis.normalize();
  // forward, from the foot to the ball of the foot (bind space): the front of a skirt drapes over the lap
  const fwd = new Vector3();
  const sk0 = all[0]?.mesh.skeleton;
  if (sk0) {
    const at = (n: string) => {
      const bone = sk0.bones[sk0.getBoneIndexByName(n)];
      return bone ? bone.getAbsoluteInverseBindMatrix().clone().invert().getTranslation() : null;
    };
    const f = at("foot_l"), b = at("ball_l");
    if (f && b) {
      b.subtractToRef(f, fwd);
      fwd.subtractInPlace(axis.scale(Vector3.Dot(fwd, axis)));
      fwd.y = 0;
      if (fwd.length() > 1e-6) fwd.normalize();
      else fwd.setAll(0);
    }
  }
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
      // the front follows the thighs sooner: seated, it was held to the hips and hung straight down from
      // the waist like a box, tearing open from the lap across the middle (seen on the dhoti and the sarees)
      const fr = Math.max(0, Math.min(1, ((pos[i * 3] - mid.x) * fwd.x + (pos[i * 3 + 2] - mid.z) * fwd.z) / half));
      // (less on the middle line: following both thighs at once, it pinched into a hole between the knees)
      const frontK = Math.min(1, 0.35 + Math.abs(2 * sL - 1));
      const u = Math.min(1, h / (1 - 0.6 * fr * frontK));
      const follow = 0.82 * u * u * (3 - 2 * u); // smoothstep: none at the waist, most by the knee (more lifted
      // the front hem into a tent between the knees)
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
  if (bodySource.noTextures) {
    m = { atlas, detail: new StandardMaterial(`${id}_detail`, scene) };
    materials.set(id, m);
    return m;
  }
  atlas.diffuseTexture = gpuTexture(`assets/characters/${file(id)}_atlas${lowTextures ? "_512" : ""}.jpg`, scene);
  atlas.specularColor = new Color3(0.07, 0.07, 0.07);
  atlas.specularPower = 24;
  atlas.backFaceCulling = false; // single-layer cloth (kurta hem, dhoti, saree) seen from inside
  atlas.twoSidedLighting = true; // ...lit as its own side, not as the dark back of the outside
  const detail = new StandardMaterial(`${id}_detail`, scene);
  const dt = gpuTexture(`assets/characters/${file(id)}_detail${lowTextures ? "_256" : ""}.png`, scene);
  dt.hasAlpha = true;
  detail.diffuseTexture = dt;
  detail.useAlphaFromDiffuseTexture = false; // alpha test (cut-out hair cards, cornea)
  detail.alphaCutOff = 0.45;
  detail.specularColor = new Color3(0.12, 0.12, 0.12);
  detail.backFaceCulling = false;
  CharacterLight.rim(atlas);
  CharacterLight.rim(detail);
  // cloth that would pass under the floor a person sits on lies on it (clothFloor.ts)
  clothFloorOn(atlas);
  clothFloorOn(detail);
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
  /** The feet's ankle and ball-of-the-foot bones, to keep them on the ground (footLow). */
  private feet: TransformNode[] = [];
  /**
   * The worn legs as they hang from the rig's hips: each bone's length (thigh, shin: the hip, knee and ankle joints'
   * distances) and where the thigh joints are on the hips (below and ahead of the rig's hips joint, m). The rig's legs
   * are 0.42 of the body's 1.7 m each; a worn body's own are not (an old woman's thigh 5 cm shorter and her shin 2 cm
   * longer): a pose that puts the rig's ankles on a spot puts the worn ankles beside it. Measured at the binding
   * (the thigh joints ride on the pelvis, which the hips carry, so this holds whatever the rig does); null: no legs.
   */
  legs: { T: number; S: number; oy: number; oz: number } | null = null;
  /** Face bones (bodies exported with a face rig): lids, jaw, brows and mouth corners [l, r]. */
  private face: { lid: Bend[]; jaw: Bend; brow: Bend[]; mouth: Bend[]; cheek: Bend[]; lip: Bend | null } | null = null;
  /** The hair bone and its spring (swing fore-aft, side to side; angle and speed of each). */
  private hair: { bone: Bend; a: number[]; v: number[]; last: Vector3 | null; vel: Vector3; t: number } | null = null;
  /** Muscle helpers (bodies exported with them): each pushed off its rest place, in its parent's frame, as the joint
   *  it sits by folds or lifts. a-b-c: the three joints whose angle at b drives it. */
  private muscles: { kind: "bicep" | "delt" | "knee"; node: TransformNode; rest: Vector3; dir: Vector3; a: TransformNode; b: TransformNode; c: TransformNode }[] = [];
  /** What hangs loose down the back from each shoulder (pallu, dupatta ends, gamcha), on a slow spring. */
  private drapes: { bone: Bend; a: number[]; v: number[] }[] = [];
  /** off: muscles stay as skinned (studio comparison) */
  static muscles = true;
  private drapeLast: Vector3 | null = null;
  private drapeVel = new Vector3();
  private drapeT = 0;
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
    // the person may have gone while the file loaded (the studio switched, a walker was removed)
    if (rig.root.isDisposed()) throw new Error("gone");
    const inst = container.instantiateModelsToScene((n) => `${rig.root.name}_${n}`, false, { doNotInstantiate: true });
    const root = inst.rootNodes[0] as TransformNode;
    const body = new SkinnedBody(root, rig);
    const m = mats(scene, id);
    for (const mesh of root.getChildMeshes(false)) {
      const placeholder = mesh.material;
      const name = placeholder?.name ?? "";
      mesh.material = name.includes("detail") ? m.detail : m.atlas;
      // (the placeholder belongs to the cached container and is shared by every later copy of this
      // body: disposing it here left the next copies with no material name, so their hair, eyes
      // and shoes fell onto the atlas. It has no textures; it stays with the container.)
      if (name.includes("shoes")) body.shoes.push(mesh);
      mesh.receiveShadows = true;
      mesh.isPickable = false;
      mesh.metadata = meta;
      // poses (dandavat, sitting) move far from the rest pose: a fixed, generous box for culling
      mesh.setBoundingInfo(new BoundingInfo(new Vector3(-1.6, -0.6, -1.6), new Vector3(1.6, 2.4, 1.6)));
      watchClothFloor(mesh);
      body.meshes.push(mesh);
    }
    CharacterLight.add(body.meshes);
    root.parent = rig.root;
    root.position.setAll(0);
    try {
      standing(() => body.bind());
    } catch (e) {
      // never leave a half-bound body standing in the scene (it showed as a second, frozen person)
      body.dispose();
      throw e;
    }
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
    this.feet = ["foot_l", "foot_r", "ball_l", "ball_r"].map(byBone).filter((n): n is TransformNode => !!n);
    {
      const at = (b: string) => {
        const n = byBone(b);
        if (!n) return null;
        this.refresh(n);
        return n.getAbsolutePosition().clone();
      };
      this.refresh(rig.hips);
      const inv = rig.hips.getWorldMatrix().clone().invert();
      let T = 0, S = 0, oy = 0, oz = 0, n = 0;
      for (const sd of ["l", "r"]) {
        const th = at(`thigh_${sd}`), ca = at(`calf_${sd}`), ft = at(`foot_${sd}`);
        if (!th || !ca || !ft) continue;
        T += Vector3.Distance(th, ca);
        S += Vector3.Distance(ca, ft);
        const o = Vector3.TransformCoordinates(th, inv);
        oy += o.y;
        oz += o.z;
        n++;
      }
      // (a body far from the rig's proportions is left to the rig's legs: nothing sane to reach with)
      const L = rig.hipY / 0.91;
      const ok = n > 0 && [T / n, S / n].every((v) => v > 0.3 * L && v < 0.56 * L) && Math.abs(oy / n) < 0.08 * L && Math.abs(oz / n) < 0.08 * L;
      this.legs = ok ? { T: T / n, S: S / n, oy: oy / n, oz: oz / n } : null;
    }
    this.sampleSoles();
    try {
      this.bindFace(byBone);
    } catch (e) {
      console.warn("face not rigged", e);
      this.face = null;
      this.hair = null;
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
        // each finger's own hinge: square to that finger's direction, flat in the palm. (A shared or
        // measured axis was a few degrees off square to each splayed rest finger, so curling also swung
        // it sideways: the index swung out toward the thumb, the tip gap to the middle doubling to 5 cm,
        // while the middle, ring and little fingers swung in on top of each other: a claw with merged
        // fingers. Measured on Arjun at curl 0 / 0.5 / 1 / 1.3.)
        const dk = inPalm(P(`${f}_02_${sd}`).subtract(P(`${f}_01_${sd}`)));
        let a = Vector3.Cross(fanN, dk).normalize();
        if (Vector3.Dot(a, flexW) < 0) a.scaleInPlace(-1);
        // flexW turns toward the palm for a quaternion, but pose() turns the opposite way (as the thumb
        // below): without this flip every finger curl bent the fingers BACKWARD, over the back of the
        // hand (measured against the thumb's side: at curl 1 the tips were 21-48 mm behind the knuckle
        // plane instead of in the palm), the "ghost" hand of every fist and grip until 2026-12-14
        a.scaleInPlace(-1);
        // then tilted a little (CONVERGE) so a curling finger also draws in toward the middle one, as
        // real fingers do: these fingers are thinner than the knuckle spacing, so a fist of parallel
        // fingers showed a dark gap between each pair
        if (CONVERGE[k] !== 0) {
          const sign = Vector3.Dot(dk.subtract(midDir), thumbWay) >= 0 ? 1 : -1; // + = finger on the thumb side
          a = a.applyRotationQuaternion(Quaternion.RotationAxis(fanN, CONVERGE[k] * sign * CONVERGE_SIGN)).normalize();
        }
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
      // thumb: curls across the front of the palm, toward a point in front of the index and middle
      // knuckles on the palm side (where a thumb lies over a fist). The palm side is where the resting
      // fingers curl to. (It used to aim at the middle of the hand bones, which lies BEHIND the thumb,
      // so its curl went toward the back of the hand; a later flip of its axis only hid that.)
      const t1 = T1, t2 = P(`thumb_02_${sd}`), t3 = P(`thumb_03_${sd}`);
      const palmSide = fanN.scale(Vector3.Dot(P(`middle_03_${sd}`).subtract(M1), fanN) >= 0 ? 1 : -1);
      const toward = P(`index_01_${sd}`).add(M1).scale(0.5).add(palmSide.scale(0.035)).subtract(t2);
      let tAx = Vector3.Cross(t3.subtract(t2), toward);
      if (tAx.length() < 1e-6) tAx = Vector3.Cross(t2.subtract(t1), t3.subtract(t2));
      tAx.normalize();
      // a quaternion about this axis turns the tip toward the target; pose() turns the opposite way
      tAx.scaleInPlace(-1);
      // the thumb's base also swings out, away from the index, as the hand opens (devW: + toward the thumb side)
      const thumb = [1, 2, 3].map((n) => bend(`thumb_0${n}_${sd}`, n === 1 ? [tAx, spreadW] : [tAx]));
      this.hands.push({ wrist, fingers, thumb, restFan });
    }
    // toes: bend up (dorsiflex) at the ball of the foot
    const toeAx = Vector3.Cross(fwd, up).normalize();
    for (const sd of ["l", "r"]) if (byBone(`ball_${sd}`)) this.toes.push(bend(`ball_${sd}`, [toeAx]));
  }

  /**
   * The face and hair bones, if the body has them. Each axis is turned so that + means: lid shuts,
   * jaw opens, brow rises (and its inner end drops: a frown), mouth corner rises (and draws back),
   * hair swings back (and to the person's left); checked by turning the bone a little and seeing
   * where a point in front of it goes.
   */
  private bindFace(byBone: (b: string) => TransformNode | undefined) {
    if (!byBone("jaw") || !byBone("lid_l")) return;
    const rootW = this.rig.root.getWorldMatrix();
    const fwd = Vector3.TransformNormal(new Vector3(0, 0, 1), rootW).normalize();
    const up = Vector3.TransformNormal(new Vector3(0, 1, 0), rootW).normalize();
    const side = Vector3.Cross(up, fwd).normalize(); // an across axis (which way doesn't matter: signs are probed)
    // "outward" for a left/right pair: from between the two bones toward each one
    const outward = (l: string, r: string) => {
      const a = byBone(l)!, b = byBone(r)!;
      this.refresh(a);
      this.refresh(b);
      const pa = a.getAbsolutePosition().clone(), pb = b.getAbsolutePosition().clone();
      const mid = pa.add(pb).scale(0.5);
      const flat = (v: Vector3) => v.subtract(up.scale(Vector3.Dot(v, up))).normalize();
      return { l: flat(pa.subtract(mid)), r: flat(pb.subtract(mid)) };
    };
    const browOut = outward("brow_l", "brow_r");
    const mouthOut = outward("mouth_l", "mouth_r");
    const bend = (bone: string, axes: [Vector3, Vector3, Vector3][]): Bend => {
      const node = byBone(bone)!;
      this.refresh(node);
      node.rotationQuaternion ??= Quaternion.FromEulerVector(node.rotation);
      const world = node.getWorldMatrix().clone();
      const inv = world.clone().invert();
      const rest = new Matrix();
      node.rotationQuaternion.toRotationMatrix(rest);
      const b: Bend = { node, rest, axes: axes.map(([a]) => Vector3.TransformNormal(a, inv).normalize()) };
      // calibrate each axis's sign: probe point (offset from the bone) must move along `want`
      axes.forEach(([, off, want], i) => {
        const probeW = node.getAbsolutePosition().add(off);
        const local = Vector3.TransformCoordinates(probeW, inv);
        const angles = axes.map((_, k) => (k === i ? 0.2 : 0));
        this.pose(b, angles);
        this.refresh(node);
        const moved = Vector3.TransformCoordinates(local, node.getWorldMatrix()).subtract(probeW);
        if (Vector3.Dot(moved, want) < 0) b.axes[i].scaleInPlace(-1);
        this.pose(b, axes.map(() => 0));
        this.refresh(node);
      });
      return b;
    };
    const ahead = fwd.scale(0.06);
    const lid = ["l", "r"].map((sd) => bend(`lid_${sd}`, [[side, fwd.scale(0.02), up.scale(-1)]]));
    const jaw = bend("jaw", [[side, ahead.add(up.scale(-0.05)), up.scale(-1)]]);
    const brow = ["l", "r"].map((sd) => {
      const out = browOut[sd as "l" | "r"];
      // + about the forward axis: the inner end (toward the nose) goes down
      return bend(`brow_${sd}`, [[side, ahead, up], [fwd, ahead.add(out.scale(-0.02)), up.scale(-1)]]);
    });
    const mouth = ["l", "r"].map((sd) => {
      const out = mouthOut[sd as "l" | "r"];
      // + about the up axis: the corner draws outward (the mouth widens in a smile)
      return bend(`mouth_${sd}`, [[side, ahead, up], [up, ahead, out]]);
    });
    // (bodies exported before the cheeks and the lip had them: the face works without)
    const cheek = byBone("cheek_l") && byBone("cheek_r") ? ["l", "r"].map((sd) => bend(`cheek_${sd}`, [[side, ahead, up]])) : [];
    const lip = byBone("lip_up") ? bend("lip_up", [[side, ahead, up]]) : null;
    this.face = { lid, jaw, brow, mouth, cheek, lip };
    if (byBone("hair")) {
      const bone = bend("hair", [[side, up.scale(0.1), fwd.scale(-1)], [fwd, up.scale(0.1), side]]);
      this.hair = { bone, a: [0, 0], v: [0, 0], last: null, vel: new Vector3(), t: 0 };
    }
    // drapes: + about the across axis swings the hanging end back, + about the forward axis to the person's side
    for (const sd of ["l", "r"]) {
      if (!byBone(`drape_${sd}`)) continue;
      const out = outward("drape_l", "drape_r")[sd as "l" | "r"];
      this.drapes.push({ bone: bend(`drape_${sd}`, [[side, up.scale(-0.15), fwd.scale(-1)], [fwd, up.scale(-0.15), out]]), a: [0, 0], v: [0, 0] });
    }
    // muscles: the way each is pushed, in its parent's frame (a world metre in that frame)
    for (const sd of ["l", "r"]) {
      const add = (kind: "bicep" | "delt" | "knee", dirW: Vector3, a: string, b: string, c: string) => {
        const node = byBone(`${kind}_${sd}`), A = byBone(a), Bn = byBone(b), C = byBone(c);
        if (!node || !A || !Bn || !C) return;
        this.refresh(node);
        const inv = (node.parent as TransformNode).getWorldMatrix().clone().invert();
        this.muscles.push({ kind, node, rest: node.position.clone(), dir: Vector3.TransformNormal(dirW, inv), a: A, b: Bn, c: C });
      };
      add("bicep", fwd, `upperarm_${sd}`, `lowerarm_${sd}`, `hand_${sd}`);
      add("knee", fwd, `thigh_${sd}`, `calf_${sd}`, `foot_${sd}`);
      const shoulder = byBone(`upperarm_${sd}`), chest = byBone("spine_03");
      if (shoulder && chest) {
        this.refresh(shoulder);
        this.refresh(chest);
        const o = shoulder.getAbsolutePosition().subtract(chest.getAbsolutePosition());
        o.subtractInPlace(up.scale(Vector3.Dot(o, up))).normalize();
        add("delt", o.add(up).normalize(), `upperarm_${sd}`, `lowerarm_${sd}`, `spine_03`);
      }
    }
  }

  private mv = [new Vector3(), new Vector3(), new Vector3()];
  /** Muscles from the pose: a bicep swells (to ~1.1 cm) as the elbow bends, the kneecap stays out front (~1.2 cm)
   *  as the knee folds, the shoulder's cap rounds (~0.8 cm) as the arm lifts from the side. */
  private flexMuscles() {
    const [u, v, w] = this.mv;
    for (const m of this.muscles) {
      m.a.getAbsolutePosition().subtractToRef(m.b.getAbsolutePosition(), u).normalize();
      let k: number;
      if (m.kind === "delt") {
        // the arm's lift: the upper arm (shoulder to elbow) against the chest's down
        m.b.getAbsolutePosition().subtractToRef(m.a.getAbsolutePosition(), v).normalize();
        m.a.getAbsolutePosition().subtractToRef(m.c.getAbsolutePosition(), w);
        const down = Vector3.TransformNormalToRef(Vector3.DownReadOnly, m.c.getWorldMatrix(), w).normalize();
        const lift = Math.acos(Math.max(-1, Math.min(1, Vector3.Dot(v, down))));
        k = 0.008 * Math.max(0, Math.min(1, (lift - 0.5) / 1.4));
      } else {
        m.c.getAbsolutePosition().subtractToRef(m.b.getAbsolutePosition(), v).normalize();
        const bendA = Math.PI - Math.acos(Math.max(-1, Math.min(1, Vector3.Dot(u, v))));
        const f = Math.max(0, Math.min(1, bendA / (m.kind === "knee" ? 2.3 : 2.1)));
        k = (m.kind === "knee" ? 0.012 : 0.011) * Math.pow(f, 1.3);
      }
      m.node.position.copyFrom(m.rest).addInPlace(w.copyFrom(m.dir).scaleInPlace(k));
    }
  }

  /** Drapes swing behind: pulled back by walking (the air) and by starting off, thrown forward a little by stopping,
   *  sideways on a turn, and stirred by the breeze; never forward into the back. */
  private swingDrapes(wind: number, dt: number) {
    const node = this.drapes[0].bone.node;
    node.computeWorldMatrix(true);
    const pos = node.getAbsolutePosition();
    if (!this.drapeLast || dt <= 0) {
      this.drapeLast = pos.clone();
      return;
    }
    const vel = pos.subtract(this.drapeLast).scaleInPlace(1 / dt);
    const acc = vel.subtract(this.drapeVel).scaleInPlace(1 / dt);
    this.drapeVel.copyFrom(vel);
    this.drapeLast.copyFrom(pos);
    const rootW = this.rig.root.getWorldMatrix();
    const fwd = Vector3.TransformNormal(new Vector3(0, 0, 1), rootW).normalize();
    const left = Vector3.TransformNormal(new Vector3(-1, 0, 0), rootW).normalize();
    const now = this.clock;
    for (let i = 0; i < this.drapes.length; i++) {
      const D = this.drapes[i];
      const breeze = Math.sin(now * 1.1 + this.seed + i) * 0.6 + Math.sin(now * 2.3 + this.seed * 3 + i) * 0.4;
      const target = [
        Math.max(-0.04, Math.min(0.6, Vector3.Dot(vel, fwd) * 0.09 + Vector3.Dot(acc, fwd) * 0.015 + wind * (0.12 + breeze * 0.08))),
        Math.max(-0.3, Math.min(0.3, -Vector3.Dot(acc, left) * 0.03 + wind * breeze * 0.06)) * (i ? -1 : 1),
      ];
      for (let k = 0; k < 2; k++) {
        // cloth is heavier and slower than hair: a softer spring, more of a sway
        D.v[k] += ((target[k] - D.a[k]) * 38 - D.v[k] * 5) * dt;
        D.a[k] += D.v[k] * dt;
      }
      this.pose(D.bone, D.a);
    }
  }

  /** The eye centres (the upper lids' pivots), for effects drawn on the eyes; null without a face rig. */
  eyes(): TransformNode[] | null {
    return this.face ? this.face.lid.map((b) => b.node) : null;
  }

  private poseFace(f: FacePose) {
    const F = this.face!;
    const M = FACE_MAX;
    this.pose(F.lid[0], [f.lidL * M.lid]);
    this.pose(F.lid[1], [f.lidR * M.lid]);
    this.pose(F.jaw, [Math.max(-0.1, f.jaw) * M.jaw]);
    const bs = f.browSide ?? 0, ss = f.smileSide ?? 0, oh = f.oh ?? 0;
    F.brow.forEach((b, i) => this.pose(b, [(f.brow + (i ? -bs : bs)) * M.browUp, f.browIn * M.browTilt]));
    F.mouth.forEach((b, i) => {
      const sm = f.smile + (i ? -ss : ss);
      this.pose(b, [sm * M.smileUp, Math.max(0, sm) * M.smileBack - oh * M.smileBack * 1.3]);
    });
    for (const b of F.cheek) this.pose(b, [(f.cheek ?? 0) * M.cheek]);
    if (F.lip) this.pose(F.lip, [(f.lipUp ?? 0) * M.lipUp]);
  }

  /**
   * Hair swings on a spring: it lags behind the head when the person starts, stops or turns, and
   * stirs in the breeze. The bone only moves the strands that stand off the scalp.
   */
  private swingHair(wind: number) {
    const H = this.hair!;
    const now = performance.now() / 1000;
    const dt = Math.min(0.05, H.t ? now - H.t : 0);
    H.t = now;
    const pos = H.bone.node.getAbsolutePosition();
    if (!H.last || dt <= 0) {
      H.last = pos.clone();
      return;
    }
    const vel = pos.subtract(H.last).scaleInPlace(1 / dt);
    const acc = vel.subtract(H.vel).scaleInPlace(1 / dt);
    H.vel.copyFrom(vel);
    H.last.copyFrom(pos);
    // the acceleration in the person's own frame: forward and to the left
    const rootW = this.rig.root.getWorldMatrix();
    const fwd = Vector3.TransformNormal(new Vector3(0, 0, 1), rootW).normalize();
    const left = Vector3.TransformNormal(new Vector3(-1, 0, 0), rootW).normalize();
    const up = Vector3.TransformNormal(new Vector3(0, 1, 0), rootW).normalize();
    const breeze = Math.sin(now * 1.3 + this.seed) * 0.5 + Math.sin(now * 2.9 + this.seed * 2) * 0.3;
    const target = [
      // the bounce of each stride too: landing (pushed up) the strands flick down and back,
      // in the air they lift (running; a walk barely stirs them)
      Math.max(-0.25, Math.min(0.25, Vector3.Dot(acc, fwd) * 0.012 + Vector3.Dot(vel, fwd) * 0.016 + Vector3.Dot(acc, up) * 0.016)) + wind * breeze * 0.05,
      Math.max(-0.2, Math.min(0.2, -Vector3.Dot(acc, left) * 0.022)) + wind * breeze * 0.04,
    ];
    for (let i = 0; i < 2; i++) {
      // a damped spring toward where the motion pushes it (stiff enough that it never flops)
      H.v[i] += ((target[i] - H.a[i]) * 90 - H.v[i] * 9) * dt;
      H.a[i] += H.v[i] * dt;
    }
    this.pose(H.bone, H.a);
  }

  /** A closed hand's hold (side 0 left, 1 right): the middle of the fist's hollow, between the
   *  knuckles, the middle joints and the fingertips' joints, and the way through it from the little
   *  finger to the index. Null without finger bones. */
  grip(side: number): { pos: Vector3; axis: Vector3 } | null {
    const H = this.hands[side];
    if (!H) return null;
    const at = (f: number, k: number) => {
      const n = H.fingers[f][k].node;
      n.computeWorldMatrix(true);
      return n.getAbsolutePosition();
    };
    const pos = Vector3.Zero();
    for (const f of [0, 3]) for (const k of [0, 1, 2]) pos.addInPlace(at(f, k));
    pos.scaleInPlace(1 / 6);
    const axis = at(0, 0).subtract(at(3, 0)).normalize();
    return { pos, axis };
  }

  /** The hand's own turn (side 0 left, 1 right), as a rotation: x across the knuckles from the little finger to the
   *  index, y along the hand from the wrist to the middle knuckle, z = x × y. A thing held fast in the hand turns with
   *  this. Null without finger bones. */
  handBasis(side: number, out: Quaternion): Quaternion | null {
    const H = this.hands[side];
    if (!H) return null;
    const at = (b: Bend) => (b.node.computeWorldMatrix(true), b.node.getAbsolutePosition());
    const x = at(H.fingers[0][0]).subtract(at(H.fingers[3][0])).normalize();
    const y = at(H.fingers[1][0]).subtract(at(H.wrist));
    y.subtractInPlace(x.scale(Vector3.Dot(y, x))).normalize();
    Quaternion.RotationQuaternionFromAxisToRef(x, y, Vector3.Cross(x, y), out);
    return out;
  }

  /** Where something thin is held between the index and middle fingers (a bidi), side 0 left, 1 right: between
   *  their middle segments, and the way across the fingers toward the thumb side. Null without finger bones. */
  between(side: number): { pos: Vector3; axis: Vector3 } | null {
    const H = this.hands[side];
    if (!H) return null;
    const at = (b: Bend) => (b.node.computeWorldMatrix(true), b.node.getAbsolutePosition());
    const pos = at(H.fingers[0][1]).add(at(H.fingers[1][1])).scaleInPlace(0.5);
    const axis = at(H.fingers[0][0]).subtract(at(H.fingers[3][0])).normalize();
    return { pos, axis };
  }

  /** Where a hand pinches the rim of a plate (side 0 left, 1 right): between the thumb's pad and
   *  the index finger, and the way the fingers point, level. Null without finger bones. */
  pinch(side: number): { pos: Vector3; dir: Vector3 } | null {
    const H = this.hands[side];
    if (!H) return null;
    const at = (b: Bend) => (b.node.computeWorldMatrix(true), b.node.getAbsolutePosition());
    const pos = at(H.thumb[2]).add(at(H.fingers[0][1])).scaleInPlace(0.5);
    const dir = at(H.fingers[1][0]).subtract(at(H.wrist));
    dir.y = 0;
    dir.normalize();
    return { pos, dir };
  }

  /** Every joint of a hand, world (side 0 left, 1 right): the wrist, the thumb's three and each finger's three
   *  (knuckle, middle, end joint; index to little). For seating held things on the real fingers. Null without
   *  finger bones. */
  handPoints(side: number): { wrist: Vector3; thumb: Vector3[]; fingers: Vector3[][] } | null {
    const H = this.hands[side];
    if (!H) return null;
    const at = (b: Bend) => (b.node.computeWorldMatrix(true), b.node.getAbsolutePosition().clone());
    return { wrist: at(H.wrist), thumb: H.thumb.map(at), fingers: H.fingers.map((f) => f.map(at)) };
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
      const c = Math.max(-0.2, Math.min(1.5, L ? h.cL : h.cR));
      const t = Math.max(-0.1, Math.min(1, L ? h.tL : h.tR));
      const ix = L ? h.iL : h.iR;
      const px = (L ? h.pL : h.pR) ?? 0;
      this.pose(H.wrist, [L ? h.wfL : h.wfR, L ? h.wdL : h.wdR, L ? h.wtL : h.wtR]);
      // spread closes as the hand curls (a fist has its fingers together)
      // (the MPFB rest hand is already splayed: below 0 closes the fingers in from it)
      const cc = Math.max(0, Math.min(1, c));
      // (below -1: pressed closed, as in pranam, where the slim fingers otherwise showed gaps)
      const sp = Math.max(-1.6, Math.min(1, (L ? h.fsL : h.fsR) ?? -0.45)) * (1 - cc) - cc;
      // life: relaxed hands are never quite still (tiny, slow, out-of-step finger drift); none in
      // a fist or a held mudra, where the hand is set
      const life = Math.max(0, 1 - Math.abs(c - 0.3) * 2.2) * 0.045;
      const fist = Math.max(0, Math.min(1, (c - 1) / 0.3));
      for (let f = 0; f < H.fingers.length; f++) {
        // the index can come straight out of the curl (pointing) or curl in further (mudra)
        // (a full fist, curl past 1 as on the run, evens out the cascade: the index curls as far as the
        // rest, instead of standing up above the fist beside the thumb)
        const cascade = FINGERS[f][1] + (1 - FINGERS[f][1]) * fist;
        // (and the little finger straight out of it too: the mrigi mudra)
        const cf = (f === 0 ? (ix >= 0 ? c * (1 - ix) : c + (1 - c) * -ix * 0.9) : f === 3 && px > 0 ? c * (1 - px) : c) * cascade;
        const drift = life * Math.sin(this.clock * (1.1 + f * 0.23) + f * 1.7 + side * 2.3 + this.seed);
        const segs = H.fingers[f];
        // (the knuckle stops at a fist's ~95°: the little finger's extra cascade took it past 105°, measured)
        this.pose(segs[0], [Math.min(KNUCKLE_MAX, (cf + drift) * SEG[0]), fanAt(f, sp) - H.restFan[f]]);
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
  update(shoesOn: boolean, hands?: HandPose, face?: FacePose, wind = 0, frameDt?: number) {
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
        if (face && this.face) this.poseFace(face);
        if (this.hair) this.swingHair(wind);
        if (SkinnedBody.muscles) this.flexMuscles();
        else for (const m of this.muscles) m.node.position.copyFrom(m.rest);
        if (this.drapes.length) {
          // (the frame's own time when given: a frame is a frame, however fast it is drawn)
          const dt = Math.min(0.05, frameDt ?? (this.drapeT ? this.clock - this.drapeT : 0));
          this.drapeT = this.clock;
          this.swingDrapes(wind, dt);
        }
      }
    }
    for (const m of this.shoes) m.setEnabled(shoesOn);
    this.shoesNow = shoesOn;
  }

  /**
   * Points on the soles themselves (each foot's heel, the tread under the ball, the toe), in their foot bone's own
   * frame, picked from the skin as it stood at binding. The feet are measured by these, not by the bone heads: a
   * sneaker's sole is 2-3 cm under its joints, so standing bodies in shoes had their soles 1-2 cm in the ground
   * (Arjun 2.1 cm, measured on the skin) while the bones looked clear of it.
   */
  private solePts: { node: TransformNode; p: Vector3; shoe: boolean }[] = [];
  /** How far the standing skin's soles reached under the rig's ground at binding (m, 0..5 cm), shod and barefoot (the
   *  shoes come off at the mandir): the rig lifts the body by this while it stands on its feet (PersonModel.place). */
  private soleFitShod = 0;
  private soleFitBare = 0;
  private shoesNow = true;
  get soleFit() {
    return this.shoesNow && this.shoes.length ? this.soleFitShod : this.soleFitBare;
  }

  private sampleSoles() {
    this.rig.root.computeWorldMatrix(true);
    const rootInv = this.rig.root.getWorldMatrix().clone().invert();
    const M = new Matrix(), T = new Matrix(), P = new Vector3();
    type Cand = { w: Vector3; r: Vector3; shoe: boolean };
    const byNode = new Map<TransformNode, Cand[]>();
    for (const mesh of this.meshes) {
      const sk = mesh.skeleton;
      const pos = mesh.getVerticesData(VertexBuffer.PositionKind);
      const idx = mesh.getVerticesData(VertexBuffer.MatricesIndicesKind);
      const wts = mesh.getVerticesData(VertexBuffer.MatricesWeightsKind);
      if (!sk || !pos || !idx || !wts) continue;
      const nodeOf = new Map<number, TransformNode>();
      sk.bones.forEach((b, i) => {
        const n = b.getTransformNode();
        if (n && this.feet.includes(n)) nodeOf.set(i, n);
      });
      if (!nodeOf.size) continue;
      const shoe = this.shoes.includes(mesh);
      const idx2 = mesh.getVerticesData(VertexBuffer.MatricesIndicesExtraKind);
      const wts2 = mesh.getVerticesData(VertexBuffer.MatricesWeightsExtraKind);
      sk.prepare(true);
      const mats = sk.getTransformMatrices(mesh);
      const W = mesh.computeWorldMatrix(true);
      for (let v = 0; v < pos.length / 3; v++) {
        let bi = 0, bw = -1;
        for (let k = 0; k < 4; k++) if (wts[v * 4 + k] > bw) (bw = wts[v * 4 + k]), (bi = idx[v * 4 + k]);
        const node = nodeOf.get(bi);
        if (!node || bw < 0.5) continue;
        // skinned on the CPU as the GPU does it: the weighted bone matrices, then the mesh's world
        M.reset();
        for (let pass = 0; pass < 2; pass++) {
          const ii = pass ? idx2 : idx, ww = pass ? wts2 : wts;
          if (!ii || !ww) continue;
          for (let k = 0; k < 4; k++) {
            const w = ww[v * 4 + k];
            if (w <= 0) continue;
            Matrix.FromFloat32ArrayToRefScaled(mats, ii[v * 4 + k] * 16, w, T);
            M.addToSelf(T);
          }
        }
        Vector3.TransformCoordinatesFromFloatsToRef(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2], M, P);
        const w = Vector3.TransformCoordinates(P, W);
        let list = byNode.get(node);
        if (!list) byNode.set(node, (list = []));
        list.push({ w, r: Vector3.TransformCoordinates(w, rootInv), shoe });
      }
    }
    // each foot's sole points twice: in its shoes (every mesh) and bare (the body's own feet, under the shoes)
    const lows = [Infinity, Infinity];
    for (const shod of [true, false]) {
      for (const [node, all] of byNode) {
        const list = shod ? all : all.filter((c) => !c.shoe);
        if (!list.length) continue;
        // the lowest point, and the lowest in the back third and in the front third along the foot (+z: forward)
        let z0 = Infinity, z1 = -Infinity;
        for (const c of list) (z0 = Math.min(z0, c.r.z)), (z1 = Math.max(z1, c.r.z));
        const third = (z1 - z0) / 3;
        const lowest = (f: (c: Cand) => boolean) => {
          let best: Cand | null = null;
          for (const c of list) if (f(c) && (!best || c.r.y < best.r.y)) best = c;
          return best;
        };
        const inv = node.computeWorldMatrix(true).clone().invert();
        const picks = new Set([lowest(() => true), lowest((c) => c.r.z < z0 + third), lowest((c) => c.r.z > z1 - third)]);
        for (const c of picks) {
          if (!c) continue;
          this.solePts.push({ node, p: Vector3.TransformCoordinates(c.w, inv), shoe: shod });
          lows[shod ? 0 : 1] = Math.min(lows[shod ? 0 : 1], c.r.y);
        }
      }
    }
    const fit = (low: number) => (isFinite(low) ? Math.max(0, Math.min(0.05, -low)) : 0);
    this.soleFitShod = fit(lows[0]);
    this.soleFitBare = fit(lows[1]);
    // (a body with no shoes of its own to take off keeps one set: both are the same feet)
    if (!this.shoes.length) this.solePts = this.solePts.filter((p) => p.shoe);
  }

  private footTmp = new Vector3();
  /** How high the lowest point of either sole is above the person's ground, as posed now (the sole points above; the
   *  ankle and ball-of-the-foot bone heads on a body without them). Infinity without feet. */
  footLow(rootInv: Matrix): number {
    let low = Infinity;
    if (this.solePts.length) {
      const shod = this.shoesNow || !this.shoes.length;
      let last: TransformNode | null = null;
      for (const s of this.solePts) {
        if (s.shoe !== shod) continue;
        if (s.node !== last) {
          s.node.computeWorldMatrix(true);
          last = s.node;
        }
        Vector3.TransformCoordinatesToRef(s.p, s.node.getWorldMatrix(), this.footTmp);
        Vector3.TransformCoordinatesToRef(this.footTmp, rootInv, this.footTmp);
        if (this.footTmp.y < low) low = this.footTmp.y;
      }
      return low;
    }
    for (const n of this.feet) {
      n.computeWorldMatrix(true);
      Vector3.TransformCoordinatesToRef(n.getAbsolutePosition(), rootInv, this.footTmp);
      if (this.footTmp.y < low) low = this.footTmp.y;
    }
    return low;
  }

  /** The middle of the palm (0 left, 1 right) as the skin is posed now, wrist bend included; null without hands. */
  palmCentre(side: number, out: Vector3): Vector3 | null {
    const h = this.hands[side];
    const mid = h?.fingers[1]?.[0];
    if (!h || !mid) return null;
    h.wrist.node.computeWorldMatrix(true);
    mid.node.computeWorldMatrix(true);
    return Vector3.LerpToRef(h.wrist.node.getAbsolutePosition(), mid.node.getAbsolutePosition(), 0.55, out);
  }

  dispose() {
    this.root.dispose(false, false);
  }
}
