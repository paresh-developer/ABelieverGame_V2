import { SkinnedBody, isLowTextures, type FacePose, type PersonRig } from "./SkinnedBody";
import { BodyContact } from "./BodyContact";
import { Ragdoll } from "./Ragdoll";
import { setClothFloor } from "./clothFloor";
import { CharacterLight } from "../core/CharacterLight";
import { Wind } from "../world/Wind";
import { adminSettings } from "../admin/settings";
import { AbstractMesh, Bone, BoundingInfo, Color3, DynamicTexture, Matrix, Mesh, MeshBuilder, type Node, Quaternion, Scene, Skeleton, StandardMaterial, TransformNode, Vector3, VertexBuffer } from "@babylonjs/core";
import { Stairs } from "../world/Stairs";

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
  /** How they sit on a floor: cross-legged (sukhasana), or kneeling back on the heels (vajrasana). Unset: a saree
   *  kneels (the skirt stays whole over the lap; crossed shins tore it open), everyone else crosses their legs. */
  floorSit?: "sukha" | "vajra";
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

export type Antic = "hum" | "meditate" | "armCircles" | "sideBend" | "toeTouch" | "twist" | "neckRoll" | "stretch" | "kneeLift" | "garba";
/** Who sits doing what while seated (pose "sit" cross-legged, or "squat"): the sadhu under the peepal, the poor
 *  man by the mandir gate, the old villager squatting with his bidi. Each move: its length range in seconds. */
export type SitIdle = "sadhu" | "poor" | "smoker";
const SIT_MOVES: Record<SitIdle, [string, number, number][]> = {
  sadhu: [["jap", 8, 14], ["bless", 3, 4], ["beard", 3, 4.5], ["dhyana", 8, 12], ["look", 4, 6], ["shoulders", 2.5, 3]],
  smoker: [["smoke", 2.6, 3.6], ["flick", 1.6, 2.2], ["look", 4, 6], ["smoke", 2.6, 3.6], ["cough", 1.8, 2.4], ["scratch", 2, 3], ["spit", 1.6, 2]],
  poor: [["beg", 3, 5], ["namaste", 2.5, 3.5], ["scratch", 2, 3], ["rubKnee", 3, 4], ["bowl", 2.5, 3.5], ["cough", 1.8, 2.4], ["look", 4, 6], ["wipe", 2, 3]],
};

/** The hearts of the heart-eyes look: drawn once per scene (a red heart with a highlight), unlit. */
const heartMats = new WeakMap<Scene, StandardMaterial>();
function heartMat(scene: Scene) {
  let m = heartMats.get(scene);
  if (m) return m;
  const t = new DynamicTexture("heartTex", { width: 128, height: 128 }, scene, true);
  const c = t.getContext() as unknown as CanvasRenderingContext2D;
  c.clearRect(0, 0, 128, 128);
  c.fillStyle = "#e3242b";
  c.beginPath();
  c.moveTo(64, 116);
  c.bezierCurveTo(8, 74, 4, 30, 34, 18);
  c.bezierCurveTo(50, 12, 60, 22, 64, 36);
  c.bezierCurveTo(68, 22, 78, 12, 94, 18);
  c.bezierCurveTo(124, 30, 120, 74, 64, 116);
  c.fill();
  c.fillStyle = "rgba(255,255,255,0.6)";
  c.beginPath();
  c.ellipse(40, 38, 11, 6, -0.6, 0, Math.PI * 2);
  c.fill();
  t.hasAlpha = true;
  t.update();
  m = new StandardMaterial("heartMat", scene);
  m.diffuseTexture = t;
  m.useAlphaFromDiffuseTexture = true;
  m.emissiveColor = Color3.White();
  m.disableLighting = true;
  m.backFaceCulling = false;
  heartMats.set(scene, m);
  return m;
}

/** A passing look on the face (`PersonModel.express`): the nine of the user's expression sheet (sad, angry,
 *  laughing, a wink, surprised, a warm smile, a sceptic's raised brow, heart eyes, a big grin) and pain. */
export type Expression = "happy" | "sad" | "surprised" | "angry" | "pain" | "laugh" | "wink" | "skeptical" | "love" | "grin";
export const EXPRESSION_NAMES: Expression[] = ["happy", "sad", "angry", "laugh", "wink", "surprised", "skeptical", "love", "grin", "pain"];
const EXPRESSIONS: Record<Expression, Partial<Face>> = {
  // a warm, closed smile: cheeks up a little, eyes softened
  happy: { smile: 1.05, cheek: 0.45, brow: 0.2, lidL: 0.18, lidR: 0.18 },
  // inner brows up, corners down, eyes heavy
  sad: { smile: -0.85, browIn: -1, brow: 0.15, lidL: 0.35, lidR: 0.35, jaw: 0.04 },
  // brows down and knotted, eyes narrowed, the upper lip off clenched teeth
  angry: { browIn: 1, brow: -0.8, smile: -0.45, lidL: 0.3, lidR: 0.3, lipUp: 0.9, jaw: 0.1, cheek: 0.25 },
  // mouth wide open, teeth showing, the cheeks pushing the eyes nearly shut
  // (the open "D" of a laugh: the corners up and the jaw dropped. The upper lip only a little raised: lifted further
  // its middle arches over the teeth, a snarl. The corners held from going far back ("oh"): stretched back with the
  // jaw open they bared the lips' insides as a pink fang each side. Level brows (raised in the middle they looked
  // worried) and the eyes narrowed, not shut. The "ha-ha" pulses are added in faceStep.)
  laugh: { smile: 1.5, cheek: 0.85, lipUp: 0.2, jaw: 1, oh: 0.6, lidL: 0.2, lidR: 0.2, brow: 0.3 },
  // the left eye shut, a lopsided smile toward it
  wink: { lidL: 1, lidR: 0.05, smile: 0.6, smileSide: 0.35, cheek: 0.35, browSide: -0.35 },
  // brows high, eyes wide, mouth a round "oh"
  surprised: { brow: 1, browIn: -0.15, lidL: -0.5, lidR: -0.5, jaw: 0.7, oh: 0.9, smile: -0.1 },
  // one brow up, the other down, a sideways twist of the mouth
  skeptical: { browSide: 1.2, brow: 0.15, browIn: 0.2, lidR: 0.42, lidL: -0.1, smile: -0.2, smileSide: -0.7 },
  // a soft, dreamy smile (and the hearts, drawn over the eyes)
  love: { smile: 0.9, cheek: 0.5, brow: 0.45, browIn: -0.2, lidL: 0.15, lidR: 0.15 },
  // the widest smile, teeth together
  grin: { smile: 1.3, cheek: 0.75, lipUp: 0.75, jaw: 0.14, lidL: 0.28, lidR: 0.28, brow: 0.2 },
  pain: { browIn: 0.8, brow: -0.2, lidL: 0.65, lidR: 0.65, smile: -0.45, jaw: 0.25 },
};
type Face = Required<FacePose>;
const FACE_KEYS: (keyof Face)[] = ["lidL", "lidR", "jaw", "smile", "brow", "browIn", "browSide", "smileSide", "cheek", "lipUp", "oh"];
const FACE_REST: Face = { lidL: 0.06, lidR: 0.06, jaw: 0, smile: 0, brow: 0, browIn: 0, browSide: 0, smileSide: 0, cheek: 0, lipUp: 0, oh: 0 };

export const ANTIC_LEN: Record<Antic, number> = {
  hum: 11, meditate: 16, armCircles: 6, sideBend: 7, toeTouch: 5.5, twist: 6, neckRoll: 6.5, stretch: 4.5, kneeLift: 6, garba: 9,
};
/** Antics that come by themselves when he stands still; meditation only on request
 *  (the meditation brings its tanpura drone, and both read as odd when nobody asked). */
// (garba is left out for now: its steps and claps need more work)
/** How long each idle gesture lasts: weight shift, hands clasped, looking round, hand to the neck. */
const IDLE_LEN = [5, 7, 5, 6.5];
const ANTICS: Antic[] = (Object.keys(ANTIC_LEN) as Antic[]).filter((a) => a !== "meditate" && a !== "garba");

export type Pose = "none" | "pranam" | "clap" | "dandavat" | "bless" | "aarti" | "sit" | "talk" | "wave" | "give" | "fallen" | "shoes" | "bench" | "push" | "call" | "squat" | "leap";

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
  // the thigh's turn about its own line, the hip rotating (+ = the knee falls out: sitting cross-legged the bent
  // shin then lies across in front, the foot on its outer edge, the knee a plain hinge)
  tLt: number; tRt: number;
  skirt: number; // skirt vertical scale (squashed when sitting)
  aL: number; aR: number; // ankle pitch (heel-toe roll; + = toes down)
  aLz: number; aRz: number; // ankle roll about the foot's length (the foot on its outer edge, sitting cross-legged)
  // hands (worn Blender bodies): finger curl (0 relaxed-open .. 1 fist, < 0 straight), thumb curl,
  // index finger straightened out of the curl (pointing), wrist flex (+ toward the palm),
  // wrist deviation (+ toward the thumb), forearm twist (+ palm turns up / forward)
  cL: number; cR: number; tL: number; tR: number; iL: number; iR: number;
  // the little finger straightened out of the curl, as the index is (the mrigi mudra of a havan's ahuti: the thumb
  // on the middle and ring fingers, the index and little finger out)
  pL: number; pR: number;
  // finger spread from the Blender rest hand, which is already splayed: -1 fingers closed together,
  // 0 as modelled, 1 fanned wide (the thumb swings out with it)
  fsL: number; fsR: number;
  wfL: number; wfR: number; wdL: number; wdR: number; wtL: number; wtR: number;
  toeL: number; toeR: number; // toes bent up at the ball of the foot (push-off)
}
/** one leg's joints (the sit-down crosses the legs one after the other) */
const LEG_L = ["tLx", "tLy", "tLt", "kL", "kLz", "aL", "aLz"] as const;
const LEG_R = ["tRx", "tRy", "tRt", "kR", "kRz", "aR", "aRz"] as const;

/** 0 below 0, 1 above 1, eased in and out between. */
function smoothstep01(x: number) {
  const u = Math.max(0, Math.min(1, x));
  return u * u * (3 - 2 * u);
}

/** A monotone cubic (PCHIP, Fritsch-Carlson) through the keys (`ts` rising) at `t`: on through each key at the speed
 *  it was going (smoothstep between each pair came to a stop at every key, which read as a robot going pose to pose),
 *  never past a key (no overshoot), at rest at the first and the last, and at a key where the value turns back. */
function pchip(ts: readonly number[], vs: readonly number[], t: number): number {
  const n = ts.length;
  if (t <= ts[0]) return vs[0];
  if (t >= ts[n - 1]) return vs[n - 1];
  let i = 0;
  while (i < n - 2 && t > ts[i + 1]) i++;
  const h = ts[i + 1] - ts[i];
  if (h < 1e-6) return vs[i + 1];
  const tan = (k: number) => {
    if (k <= 0 || k >= n - 1) return 0;
    const h0 = ts[k] - ts[k - 1], h1 = ts[k + 1] - ts[k];
    if (h0 < 1e-6 || h1 < 1e-6) return 0;
    const d0 = (vs[k] - vs[k - 1]) / h0, d1 = (vs[k + 1] - vs[k]) / h1;
    if (d0 * d1 <= 0) return 0;
    const w1 = 2 * h1 + h0, w2 = h1 + 2 * h0;
    return (w1 + w2) / (w1 / d0 + w2 / d1);
  };
  const u = (t - ts[i]) / h, u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * vs[i] + (u3 - 2 * u2 + u) * h * tan(i) + (3 * u2 - 2 * u3) * vs[i + 1] + (u3 - u2) * h * tan(i + 1);
}

const KEYS = Object.keys({
  hy: 0, hz: 0, hx: 0, sp: 0, py: 0, pr: 0, tw: 0, sz: 0, hd: 0, hdy: 0,
  sLx: 0, sLy: 0, sLz: 0, eL: 0, eLz: 0, sRx: 0, sRy: 0, sRz: 0, eR: 0, eRz: 0,
  tLx: 0, tLy: 0, kL: 0, kLz: 0, tRx: 0, tRy: 0, kR: 0, kRz: 0, tLt: 0, tRt: 0, skirt: 0, aL: 0, aR: 0, aLz: 0, aRz: 0,
  cL: 0, cR: 0, tL: 0, tR: 0, iL: 0, iR: 0, pL: 0, pR: 0, fsL: 0, fsR: 0, wfL: 0, wfR: 0, wdL: 0, wdR: 0, wtL: 0, wtR: 0, toeL: 0, toeR: 0,
} satisfies J) as (keyof J)[];
/** Joint angles of one frame (the model studio reads and overrides them). */
export type Joints = J;
export const JOINT_KEYS: readonly (keyof J)[] = KEYS;

/**
 * How far a real body bends (the user: "it can't go beyond the real world human body"): every pose, blend, studio
 * slider and solver result is held inside these before it reaches the skin. Human ranges of motion, widened only
 * where a pose the user approved needs more because the rig stands in for a joint it lacks (the ankle roll and the
 * sideways knee fold of sukhasana do the hip's turning-out; the forearm twist carries the upper arm's turn too).
 * The ranges every animation uses were recorded in the model studio first (Dec 2026); none is cut by these.
 * Signs: elbows bend -, knees +, hips forward -, spine and head forward +, ankle toes-down +; the left shoulder
 * swings out to the side with -, the right with +.
 */
const LIMITS: Partial<Record<keyof J, [number, number]>> = {
  sp: [-0.5, 1.05], tw: [-0.7, 0.7], sz: [-0.55, 0.55], py: [-0.6, 0.6], pr: [-0.5, 0.5],
  hd: [-0.75, 0.85], hdy: [-1.3, 1.3],
  // shoulder: up overhead ~180°, back ~60°, across the body ~50°
  sLx: [-3.1, 1.0], sRx: [-3.1, 1.0], sLy: [-1.4, 1.4], sRy: [-1.4, 1.4], sLz: [-3.1, 0.9], sRz: [-0.9, 3.1],
  // elbow: a hinge, ~150° and a touch past straight
  eL: [-2.6, 0.08], eR: [-2.6, 0.08],
  // hip ~130° forward (knee bent), ~30° back; knee ~155°, a touch past straight
  tLx: [-2.3, 0.55], tRx: [-2.3, 0.55], tLy: [-0.8, 0.8], tRy: [-0.8, 0.8], tLt: [-0.5, 1.6], tRt: [-0.5, 1.6],
  kL: [-0.9, 2.8], kR: [-0.9, 2.8], kLz: [-0.05, 2.3], kRz: [-2.3, 0.05], // (below -0.25 only rolled across: see below)
  aL: [-0.75, 1.65], aR: [-0.75, 1.65], aLz: [-1.35, 0.45], aRz: [-0.45, 1.35],
  // wrist: no folding flat either way; forearm turn with the upper arm's help
  wfL: [-1.45, 1.45], wfR: [-1.45, 1.45], wdL: [-1.1, 1.1], wdR: [-1.1, 1.1], wtL: [-2.3, 2.3], wtR: [-2.3, 2.3],
  toeL: [-0.3, 1.0], toeR: [-0.3, 1.0],
};
const LIMIT_KEYS = Object.keys(LIMITS) as (keyof J)[];

/**
 * How fast each joint may move while it blends toward a new pose (per second): angles in radians, the hips in metres,
 * the hand's curl / thumb / index / spread in their own units. A pose change used to start at full speed: the
 * first frame of a pranam, a wave or the end of a warm-up turned a forearm or the fingers 35-40° at once, a visible
 * snap (tests/bones.test.ts measures it). Faster than any of the game's own movements (a running arm peaks ~11 rad/s
 * at the elbow's far end, ~7 rad/s at the shoulder), so cycles keep their swing.
 */
const RATE: Partial<Record<keyof J, number>> = { hy: 1.6, hz: 1.6, cL: 5, cR: 5, tL: 5, tR: 5, iL: 5, iR: 5, pL: 5, pR: 5, fsL: 6, fsR: 6, skirt: 4 };
const RATE_ANGLE = 12;
/**
 * The stride's joints. Running, they swing through a whole cycle about 1.5 times a second, and the knee's target moves
 * up to ~0.4 rad a frame: the usual blend (dt*11, a jump eased in over 0.25 s whenever a target moves past JUMP_ANGLE
 * in a frame) cut the run to a shuffle, measured on Arjun at 4.5 m/s: the knee stayed 0.42-0.63 rad (its target folds
 * to 1.7), the feet swung +-25 cm and never planted. While a run is steady these follow their targets closely
 * (see gaitK); the walk keeps the usual blend, which its tuning assumes.
 */
// (the hands keep the usual blend: the run's hand shapes were tuned through it, and followed closely their turns
// read as finger snaps)
const GAIT_KEYS = new Set<string>(["hy", "hz", "sp", "py", "pr", "tw", "sz", "sLx", "sLz", "eL", "sRx", "sRz", "eR", "tLx", "kL", "tRx", "kR", "aL", "aR", "toeL", "toeR"]);
/**
 * A joint's target that moves more than this in one frame has jumped (a new pose, a move or habit starting or ending,
 * an animation handing back to standing), rather than moving as part of a motion: radians, or metres for the hips.
 */
const JUMP_ANGLE = 0.12;
/** How soft the walk's sole minimum is (m): the hips ease from one foot onto the other instead of switching. */
const SOLE_SOFT = 0.012;
const JUMP_HIPS = 0.02;
/** After a jump, how long (s) the joint takes to come up to its full blend speed (see apply). */
const EASE_IN = 0.25;
/** seated poses: sitting down, getting up and squatting blend over about a second, not in a fifth of one */
const SEATED: Pose[] = ["sit", "bench", "squat"];

/** Hold the joints in their human ranges (the elbow can only bend sideways once it is bent: it is a hinge). */
function limitJoints(j: J) {
  for (const k of LIMIT_KEYS) {
    const [lo, hi] = LIMITS[k]!;
    const v = j[k];
    if (v < lo) j[k] = lo;
    else if (v > hi) j[k] = hi;
  }
  // a knee rolled across (sitting cross-legged) leans its shin down toward the floor with a negative pitch: there it
  // is the thigh turned out less than all the way, not a knee bent backwards. The pitch's backward part is the pitch
  // times the roll's cosine, kept under ~9 degrees (the bone harness allows 10)
  const lean = (z: number) => {
    const c = Math.cos(z);
    return c <= 0.15 ? -0.9 : Math.min(-0.25, Math.max(-0.9, -Math.asin(Math.min(1, 0.15 / c))));
  };
  j.kL = Math.max(lean(j.kLz), j.kL);
  j.kR = Math.max(lean(-j.kRz), j.kR);
  const side = (e: number) => 0.15 + 0.45 * Math.min(1, Math.max(0, -e) / 1.2);
  const zl = side(j.eL), zr = side(j.eR);
  j.eLz = Math.max(-zl, Math.min(zl, j.eLz));
  j.eRz = Math.max(-zr, Math.min(zr, j.eRz));
}

/** Leaping clear of a car (the Npc carries the body along its arc), in seconds. */
const LEAP_LEN = 1.2;
/** Sashtang dandavat pranam timeline, in seconds. */
const DANDAVAT_LEN = 8.35;
/** how much the shoulders turn back against the dandavat's breathing (spine bend), lying with the arms out: solved on
 *  Arjun, the palms stay 1-4 mm above the floor through the breath (they rose and sank ±1 cm with it) */
const BREATH_ARM = -2;

let sharedMat: StandardMaterial | null = null;
function personMat(scene: Scene) {
  if (sharedMat && sharedMat.getScene() === scene) return sharedMat;
  sharedMat = new StandardMaterial("personMat", scene);
  sharedMat.diffuseColor = Color3.White();
  sharedMat.specularColor = new Color3(0.07, 0.07, 0.07);
  sharedMat.specularPower = 24;
  CharacterLight.rim(sharedMat);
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
    CharacterLight.add([body]);
  }
}

/** the stair IK's hip joint height over the hips node's place (measured on the bodies: at -0.02 the planted foot stood 2.2 cm over its tread, at +0.002 a climbing foot pressed 2.3 cm into it) */
const STAIR_HIP = -0.008;
/** the same for the run's IK (measured: at the stairs' value the planted foot stood 1.0 cm over the ground) */
const RUN_HIP = 0.002;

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
  readonly face: Face = { ...FACE_REST, lidL: 0.05, lidR: 0.05 };
  private expr: { kind: Expression; t: number; len: number } | null = null;
  /** how strongly the heart-eyes look shows (0..1) and its two hearts while it does */
  private loveK = 0;
  /** a laugh under way (0..1) and its "ha" this moment (0..1), for the jaw, the head and the chest */
  private laughK = 0;
  private laughP = 0;
  private hearts: Mesh[] | null = null;
  private heartsHooked = false;
  private blinkIn = 1 + Math.random() * 4;
  private blinkT = -1;
  /** Walk or run on the spot at this speed (m/s) whatever the body really does (admin page). */
  forceSpeed: number | null = null;
  /** Seated idle moves (in pose "sit" or "squat"): set for the sadhu, the poor man and the old smoker. */
  sitIdle: SitIdle | null = null;
  private sitAct: { kind: string; t: number; len: number } | null = null;
  private sitWait = 2 + Math.random() * 4;
  private sitLast = "";
  private sitPhase = Math.random() * 10;
  /** Each person claps a little off the others' beat. */
  private clapPhase = Math.random() * 0.6;
  /** The Blender body, once loaded (the blocky stand-in body is hidden then). */
  skin: SkinnedBody | null = null;
  /** the body's parts as solids: arms rest against the torso, head and thighs instead of passing into them */
  readonly contact: BodyContact;
  /** frames until the parts are measured from the worn body (it needs a frame drawn first) */
  private measureIn = -1;
  private dtNow = 0;
  /** Idle antics (the player): after standing still a while he hums, warms up, stretches... Any movement ends it at once. */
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
  /** seconds left of a slow blend into or out of a seated pose */
  private seatBlend = 0;
  /** walking or running this frame */
  private moving = false;
  /** the blend speed, smoothed (apply) */
  private kNow = -1;
  /** how far a steady run's stride joints follow their targets directly (0 walking or posing .. 1 running; eased) */
  private gaitK = 0;
  /** each joint's target last frame, and how far into its ease-in a joint is after its target jumped (apply) */
  private lastTarget = new Map<keyof J, number>();
  private easeT = new Map<keyof J, number>();
  /** each joint's target speed last frame (rad/s, m/s for the hips): a jump is a target leaping far past it */
  private lastSpeed = new Map<keyof J, number>();
  /** A gesture made while sitting cross-legged (the katha's vachak talking, an ahuti at the havan, a pranam
   *  from the durrie): it moves the arms and head only, the legs stay crossed (they used to stand up). */
  private seatGest: "talk" | "give" | "pranam" | "bless" | null = null;
  private seatGestT = 0;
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
    this.contact = new BodyContact(
      { hips: this.hips, spine: this.spine, head: this.head, shL: this.shL, elL: this.elL, palmL: this.palmL,
        shR: this.shR, elR: this.elR, palmR: this.palmR, thL: this.thL, knL: this.knL, thR: this.thR, knR: this.knR,
        anL: this.anL, anR: this.anR },
      BodyContact.defaults(s, fem, B, torsoLen),
    );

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
      const hk = childHead(id, this.height);
      if (hk !== 1) {
        const head = this.skin.root.getDescendants(false).find((n) => /(^|_)head$/.test(n.name)) as TransformNode | undefined;
        head?.scaling.setAll(hk);
      }
      if (this.shown) {
        // the body arrived while the person is hidden (in a car): it shows when they get out, the stand-in doesn't
        this.shown = this.shown.filter((m) => m !== this.body);
        for (const m of this.skin.meshes) if (m.isVisible) (m.isVisible = false), this.shown.push(m);
      }
      for (const p of this.props) p.setEnabled(true);
      this.skin.update(this.shoesOn, this.j);
      this.measureIn = 3;
    } catch (e) {
      if (!this.root.isDisposed()) console.warn(`Blender body "${id}" unavailable, keeping the stand-in`, e);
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
      tLx: 0, tLy: 0, kL: 0.02, kLz: 0, tRx: 0, tRy: 0, kR: 0.02, kRz: 0, tLt: 0, tRt: 0, aL: -0.02, aR: -0.02, aLz: 0, aRz: 0,
      skirt: 1,
      // relaxed hands hanging beside the thighs, as in a standing reference photo: fingers long and
      // side by side (spread -0.98: together; c -0.05: all but straight), the hand turned (wt -0.47)
      // so the palm faces the thigh with the thumb forward. Tuned by eye on Arjun with the ?hands panel.
      cL: REST_HAND.c, cR: REST_HAND.c, tL: REST_HAND.t, tR: REST_HAND.t, iL: REST_HAND.i, iR: REST_HAND.i, pL: 0, pR: 0,
      fsL: REST_HAND.fs, fsR: REST_HAND.fs, wfL: REST_HAND.wf, wfR: REST_HAND.wf, wdL: REST_HAND.wd, wdR: REST_HAND.wd,
      wtL: REST_HAND.wt, wtR: REST_HAND.wt, toeL: 0, toeR: 0,
    };
  }

  /** Cross-legged sukhasana, as at a puja, havan or katha (the user's reference sheets): knees low and apart, the
   *  shins crossed with each foot tucked under the other knee, lying on its outer edge with the sole turned up (the
   *  feet used to stand on their heels in front of the lap, toes up), the back tall, the hands resting on the knees
   *  palm up in chin mudra. Found on Mehta-bhai by measuring: the seat on the floor (it hovered 6 cm up; the user:
   *  "the back required little more to touch with floor"), nothing below it, ankles under the far knee, the
   *  wrists on the knees. (The left shin rides a little above the right, so they don't pass through each other.) */
  /** Sitting down cross-legged, each leg's own keys from the landing to the seat: rows of [s, the thigh's pitch against
   *  the floor, its yaw, its turn (the hip), the knee's pitch and roll, the ankle's pitch and roll], the right leg in its
   *  own signs. The landing before them and the seat after them (at CROSS_END) are the transition's own. Solved on
   *  Arjun's legs, every 0.05 s, from a plain blend nudged so each foot stays on the floor (it sank 3-24 cm): the left
   *  foot slides forward out of the way (to 1.7 s), the right knee falls out and its foot slides in along the floor
   *  under the left knee (to 2.1 s), and from 1.75 s the left knee falls out too and its foot sweeps across in front of
   *  the right shin (to 2.3 s): the two folding together kept a dhoti from tearing open between the thighs. (In mirror
   *  image both feet met in the middle and went through each other, then the shins did.) The feet stay at least 23 cm
   *  apart, a foot 8 cm or more from the other shin, neither more than 3 cm off the floor. Mutable for the probes. */
  static CROSS_KEYS: { L: number[][]; R: number[][] } = {
    L: [
      [1.55, -2.685, -0.231, 0.004, 2.295, 0, 0.26, -0.037],
      [1.6, -2.59, -0.268, 0.002, 2.076, 0, 0.406, -0.057],
      [1.65, -2.459, -0.313, -0.001, 1.788, 0, 0.566, -0.093],
      [1.7, -2.355, -0.347, 0, 1.566, 0, 0.684, -0.121],
      [1.75, -2.319, -0.358, 0.017, 1.492, 0.001, 0.733, -0.119],
      [1.8, -2.299, -0.361, 0.079, 1.47, 0.002, 0.754, -0.126],
      [1.85, -2.284, -0.368, 0.206, 1.465, 0.004, 0.73, -0.102],
      [1.9, -2.255, -0.377, 0.387, 1.478, 0.009, 0.702, -0.051],
      [1.95, -2.2, -0.389, 0.617, 1.524, 0.014, 0.619, 0.033],
      [2, -2.116, -0.394, 0.851, 1.573, 0.02, 0.583, 0.083],
      [2.05, -2.005, -0.395, 1.071, 1.651, 0.022, 0.624, 0.164],
      [2.1, -1.896, -0.399, 1.22, 1.722, 0.021, 0.683, 0.197],
      [2.15, -1.801, -0.401, 1.322, 1.794, 0.015, 0.722, 0.223],
      [2.2, -1.729, -0.403, 1.391, 1.844, 0.009, 0.743, 0.234],
      [2.25, -1.681, -0.404, 1.43, 1.876, 0.003, 0.752, 0.236],
      [2.3, -1.656, -0.404, 1.445, 1.891, 0, 0.756, 0.234],
    ],
    R: [
      [1.55, -2.691, 0.202, 0.033, 2.322, -0.004, 0.216, 0.044],
      [1.6, -2.688, 0.199, 0.051, 2.274, -0.006, 0.262, 0.052],
      [1.65, -2.665, 0.205, 0.114, 2.227, -0.011, 0.304, 0.09],
      [1.7, -2.624, 0.237, 0.267, 2.2, -0.016, 0.296, 0.007],
      [1.75, -2.595, 0.271, 0.449, 2.229, -0.017, 0.227, -0.075],
      [1.8, -2.542, 0.3, 0.635, 2.246, -0.019, 0.241, -0.15],
      [1.85, -2.362, 0.332, 0.919, 2.241, -0.026, 0.289, -0.25],
      [1.9, -2.148, 0.355, 1.139, 2.265, -0.028, 0.433, -0.309],
      [1.95, -1.951, 0.369, 1.28, 2.287, -0.021, 0.586, -0.341],
      [2, -1.806, 0.382, 1.365, 2.283, -0.012, 0.687, -0.345],
      [2.05, -1.707, 0.395, 1.417, 2.275, -0.004, 0.744, -0.337],
      [2.1, -1.656, 0.402, 1.452, 2.268, 0, 0.771, -0.336],
    ],
  };
  static CROSS_END = 2.45;

  /** Sukhasana, cross-legged: the right shin folded in close to the body, the left lying just in front of it, each
   *  foot on its outer edge on the floor by the other knee. The hips turned out (83 degrees) with the knees plain hinges
   *  (they used to fold sideways at the knee, which a knee can't, and twisted the feet hard over to lie flat). (The old
   *  mirror-image legs crossed their shins through each other, 2 cm between the bones where they met, and pushed each
   *  foot 6-7 cm into the other thigh with the left foot 5 cm off the floor.) Solved on Arjun's legs (tests: the shins
   *  8 cm apart, both feet on the floor), checked on every body. */
  static SUKHASANA: Partial<J> = {
    hy: 0.09, tLx: -1.656, tRx: -1.656, tLy: -0.404, tRy: 0.402, tLt: 1.445, tRt: 1.452, kL: 1.891, kR: 2.268, kLz: 0, kRz: 0,
    aL: 0.756, aR: 0.771, aLz: 0.234, aRz: -0.336, skirt: 0.22,
    sLx: -0.35, sLz: -0.15, eL: -0.75, sRx: -0.35, sRz: 0.15, eR: -0.75,
    cL: 0.25, cR: 0.25, tL: 0.6, tR: 0.6, iL: -0.6, iR: -0.6, fsL: -0.4, fsR: -0.4,
    wtL: -1.0, wtR: -1.0, wfL: 0, wfR: 0,
  };

  /** Vajrasana, kneeling back on the heels as women in a saree sit at a puja, havan or katha: knees together on the
   *  floor ahead, the shins flat behind with the tops of the feet on the ground, the seat on the heels, the back tall,
   *  the hands resting on the thighs. hy is for Arjun's size (scaled per body). The legs are the leg chain's: the
   *  knee on the floor 39 cm ahead of the hips, the thigh down to it, the shin straight back along the floor. */
  static VAJRASANA: Partial<J> = {
    hy: 0.215, hz: 0, tLx: -1.175, tRx: -1.175, tLy: -0.05, tRy: 0.05, kL: 2.75, kR: 2.75, aL: 1.05, aR: 1.05,
    skirt: 0.12, sp: 0.03,
    sLx: -0.42, sLz: -0.08, eL: -0.55, sRx: -0.42, sRz: 0.08, eR: -0.55,
    cL: 0.3, cR: 0.3, tL: 0.4, tR: 0.4, iL: -0.2, iR: -0.2, fsL: -0.5, fsR: -0.5,
    wtL: 1.2, wtR: 1.2, wfL: 0.15, wfR: 0.15,
  };

  /** How they sit on a floor (PersonSpec.floorSit). */
  floorStyle(): "sukha" | "vajra" {
    return this.spec.floorSit ?? (this.spec.lowerStyle === "saree" ? "vajra" : "sukha");
  }

  /** Sitting down on a floor from standing: how far in front of the seat the feet stand as it starts (m). The body
   *  lowers onto the seat behind them (cross-legged: the feet stay where they stood until they cross in front of the
   *  lap; kneeling: the knees come down a little ahead of them and the seat goes back onto the heels). Standing up,
   *  the person rises over the same spot. standSpot gives where to stand to sit at a seat. */
  floorSitReach() {
    return (this.floorStyle() === "vajra" ? 0.2 : 0.3) * this.s;
  }

  /** Sitting on a bench (a seat, a cot): how far in front of the place on it the feet are (m), the seated legs' reach
   *  (seatLegs for the seat set, else the park bench's own pose). Where the feet stand as the sit-down starts. */
  benchReach() {
    const L = this.legGeo();
    let th = 1.3, kn = 1.3, hz = -0.02, hy = 0.6;
    if (this.seat) {
      const j = {} as J;
      this.seatLegs(j, this.seat.h, this.seat.full);
      th = -j.tLx;
      kn = j.kL;
      hz = j.hz;
      hy = j.hy;
    }
    return this.ankleAt(L, hy, hz, 0, th, kn).z - this.standAnkle(L).z;
  }

  /**
   * The legs that reach for the floor (seated, getting down onto a bench): a worn body's own (SkinnedBody.legs: its
   * thigh T and shin S, its thigh joints oy under and oz ahead of the hips joint), else the rig's; A: the ankle joints'
   * height over the ground standing on the soles.
   */
  private legGeo() {
    const s = this.s, g = this.skin?.legs;
    const T = g?.T ?? 0.42 * s, S = g?.S ?? 0.42 * s, oy = g?.oy ?? -0.02, oz = g?.oz ?? 0;
    return { T, S, oy, oz, A: this.hipY + (this.skin?.soleFit ?? 0) + oy - T - S };
  }
  /** An ankle joint from the place (z forward, y up), the hips joint at (hz, hy) pitched hx and the leg's thigh `th`
   *  forward of hanging down, its knee bent `kn` (legGeo's legs). */
  private ankleAt(L: { T: number; S: number; oy: number; oz: number }, hy: number, hz: number, hx: number, th: number, kn: number) {
    return {
      z: hz + L.oz * Math.cos(hx) + L.oy * Math.sin(hx) + L.T * Math.sin(th) + L.S * Math.sin(th - kn),
      y: hy + L.oy * Math.cos(hx) - L.oz * Math.sin(hx) - L.T * Math.cos(th) - L.S * Math.cos(th - kn),
    };
  }
  /** Standing still on the soles (the standing pose's legs: an elder's knees a little bent over the stick): an ankle
   *  joint from the place. */
  private standAnkle(L = this.legGeo()) {
    return this.ankleAt(L, this.hipY + (this.skin?.soleFit ?? 0), 0, 0, 0, 0.02 + (this.idleKind === "elder" ? 0.06 : 0));
  }
  /** Knees turned out on a seat (tLy, tRy), the feet left where they stand: each shin leans in under its knee (a roll
   *  at the knee, the sole kept flat by the ankle's). Without it the feet went out with the knees: 3-4 cm sideways
   *  under a man sitting down on a bench, his feet sliding apart on the ground. */
  private feetUnderKnees(j: J) {
    const L = this.legGeo();
    // (the turn takes the whole leg out by its reach ahead of the hips, the shin's own lean too: the knee and the
    // ankle, from the hips' frame)
    const roll = (ty: number, tx: number, kn: number) =>
      Math.asin(Math.max(-0.35, Math.min(0.35, (-Math.sin(ty) * (L.T * Math.sin(-tx) + L.S * Math.sin(-tx - kn))) / L.S)));
    j.kLz = roll(j.tLy, j.tLx, j.kL);
    j.kRz = roll(j.tRy, j.tRx, j.kR);
    j.aLz = -j.kLz;
    j.aRz = -j.kRz;
  }

  /** Where to stand, facing away from it, to sit down on the bench at `seat` facing `yaw` (sitOnBench). Set `seat`'s
   *  height first: it moves the feet. */
  benchSpot(seat: Vector3, yaw: number) {
    const r = this.benchReach();
    return new Vector3(seat.x + Math.sin(yaw) * r, seat.y, seat.z + Math.cos(yaw) * r);
  }

  /** Getting down onto a bench or up off it just now (sitOnBench, upFromBench). */
  private btrans: { up: boolean; t: number; len: number; reach: number; from: J } | null = null;

  /**
   * Sit down on the bench behind the feet, from standing at benchSpot with the back to it: the feet stay where they
   * stand, the hips go back and down onto the seat as the trunk leans out over the feet to keep the balance, and the
   * back settles against the backrest. The person's place moves back onto the seat as it starts (onShift; the body
   * stays where it stands). Put down out of sight of any skin, or already sitting: just sitting.
   * (setPose("bench") on its own puts a person straight onto a seat they already stand on: a bus seat, a cot.)
   */
  sitOnBench() {
    const onFeet = !SEATED.includes(this.pose) && this.pose !== "fallen" && this.pose !== "dandavat" && this.pose !== "leap";
    if (!this.j || !this.skin || !onFeet) return this.setPose("bench");
    const reach = this.benchReach();
    const from = { ...this.j };
    this.setPose("bench");
    this.shiftPlace(-reach);
    this.btrans = { up: false, t: 0, len: this.benchLen(), reach, from };
  }

  /** Up off the bench the way they sat down: the place moves forward over the feet (onShift), the trunk leans out over
   *  them and the hips rise off the seat onto them. */
  upFromBench() {
    if (this.pose !== "bench") return;
    if (!this.j || !this.skin) return this.setPose("none");
    const reach = this.benchReach();
    const from = { ...this.j };
    this.setPose("none");
    this.shiftPlace(reach);
    this.btrans = { up: true, t: 0, len: this.benchLen() * 0.92, reach, from };
    // (no idle gesture, a weight shift onto one leg, while getting up and finding the feet)
    this.idleT = 0;
    this.idleGesture = -1;
    this.idleNext = Math.max(this.idleNext, 3);
  }

  /** An elder takes the bench slower, and leans out further (a stoop, a stick). */
  private get benchElder() {
    return (this.spec.stoop ?? 0) >= 0.03 || !!this.stick;
  }
  private benchLen() {
    return this.benchElder ? 1.95 : 1.45;
  }

  /**
   * The bench sit-down's or stand-up's joints now, over the steady pose (the seated one, or the standing one). The hips
   * follow keyed curves (how far back from the feet, how far down, the trunk's lean); the legs reach from them to the
   * feet where they stand (two bones, the knee forward, the soles flat); the rest of the body goes from the one pose to
   * the other as the hips go back.
   */
  private benchAt(steady: J): J {
    const b = this.btrans!;
    const k = Math.min(1, b.t / b.len);
    const sitJ = b.up ? b.from : steady;
    const standJ = b.up ? steady : b.from;
    const R = b.reach;
    // the body's own legs (a worn body's bones: with the rig's, an old woman's feet slid 4-5 cm as she sat down), the
    // feet where they stand (from the place now: in front of the seat sitting down, the place being on it; under it
    // standing up), the hips' height standing (the soles under them) and seated
    const L = this.legGeo();
    const F = this.standAnkle(L);
    const fz = F.z + (b.up ? 0 : R);
    const H0 = standJ.hy + (this.skin?.soleFit ?? 0);
    const H1 = sitJ.hy;
    // [k, how far back from over the feet to over the seat (0..1), how far down (0..1), the trunk's lean (rad)]
    // down: knees and hips give together, the hips go back as the trunk leans out, the seat is found, the back settles;
    // up: the trunk leans out first with the hips still on the seat, then they lift and come forward over the feet
    const keys: [number, number, number, number][] = b.up
      ? [[0, 1, 1, 0], [0.24, 0.98, 1, 0.5], [0.42, 0.8, 0.9, 0.66], [0.66, 0.3, 0.32, 0.36], [0.86, 0.05, 0.04, 0.08], [1, 0, 0, 0]]
      : [[0, 0, 0, 0], [0.22, 0.08, 0.1, 0.22], [0.5, 0.52, 0.78, 0.6], [0.72, 0.92, 0.97, 0.48], [0.84, 1, 1, 0.34], [1, 1, 1, 0]];
    const ts = keys.map((q) => q[0]);
    const back = pchip(ts, keys.map((q) => q[1]), k);
    const down = pchip(ts, keys.map((q) => q[2]), k);
    const lean = pchip(ts, keys.map((q) => q[3]), k) * (this.benchElder ? 1.2 : 1);
    // the rest of the body: from the one pose to the other as the hips go back
    const m = back * back * (3 - 2 * back);
    const out = { ...standJ };
    for (const key of Object.keys(out) as (keyof J)[]) out[key] = standJ[key] + (sitJ[key] - standJ[key]) * m;
    // the standing place from the place now (sitting down the place is on the seat already)
    const feet = b.up ? 0 : R;
    const hTot = H0 + (H1 - H0) * down;
    const hz = feet + standJ.hz + back * (sitJ.hz - standJ.hz - R);
    out.hy = hTot - this.soleLift();
    out.hz = hz;
    out.hx += lean;
    out.sp += lean * 0.12;
    // (the eyes stay ahead of the feet, not on the floor)
    out.hd -= lean * 0.55;
    // the legs from the thigh joints (on the hips, turned with their lean) to the feet: two bones in the leg's plane,
    // the knee forward
    const T = L.T, S = L.S, hx = out.hx;
    const dx = fz - (hz + L.oz * Math.cos(hx) + L.oy * Math.sin(hx));
    const dy = hTot + L.oy * Math.cos(hx) - L.oz * Math.sin(hx) - F.y;
    const d = Math.min(Math.hypot(dx, dy), (T + S) * 0.9995);
    const th = Math.atan2(dx, dy) + Math.acos(Math.max(-1, Math.min(1, (T * T + d * d - S * S) / (2 * T * d))));
    const kn = Math.PI - Math.acos(Math.max(-1, Math.min(1, (T * T + S * S - d * d) / (2 * T * S))));
    // into the steady legs at either end (a child's feet hang from a bus seat; standing, the pose's own knees)
    const seatEnd = b.up ? 1 - smoothstep01(k / 0.18) : smoothstep01((k - 0.84) / 0.16);
    const standEnd = b.up ? smoothstep01((k - 0.86) / 0.14) : 1 - smoothstep01(k / 0.1);
    const ends = Math.max(seatEnd, standEnd);
    const endJ = seatEnd >= standEnd ? sitJ : standJ;
    const legs = { tx: -th - out.hx, kn, an: th - kn };
    out.tLx = legs.tx + (endJ.tLx + endJ.hx - out.hx - legs.tx) * ends;
    out.tRx = legs.tx + (endJ.tRx + endJ.hx - out.hx - legs.tx) * ends;
    out.kL = kn + (endJ.kL - kn) * ends;
    out.kR = kn + (endJ.kR - kn) * ends;
    out.aL = legs.an + (endJ.aL - legs.an) * ends;
    out.aR = legs.an + (endJ.aR - legs.an) * ends;
    // (the knees part as the seat is found, the feet staying put)
    this.feetUnderKnees(out);
    return out;
  }

  /**
   * A low stool (a patla or chowki) under a floor seat: its height and how far its back edge is behind the seat (m).
   * Set before sitting down there: the person stands behind it, steps up onto it (three steps, the right foot first),
   * and sits down on its top as on a floor (cross-legged; the hips raised by its height, the person's place staying on
   * the floor under them). Standing up runs it backwards and steps back down off it, and it clears itself once they
   * stand. (Kneeling sitters sit on the floor beside it: their keys have no climb.)
   */
  stool: { h: number; back: number } | null = null;
  /** the stepping up onto a stool before sitting down on it, and back down after standing up (s) */
  static CLIMB = 1.75;
  /** how much the seated hips are raised over the floor under the place: the stool's height, cross-legged on one */
  seatRise() {
    return this.stool && this.floorStyle() === "sukha" ? this.stool.h : 0;
  }
  /** The stool's part of a sit-down starting now (null: none, or not for this way of sitting). behind: how far behind
   *  the seat the feet stand to step up onto it (its back edge, the foot's length ahead of the ankle, a little room). */
  private stoolTrans() {
    const st = this.stool;
    if (!st || this.floorStyle() !== "sukha") return null;
    return { h: st.h, behind: st.back + 0.24 * this.s, climb: PersonModel.CLIMB };
  }

  /** the next frame takes its pose's joints outright (setPose instant) */
  private snap = false;
  /** Getting down onto a floor or up off it, as it is done (keyed, played instead of the blend). `from`: the joints
   *  as they were when it began (where it starts from, so nothing jumps). stool: stepping up onto one first (down) or
   *  back down off it after (up). */
  private trans: {
    up: boolean; t: number; len: number; style: "sukha" | "vajra"; reach: number; from: J;
    stool: { h: number; behind: number; climb: number } | null;
  } | null = null;
  /** told to move the person's place (world, m): back onto the seat as a sit-down starts, forward over the feet as a
   *  stand-up starts. Without it (a body on its own) its root is moved. */
  onShift: ((v: Vector3) => void) | null = null;
  /** Where to stand to sit down on a floor at `seat` facing `yaw` (the feet stand a reach ahead of it). */
  standSpot(seat: Vector3, yaw: number) {
    // (onto a stool: behind it, to step up onto it)
    const st = this.stoolTrans();
    const r = st ? -st.behind : this.floorSitReach();
    return new Vector3(seat.x + Math.sin(yaw) * r, seat.y, seat.z + Math.cos(yaw) * r);
  }
  /** Move the person's place `d` m along their facing, the body staying where it is drawn (the hips' offset takes the
   *  difference this very frame, so nothing jumps even if the next update is a few frames off). */
  private shiftPlace(d: number) {
    const yaw = this.root.rotation.y;
    const v = new Vector3(Math.sin(yaw) * d, 0, Math.cos(yaw) * d);
    // (a body on its own, the studio's, moves its own root)
    if (this.onShift) this.onShift(v);
    else this.root.position.addInPlace(v);
    if (this.j) {
      this.j.hz -= d;
      this.place(this.j);
      // and the worn body with it now: it rides on the root, so until its next update it was drawn a reach off for a
      // frame (a townsperson sitting down from a walk, the shift made after the frame's pose: a 38 cm flick back)
      this.skin?.update(this.shoesOn, this.j, this.face, Wind.gust, 0);
    }
  }
  /** Sitting down onto a floor or getting up off it just now (the person waits for it). */
  get settling() {
    return this.trans !== null || this.btrans !== null;
  }

  /** The rig's leg (PersonModel's constructor): thigh, shin, the ankle over the floor standing, the thigh joints
   *  below the hips. One leg with the foot flat on the floor, the thigh `th` forward of hanging straight down and the
   *  knee bent `kn`: the joints, and where that puts the hips over the floor and ahead of the ankle. */
  private legChain(th: number, kn: number, splay = 0) {
    const s = this.s, T = 0.42 * s, S = 0.42 * s, A = 0.07 * s;
    return {
      j: { tLx: -th, tRx: -th, kL: kn, kR: kn, aL: th - kn, aR: th - kn, kLz: 0, kRz: 0, tLt: 0, tRt: 0, aLz: 0, aRz: 0 } as Partial<J>,
      hy: A + T * Math.cos(th) + S * Math.cos(th - kn),
      fwd: (T * Math.sin(th) + S * Math.sin(th - kn)) * Math.cos(splay),
    };
  }
  /** Kneeling: the knee joint over the floor, and one leg with the knee down, the shin flat on the floor behind it and
   *  the thigh `th` forward of upright: the hips' height and how far they are behind the knee. */
  private kneelChain(th: number, splay = 0) {
    const s = this.s, T = 0.42 * s;
    return { hy: 0.035 * s + 0.02 + T * Math.cos(th), back: T * Math.sin(th) * Math.cos(splay) };
  }

  /**
   * The keys of a sit-down onto the floor, in time from standing (the stand-up runs them backwards, a little quicker),
   * from `stand` to the steady seated pose `seated`; hz is from the seat (the person's place while sitting).
   * - cross-legged: the knees bend into a squat leaning forward with the arms out for balance, the right hand goes
   *   down to the floor beside the hip, the seat lands behind the feet with the knees up, then the knees fall out
   *   and the shins cross, the hands come onto the knees. The feet stay on their spot until they cross.
   * - kneeling: bowing a little, the knees bend and come down onto the floor a little ahead of the feet (the feet
   *   going back, onto their tops), then the seat goes back down onto the heels, the hands sliding down the thighs.
   * planted: between these times the feet stay on their spot (cross-legged), or the knees on theirs (kneeling).
   */
  private floorKeys(stand: J, seated: J, style: "sukha" | "vajra", reach: number, rise = 0) {
    const at = (base: J, over: Partial<J>) => Object.assign({ ...base }, over);
    const s = this.s;
    if (style === "vajra") {
      const D = PersonModel.DV;
      const knee = 0.387 * s; // where the knees go down: as far ahead of the seat as they are kneeling back on the heels
      const arms = { sLx: -0.3, sRx: -0.3, sLz: -0.1, sRz: 0.1, eL: -0.45, eR: -0.45, sLy: 0, sRy: 0, cL: 0.3, cR: 0.3, tL: 0.3, tR: 0.3 };
      const half = at(stand, { ...D.half, hy: (D.half.hy ?? 0.9) * s, hz: reach + (knee - reach) * 0.35, sp: 0.28, hd: 0.15, ...arms });
      const touch = at(stand, { ...D.touch, hy: (D.touch.hy ?? 0.81) * s, hz: reach + (knee - reach) * 0.7, sp: 0.24, hd: 0.15, ...arms, sLx: -0.4, sRx: -0.4 });
      const k0 = this.kneelChain(0);
      const kneel = at(stand, { ...D.kneel, hy: k0.hy, hz: knee, sp: 0.14, hd: 0.1, ...arms, sLx: -0.42, sRx: -0.42, eL: -0.55, eR: -0.55, tLy: -0.05, tRy: 0.05 });
      // halfway back onto the heels: the thighs leaning back, the hands on the thighs
      const kb = this.kneelChain(0.62, 0.05);
      const back = at(seated, { hy: kb.hy, hz: knee - kb.back, tLx: -0.62, tRx: -0.62, kL: 0.62 + Math.PI / 2, kR: 0.62 + Math.PI / 2, aL: 1.05, aR: 1.05, sp: 0.1 });
      const keys: [number, J][] = [[0, stand], [0.4, half], [0.72, touch], [1.05, kneel], [1.6, back], [2.05, seated], [2.25, seated]];
      return { keys, planted: [1.05, 2.05] as [number, number], knee };
    }
    const k1 = this.legChain(1.0, 1.75);
    const k2 = this.legChain(1.75, 2.5, 0.12);
    const k3 = this.legChain(2.69, 2.45, 0.22);
    const squat = at(stand, {
      ...k1.j, hy: k1.hy + rise, hz: reach - k1.fwd, sp: 0.45, hd: -0.2, tLy: 0, tRy: 0,
      sLx: -0.75, sRx: -0.75, sLz: -0.1, sRz: 0.1, eL: -0.35, eR: -0.35,
    });
    const deep = at(stand, {
      ...k2.j, hy: k2.hy + rise, hz: reach - k2.fwd, sp: 0.55, hd: -0.15,
      // the left arm forward, the right goes down beside the hip to take the weight on the palm
      sLx: -0.85, sLz: -0.1, eL: -0.4,
      sRx: 0.25, sRz: 0.3, eR: -0.12, wfR: 1.1, wtR: 0, cR: 0.1, tR: 0.2, fsR: -0.2,
      tLy: -0.12, tRy: 0.12,
    });
    // (the thighs come up past the hips' reach, 154 degrees: the pelvis rolls back under them, the back staying tall)
    const land = at(stand, {
      ...k3.j, hy: k3.hy + rise, hz: reach - k3.fwd, hx: -0.39, tLx: -2.3, tRx: -2.3, sp: 0.51, hd: 0.05, tLy: -0.22, tRy: 0.22,
      sLx: -0.5, sLz: -0.2, eL: -0.9,
      sRx: 0.5, sRz: 0.27, eR: -0.08, wfR: 1.2, wtR: 0, cR: 0.1, tR: 0.2, fsR: -0.2,
    });
    // the knees falling out wide and the shins coming across, low over the floor: the feet slide in on their outer
    // edges and the left comes over the right shin. Found by a search on Arjun's legs (the feet no higher than
    // where they end, the shins clear of each other, the knees off the floor); a straight blend swung both feet up
    // 20 cm. The right hand stays on the floor until the legs are across.
    const mix = (f: number) => {
      const o = { ...seated };
      for (const key of KEYS) o[key] = land[key] + (seated[key] - land[key]) * f;
      return o;
    };
    const fall = Object.assign(mix(0.34), {
      hz: land.hz * 0.6, hx: -0.266, tLx: -1.948, tRx: -1.948, tLy: -0.269, tRy: 0.269, kL: 1.688, kR: 1.608, kLz: 0.578, kRz: -0.578,
      aL: 0.566, aR: 0.566, aLz: -0.462, aRz: 0.462, sp: 0.39,
      // (the right elbow starts to bend: the hand comes off the floor by bending, then swings round)
      sRx: land.sRx, sRz: land.sRz + 0.05, eR: -0.32, wfR: land.wfR, wtR: land.wtR, cR: land.cR, tR: land.tR, fsR: land.fsR,
    });
    const across = Object.assign(mix(0.67), {
      hz: land.hz * 0.25, hx: -0.006, tLx: -1.62, tRx: -1.62, tLy: -0.75, tRy: 0.75, kL: -0.112, kR: -0.192, kLz: 1.404, kRz: -1.404,
      aL: 0.835, aR: 0.835, aLz: -0.806, aRz: 0.806, sp: 0.1,
      // the right hand comes up off the floor out to the side, the elbow bent (swung straight through, it went under)
      sRx: -0.05, sRz: 0.45, eR: -1.1, wfR: 0.4,
    });
    const keys: [number, J][] = [[0, stand], [0.55, squat], [1.05, deep], [1.5, land], [1.8, fall], [2.08, across], [2.38, seated], [2.55, seated]];
    return { keys, planted: [0, 1.5] as [number, number], knee: 0 };
  }

  /** The sit-down's or stand-up's joints now, over the steady pose `steady` (the seated one, or the standing one). */
  private transAt(steady: J): J {
    const tr = this.trans!;
    const st = tr.stool;
    const C = st ? st.climb : 0;
    const rise = st ? st.h : 0;
    // where the person's place is from the seat meanwhile: on it sitting down; standing up, over the feet (behind the
    // stool, off it). Every hz below is from the seat, then from the place.
    const sh = tr.up ? (st ? -st.behind : tr.reach) : 0;
    // down: from where the body was to the seated pose as it is now (its idle, a hand's work); up: from where it was
    // (seated) to standing as it is now. ground: standing where it begins or ends (on a stool: behind it, on the floor);
    // stand: standing where the getting down starts (on the stool's top)
    const ground = tr.up ? { ...steady, hz: st ? -st.behind : tr.reach } : tr.from;
    const stand = st ? { ...ground, hz: tr.reach, hy: ground.hy + rise } : ground;
    const seated = tr.up ? { ...tr.from, hz: tr.from.hz + sh } : steady;
    const { keys, planted, knee } = this.floorKeys(stand, seated, tr.style, tr.reach, rise);
    const end = C + keys[keys.length - 1][0];
    // the time along the sit-down (the stand-up runs it backwards, at 1/0.88 the speed)
    const T = tr.up ? Math.max(0, end - tr.t / 0.88) : tr.t;
    if (st && T < C) {
      const o = this.climbAt(T, ground, stand, st.h);
      o.hz -= sh;
      return o;
    }
    // (the getting down, from standing on the floor or on the stool's top)
    const t = T - C;
    const ts = keys.map((k) => k[0]);
    const vals: number[] = new Array(keys.length);
    let seg = 0;
    while (seg < keys.length - 2 && t > keys[seg + 1][0]) seg++;
    const out = { ...keys[seg][1] };
    for (const key of KEYS) {
      for (let i = 0; i < keys.length; i++) vals[i] = keys[i][1][key];
      out[key] = pchip(ts, vals, t);
    }
    const landAt = keys.findIndex((k) => k[0] === planted[1]);
    const cross = PersonModel.CROSS_KEYS;
    if (tr.style === "sukha" && landAt > 0 && cross.L.length && cross.R.length) {
      // the legs cross one after the other, each on its own keys from the landing (in mirror image both feet slid into
      // the middle and met there, then the shins went through each other). Each thigh's keys are its angle against the
      // floor: the pelvis rolls back up under it meanwhile.
      const pre = keys.slice(0, landAt + 1);
      for (const [names, rows] of [[LEG_L, cross.L], [LEG_R, cross.R]] as const) {
        const tt = [...pre.map((k) => k[0]), ...rows.map((r) => r[0]), PersonModel.CROSS_END, ts[ts.length - 1]];
        for (let c = 0; c < names.length; c++) {
          const nm = names[c];
          const v = (j: J) => j[nm] + (c === 0 ? j.hx : 0);
          const vv = [...pre.map((k) => v(k[1])), ...rows.map((r) => r[c + 1]), v(seated), v(seated)];
          out[nm] = pchip(tt, vv, t) - (c === 0 ? out.hx : 0);
        }
      }
    }
    const ramp = (x: number, w: number) => Math.min(1, Math.max(0, x / w));
    // cross-legged, while the feet stand on their spot each shin keeps to its own curve between the keys and the foot
    // lies flat under it: the thigh and the knee each on its own curve bent the knee ahead of the thigh between the
    // squat and the deep squat (both made with the shin as far forward as an ankle bends, 0.75 rad), the ankle stopped
    // at its limit and the foot tipped onto its toes, 2.5 cm into the floor
    const wf = tr.style === "sukha" && landAt > 0 ? Math.min(ramp(t - planted[0] + 0.15, 0.15), ramp(planted[1] - t, 0.15), ramp(t, 0.15)) : 0;
    if (wf > 0) {
      const pre = keys.slice(0, landAt + 1);
      const pt = pre.map((k) => k[0]);
      for (const [th, kn, an] of [["tLx", "kL", "aL"], ["tRx", "kR", "aR"]] as const) {
        const shin = pchip(pt, pre.map((k) => -k[1][th] - k[1].hx - k[1][kn]), t);
        out[kn] += (-out[th] - out.hx - shin - out[kn]) * wf;
        out[an] += (shin - out[an]) * wf;
      }
    }
    // between the keys the hips go where the legs put them, so the feet (or the knees) stay on their spot: a straight
    // blend of the hips' height dropped them 7 cm under the legs' arc and the feet went into the floor. Eased in from
    // the pose it started from and out into the crossing (or the steady seat).
    const w = Math.min(ramp(t - planted[0] + 0.15, 0.15), ramp(planted[1] + 0.2 - t, 0.2), tr.style === "sukha" ? ramp(t, 0.15) : 1);
    if (w > 0) {
      // (the thigh's angle in the world: the pelvis's own roll back adds to it.) Landed cross-legged, the hips ease out
      // of the landing's fit: the legs going on to cross don't move them. (Over the first 0.1 s after it the left leg
      // still stands on its foot as the knee closes, and the hips keep to it: held at the landing's fit at once, the
      // foot sank 1.7 cm in two frames.)
      const fit = (lj: J) => {
        const th = -(lj.tLx + lj.hx), splay = Math.abs(lj.tLy);
        if (tr.style === "vajra") {
          const c = this.kneelChain(th, splay);
          return { hy: c.hy, hz: knee - c.back };
        }
        const c = this.legChain(th, lj.kL, splay);
        return { hy: c.hy + rise, hz: tr.reach - c.fwd };
      };
      let f = fit(out);
      if (tr.style === "sukha" && landAt > 0 && t > planted[1]) {
        const g = fit(keys[landAt][1]);
        const k = Math.min(1, (t - planted[1]) / 0.12);
        const e = k * k * (3 - 2 * k);
        f = { hy: f.hy + (g.hy - f.hy) * e, hz: f.hz + (g.hz - f.hz) * e };
      }
      out.hy += (f.hy - out.hy) * w;
      out.hz += (f.hz - out.hz) * w;
    }
    out.hz -= sh;
    return out;
  }

  /**
   * Stepping up onto a stool from behind it, `t` s along (a stand-up plays it backwards: stepping back down off it):
   * the right foot up onto it just past its back edge, the left past that to where the sit-down starts, the right in
   * beside it, the hips going forward and up over the foot that takes the weight (the one behind pushing off from its
   * toes, its heel up). `low`: standing behind it on the floor; `high`: standing on its top, `h` m up. Each foot goes
   * where it is put (the leg found from the hips to it, added to the standing leg), so it rises clear of the edge
   * before it goes over it and comes down flat on the top; the rest of the body is the standing pose, leaning into the
   * climb a little with the arms swinging against the steps.
   */
  private climbAt(t: number, low: J, high: J, h: number): J {
    const s = this.s, T = 0.42 * s, S = 0.42 * s;
    const u = (t / PersonModel.CLIMB) * 1.75;
    const z0 = low.hz, z2 = high.hz, zR = z0 + 0.35 * s;
    const ss = (x: number) => {
      const c = Math.min(1, Math.max(0, x));
      return c * c * (3 - 2 * c);
    };
    const prog = (a: number, b: number) => Math.min(1, Math.max(0, (u - a) / (b - a)));
    // a foot's swing from (za, ya) to (zb, yb) between u0 and u1: up first (the toes are at the stool's edge as it
    // leaves the floor behind it), over, then down flat; before it, the heel coming up as the weight goes forward
    // (heel: how high, by u0); pitch: the toes up (+) or down (-)
    const swing = (u0: number, u1: number, za: number, ya: number, zb: number, yb: number, lift: number, lead: number, heel = 0) => {
      const q = prog(u0, u1);
      // (the foot rolls up onto its ball: the toes down by as much as the heel is up, over the ball's 15 cm)
      const roll = (e: number) => -Math.asin(Math.min(0.9, e / (0.15 * s)));
      if (q <= 0) {
        const hk = heel > 0 ? ss((u - (u0 - 0.25)) / 0.25) : 0;
        return { z: za, y: ya + heel * hk, pitch: roll(heel * hk) };
      }
      const top = Math.max(ya, yb) + lift;
      const up = ss(q / 0.42);
      const down = ss((q - 0.62) / 0.38);
      const y0 = ya + heel;
      const y = q < 0.62 ? y0 + (top - y0) * up : top + (yb - top) * down;
      const z = za + (zb - za) * ss((q - lead) / (0.92 - lead));
      // (the toes come up off their push as the foot leaves, then level as it lands)
      const pitch = roll(heel) * (1 - ss(q / 0.3)) + 0.18 * Math.sin(Math.PI * q);
      return { z, y, pitch };
    };
    const R1 = swing(0.12, 0.58, z0, 0, zR, h, 0.07 * s, 0.3);
    const L = swing(0.82, 1.3, z0, 0, z2, h, 0.08 * s, 0.25, 0.07 * s);
    const R2 = swing(1.24, 1.6, zR, h, z2, h, 0.045 * s, 0.1, 0.04 * s);
    const R = u < 1.0 ? R1 : R2;
    // the hips: forward over the right foot as it takes the weight, up as the left leaves the floor, on to the spot
    const ts = [0, 0.15, 0.58, 0.82, 1.05, 1.3, 1.6, 1.75];
    const hz = pchip(ts, [z0, z0 + 0.02 * s, z0 + 0.14 * s, z0 + 0.26 * s, zR + 0.03 * s, (zR + z2) / 2 + 0.03 * s, z2 - 0.01 * s, z2], u);
    const y0 = low.hy;
    const hy = pchip(ts, [y0, y0 - 0.012, y0 - 0.03, y0 + 0.008, y0 + h - 0.03, y0 + h - 0.02, y0 + h - 0.008, y0 + h], u);
    const o = { ...low, hz, hy };
    // each leg: from the hips to its foot. The standing leg's own reach to its foot (its joints as they stand), moved
    // by how far the foot has gone from where it stood and the hips from where they stood, solved again (so it starts
    // and ends exactly as it stands, on the floor and on the stool's top)
    const put = (th: "tLx" | "tRx", kn: "kL" | "kR", an: "aL" | "aR", f: { z: number; y: number; pitch: number }) => {
      const a0 = -low[th], k0 = low[kn];
      const dz = T * Math.sin(a0) + S * Math.sin(a0 - k0) + (f.z - z0) - (hz - z0);
      const dy = T * Math.cos(a0) + S * Math.cos(a0 - k0) - f.y + (hy - y0);
      const D = Math.max(0.3 * s, Math.min((T + S) * 0.9995, Math.hypot(dz, dy)));
      const knee = Math.PI - Math.acos(Math.max(-1, Math.min(1, (T * T + S * S - D * D) / (2 * T * S))));
      const a1 = Math.atan2(dz, Math.max(0.05, dy)) + Math.acos(Math.max(-1, Math.min(1, (T * T + D * D - S * S) / (2 * T * D))));
      o[th] = -a1;
      o[kn] = knee;
      // (the foot as it stood, turned with the shin, and rolled or tipped as the step does)
      o[an] = low[an] + (a1 - knee) - (a0 - k0) - f.pitch;
    };
    put("tLx", "kL", "aL", L);
    put("tRx", "kR", "aR", R);
    // leaning into it, the arms swinging against the legs (the left forward with the right foot's step, and so on)
    const lean = Math.sin(Math.PI * prog(0.1, 1.65));
    o.sp = low.sp + 0.1 * lean;
    o.hd = low.hd - 0.06 * lean;
    const armL = 0.22 * Math.sin(Math.PI * prog(0.1, 0.7)) - 0.2 * Math.sin(Math.PI * prog(0.8, 1.35)) + 0.12 * Math.sin(Math.PI * prog(1.2, 1.62));
    o.sLx = low.sLx - armL;
    o.sRx = low.sRx + armL;
    return o;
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

  /** The dandavat's key poses. Mutable so the model studio can tune them live (studio.model.constructor.DV). */
  static DV = {
    /** kneeling upright in namaste, the tops of the feet flat on the ground behind (they pointed down into it) */
    kneel: { hy: 0.478, sp: 0.22, hd: 0.25, tLx: 0, tRx: 0, kL: 1.57, kR: 1.57, aL: 1.05, aR: 1.05 } as Partial<J>,
    /** kneeling on all fours: the hands flat on the floor in front, palms down, fingers forward, shoulder-width
     *  apart (the old wrist values turned the palms up: the wrist bends back with + wf here, measured on Arjun) */
    down: {
      hy: 0.48, hx: 1.042, tLx: -1.06, tRx: -1.06, kL: 1.57, kR: 1.57, sp: 0.65, hd: -0.25, aL: 1.11, aR: 1.11,
      sLx: -2.239, sRx: -2.239, sLy: -0.15, sRy: 0.15, sLz: 0.04, sRz: -0.04, eL: -0.1, eR: -0.1, eLz: 0.195, eRz: -0.195,
      wtL: -0.087, wtR: -0.087, wfL: 1.3, wfR: 1.3, wdL: -0.076, wdR: -0.076, cL: 0.05, cR: 0.05, tL: 0.2, tR: 0.2, fsL: -0.3, fsR: -0.3,
    } as Partial<J>,
    /** lowered onto the chest, the arms straight out ahead with the palms still flat on the floor (the hands slide
     *  forward ~18 cm from where they were planted while the knees slide back; the shoulders stay over one spot) */
    lowered: {
      sLx: -2.9, sRx: -2.9, sLy: -0.708, sRy: 0.708, sLz: 0.272, sRz: -0.272, eL: -0.072, eR: -0.072, eLz: 0, eRz: 0,
      wtL: -1, wtR: -1, wfL: 1.253, wfR: 1.253, wdL: 0.185, wdR: 0.185, cL: 0.05, cR: 0.05, tL: 0.2, tR: 0.2, fsL: -0.3, fsR: -0.3,
    } as Partial<J>,
    /** lying flat: forehead, chest, knees and the tops of the feet on the ground (hz: the shoulders end over the
     *  spot they were at on all fours: the body went 30 cm backwards past its own hands before) */
    flat: { hy: 0.152, hz: -0.05, hx: 1.483, sp: 0.03, hd: 0.4, tLx: 0.014, tRx: 0.014, kL: -0.09, kR: -0.09, tLy: 0.05, tRy: -0.05, aL: 1.3, aR: 1.3 } as Partial<J>,
    /** midway from standing to kneeling, and from the hands down to lying: what changes from the plain blend of the
     *  two (a straight blend dropped the hips through the knees' arc and the shins went through the floor). The
     *  slide keys were solved on Arjun so the chest and hips go steadily down, the palms stay flat on the floor
     *  and the shins and toes stay on it (they kicked up 47 cm before) */
    half: { hy: 0.9, tLx: -0.577, tRx: -0.577, kL: 1.127, kR: 1.127, aL: 0.161, aR: 0.161 } as Partial<J>,
    touch: { hy: 0.809, tLx: -0.288, tRx: -0.288, kL: 1.349, kR: 1.349, aL: 0.595, aR: 0.595 } as Partial<J>,
    slideA: {
      hy: 0.427, hx: 0.999, tLx: -0.559, tRx: -0.559, kL: 1.155, kR: 1.155, aL: 1.029, aR: 1.029, sp: 0.693,
      sLx: -2.394, sRx: -2.394, sLy: -0.267, sRy: 0.267, sLz: 0.141, sRz: -0.141, eL: -0.143, eR: -0.143,
      wtL: 0.005, wtR: 0.005, wfL: 1.245, wfR: 1.245, wdL: 0.1, wdR: 0.1,
    } as Partial<J>,
    slide: {
      hy: 0.41, hx: 1.324, tLx: -0.603, tRx: -0.603, kL: 0.723, kR: 0.723, aL: 1.596, aR: 1.596, sp: 0.378,
      sLx: -2.544, sRx: -2.544, sLy: -0.427, sRy: 0.427, sLz: 0.22, sRz: -0.22, eL: -0.157, eR: -0.157,
      wtL: -0.213, wtR: -0.213, wfL: 1.252, wfR: 1.252, wdL: 0.24, wdR: 0.24,
    } as Partial<J>,
    slideB: {
      hy: 0.253, hx: 1.252, tLx: -0.122, tRx: -0.122, kL: 0.405, kR: 0.405, aL: 1.101, aR: 1.101, sp: 0.313,
      sLx: -2.646, sRx: -2.646, sLy: -0.353, sRy: 0.353, sLz: 0.179, sRz: -0.179, eL: -0.116, eR: -0.116,
      wtL: -0.099, wtR: -0.099, wfL: 1.035, wfR: 1.035, wdL: 0.328, wdR: 0.328,
    } as Partial<J>,
    /** leaning forward from the kneel, the hands come out of namaste apart and reach down, palms down, to just above
     *  the floor ahead of the knees (the user's frame t165: they went down still pressed together, palms facing);
     *  solved on Arjun: hands ~5 cm above the floor */
    toward: {
      hy: 0.48, hx: 0.75, tLx: -0.75, tRx: -0.75, kL: 1.57, kR: 1.57, sp: 0.55, hd: 0.1, aL: 1.08, aR: 1.08,
      sLx: -1.65, sRx: -1.65, sLy: -0.15, sRy: 0.15, sLz: 0.04, sRz: -0.04, eL: -0.25, eR: -0.25, eLz: 0.1, eRz: -0.1,
      wtL: -0.087, wtR: -0.087, wfL: 0.9, wfR: 0.9, wdL: -0.076, wdR: -0.076, cL: 0.05, cR: 0.05, tL: 0.2, tR: 0.2, fsL: -0.3, fsR: -0.3,
    } as Partial<J>,
    /** lying flat with the arms stretched straight out ahead, shoulder-width apart, palms flat on the floor, for the
     *  whole time lying (the user's frame t330; "keep palms flat": they used to join); solved on Arjun: palms and
     *  fingers 0-1 cm above the floor */
    stretch: {
      sLx: -2.85, sRx: -2.85, sLy: -0.4, sRy: 0.4, sLz: 0.1, sRz: -0.1, eL: -0.05, eR: -0.05, eLz: 0, eRz: 0,
      wtL: -0.1, wtR: -0.1, wfL: 0.3, wfR: 0.3, wdL: 0, wdR: 0, cL: 0.05, cR: 0.05, tL: 0.2, tR: 0.2, fsL: -0.3, fsR: -0.3,
    } as Partial<J>,
  };

  /** Sashtang dandavat, as it is done: namaste standing, kneel in namaste, the hands part and go down flat on the
   *  floor ahead, the knees slide back and the chest lowers while the hands slide a little further out, and he lies
   *  with the arms stretched out and the palms flat on the floor; and back up the same way. */
  private dandavatAt(t: number): J {
    const D = PersonModel.DV;
    const stand = this.namasteFor(this.standing());
    stand.sp = 0.15;
    stand.hd = 0.25;
    const kneel = Object.assign(this.namasteFor(this.standing()), D.kneel);
    kneel.hy = (D.kneel.hy ?? 0.49) * this.s;
    const down = Object.assign(this.standing(), D.down);
    down.hy = (D.down.hy ?? 0.4) * this.s;
    const lowered = Object.assign(this.standing(), D.flat, D.lowered);
    const mid = (a: J, b: J, over: Partial<J>) => {
      const o = { ...a };
      for (const key of KEYS) o[key] = (a[key] + b[key]) / 2;
      Object.assign(o, over);
      if (over.hy !== undefined) o.hy = over.hy * this.s; // hip heights were found on Arjun (s = 1)
      return o;
    };
    const half = mid(stand, kneel, D.half);
    const touch = mid(half, kneel, D.touch);
    const slide = mid(down, lowered, D.slide);
    const slideA = mid(down, slide, D.slideA);
    const slideB = mid(slide, lowered, D.slideB);
    const toward = Object.assign(this.standing(), D.toward);
    toward.hy = (D.toward.hy ?? 0.48) * this.s;
    const stretch = Object.assign(this.standing(), D.flat, D.stretch);
    // from the user's frames (t130 kneeling in namaste, t165 the hands apart reaching down, t200 planted well ahead
    // with the head low, t330 lying with the arms stretched out and the palms flat): the hands leave the namaste
    // before they go down, are on the floor by 1.85 s, and stay flat and apart while he lies
    const keys: [number, J][] = [
      [0, stand],
      [0.6, stand],
      [0.95, half],
      [1.13, touch],
      [1.3, kneel],
      [1.65, toward],
      [1.85, down],
      [2.0, slideA],
      [2.17, slide],
      [2.35, slideB],
      [2.55, lowered],
      [2.95, stretch],
      [5.65, stretch],
      [6.0, lowered],
      [6.17, slideB],
      [6.35, slide],
      [6.52, slideA],
      [6.7, down],
      [6.95, toward],
      [7.35, kneel],
      [7.52, touch],
      [7.7, half],
      [8.05, stand],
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
    if (t > 3.0 && t < 5.6) {
      // breathing while prostrate; the shoulders take the breath back so the palms stay still on the floor
      const br = Math.sin((t - 3.0) * 3) * 0.01;
      out.sp += br;
      out.sLx += BREATH_ARM * br;
      out.sRx += BREATH_ARM * br;
    }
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
    this.dtNow = dt;
    this.easeSole(dt);
    // the parts' sizes from the worn body, once it has been drawn (its skeleton then matches the joints as they are
    // now, before this frame moves them)
    if (this.skin && this.measureIn > 0 && --this.measureIn === 0) {
      for (const m of this.skin.meshes) m.skeleton?.prepare(true);
      this.contact.measure(this.skin.meshes, this.contact.sizes);
    }
    this.t += dt;
    this.faceStep(dt);
    if (this.rag) {
      this.ragStep(dt);
      return;
    }
    // lying as the fall left them (the joints hold more than the pose's angles can: a thigh swung out): still,
    // face and breath only, until they get up
    if (this.pose === "fallen" && this.fallJ) {
      this.skin?.update(this.shoesOn, this.j, this.face, Wind.gust, dt);
      this.clothOnFloor();
      return;
    }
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

    if (this.pose === "leap") {
      if (t >= LEAP_LEN) this.setPose("none");
      else {
        this.apply(this.leapAt(t), Math.min(1, dt * 20));
        this.animateMouth(dt);
        return;
      }
    }

    const j = this.standing();
    const moving = speed > 0.15 && this.pose !== "fallen" && this.pose !== "sit" && this.pose !== "bench" && this.pose !== "squat";
    this.moving = moving;
    // r: 0 = walking, 1 = running. Between 2.2 and 3.8 m/s the walk turns into a run.
    const r = moving ? Math.max(0, Math.min(1, (speed - 2.2) / 1.6)) : 0;
    // near a flight of steps the stride is set by the treads: one tread a step, each foot planted on a tread's
    // middle (the phase follows the body's place along the flight instead of the clock), with a short swing
    const flight = moving && r < 0.5 && (this.pose === "none" || this.pose === "talk" || this.pose === "call") ? Stairs.step(this.root.position.x, this.root.position.z) : null;
    let stairSwing = 0;
    if (flight) {
      const yaw = this.root.rotation.y;
      const dir = Math.sign(Math.sin(yaw) * flight.ux + Math.cos(yaw) * flight.uz) || 1;
      const f0 = flight.tread * 0.5;
      // which tread the leading foot lands on: an integer at each heel strike (left at -pi/2, right at +pi/2); the
      // ankle lands 6 cm behind the tread's middle, so the whole foot (heel to toes) is on the tread
      const n = flight.u + (dir * (f0 + 0.06)) / flight.tread - 0.5;
      const want = -Math.PI / 2 + Math.PI * n * dir;
      // locking on, the stride keeps where it is and drifts to the nearest foot within a few steps (no jump)
      if (!this.stairPhase) {
        this.stairPhase = true;
        this.stairOff = this.phase - want;
      }
      const near = Math.round(this.stairOff / Math.PI) * Math.PI;
      this.stairOff += (near - this.stairOff) * Math.min(1, dt * 3);
      this.phase = Math.max(this.phase, want + this.stairOff);
      stairSwing = Math.asin(Math.min(0.6, f0 / (0.84 * this.s)));
    } else {
      this.stairPhase = false;
      if (moving) this.phase += dt * this.cadence(speed, r);
    }
    const swing = flight ? stairSwing : moving ? Math.min(0.75, 0.32 + speed * 0.1) * (1 - r) + 0.8 * r : 0;
    const ph = this.phase;
    const sw = Math.sin(ph) * swing;
    if (moving) {
      // thighs (+x = back). Run: more reach in front than behind (hip extension stays small).
      // the sweep is what carries the body at this speed over the planted foot (leg ~0.91 s long, at this cadence),
      // so the foot stays put from 3 m/s to the prana sprint (a fixed 0.55 rad skidded it 10 m/s at 7 m/s)
      const runA = Math.max(0.42, Math.min(0.75, speed / (0.91 * this.s * this.cadence(speed, 1))));
      const runTh = (p: number) => -0.2 + runA * Math.sin(p);
      // walk: the thigh sweeps back at an even pace while its foot is down (a sine swing sped up in mid-stance past the
      // body's own speed and the planted foot slid back ~0.6 m/s): the first two terms of a triangle wave
      const even = (Math.sin(ph) - Math.sin(3 * ph) / 9) / (1 + 1 / 9);
      j.tLx = swing * even * (1 - r) + r * runTh(ph);
      j.tRx = -swing * even * (1 - r) + r * runTh(ph + Math.PI);
      // walk: the knee bends as the leg swings through (from toe-off, most as it passes the standing leg),
      // straightening for the heel strike; the stance leg stays nearly straight. (The bend used to peak in mid-stance,
      // ph + 1.4: the straight swinging leg then hung lower than the bent stance leg, so the walk floated and the
      // foot on the ground was the one swinging forward.)
      const kickL = Math.max(0, Math.cos(ph - 3.1));
      const kickR = Math.max(0, Math.cos(ph - 3.1 + Math.PI));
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
      // the swinging hand passes the thigh just clear of it (the standing arm's angle let the thumb and fingertips
      // brush 2.5-3 cm into the thigh and dhoti as they went by, measured on the worn bodies' skin)
      const out = (0.06 + 0.07 * Math.sin(Math.PI * r) + 0.12 * r) * Math.min(1, speed / 1.2); // (+ running: the knee now drives up through the hand's path) // (most mid walk-to-run: the hand is half closed)
      j.sLz -= out; j.sRz += out;
      // (the elbows bend into the run ahead of the legs: half way to a run the knee already drives up past a hand
      // still hanging half straight, and the fingertips went 2 cm into the thigh)
      const rE = Math.min(1, r * 1.6);
      j.eL = (-0.2 - swing * 0.35 - Math.max(0, -sw) * 0.4) * (1 - rE) + rE * (-1.4 - Math.max(0, w) * 0.18);
      j.eR = (-0.2 - swing * 0.35 - Math.max(0, sw) * 0.4) * (1 - rE) + rE * (-1.4 - Math.max(0, -w) * 0.18);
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
        // The palms meet as in this body's pranam (NAMASTE_FIX, measured on its skin), held for a beat, and part by
        // about 20 cm: the old fixed angles left most Blender bodies' palms 3–4 cm short and crossed Arjun's thumbs.
        // (together for the first 30% of each beat: the joints follow their targets smoothly, and a touch of an
        // instant never arrived)
        const ph = (this.t * 2.1 + this.clapPhase) % 1;
        const join = ph < 0.3 ? 1 : 1 - Math.sin((Math.PI * (ph - 0.3)) / 0.7) ** 2;
        // (join is already smooth; a smoothstep on it made the shoulders' target jump > JUMP_ANGLE a frame at the
        // swing's fastest, restarting their ease-in every frame, and the claps fell short)
        const apart = 1 - join;
        // the hands keep their pranam shape and only the shoulders swing them apart and together (when the fingers
        // and wrists opened and closed too, each at its own speed, the heels of the palms met first and sank in)
        this.namasteFor(j, 1);
        j.sLy -= 0.6 * apart; j.sRy += 0.6 * apart;
        j.hd = 0.08;
        j.sp += 0.08; // the chest as in the pranam, where the hands' fit was measured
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
        // right hand holds the thali by its rim: the thumb over the rim, the four fingers curled under the
        // plate (AartiThali seats the plate on the finger joints; tests/aartiGrip.test.ts measures the hold).
        // Left hand a full fist round the ghanti's handle, the thumb's pad closed on it, the wrist ringing.
        j.cR = 0.45; j.tR = 0.15; j.fsR = -0.72; j.wtR = 0.4; j.wfR = -1.2; j.wdR = 0.6;
        j.cL = 1; j.tL = 0.85; j.fsL = -1; j.wfL = Math.sin(t * 11) * 0.25;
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
        // a seat of its own height (a bus seat, an auto's bench, a car's back seat, perched on its edge)
        if (this.seat) this.seatLegs(j, this.seat.h, this.seat.full);
        if (this.stick) {
          // an elder with a stick: it stands between the feet (putStick) and both hands rest on
          // its top, one over the other, knees together (tuned on Dadi in the model studio)
          Object.assign(j, {
            sLx: -0.85, sRx: -0.85, eL: -0.45, eR: -0.45, sLy: 0.38, sRy: -0.38, sLz: 0, sRz: 0,
            cL: 0.55, cR: 0.6, tL: 0.4, tR: 0.4, fsL: -0.8, fsR: -0.8, wtL: 0.3, wtR: 0.3, wfL: 0.35, wfR: 0.35,
            tLy: -0.02, tRy: 0.02,
          });
        }
        // (the knees a little apart, the feet where they were set down: under the hips)
        this.feetUnderKnees(j);
        if (this.seatGest) this.seatedGesture(j, dt);
        break;
      case "sit":
        if (this.floorStyle() === "vajra") {
          Object.assign(j, PersonModel.VAJRASANA);
          j.hy = (PersonModel.VAJRASANA.hy ?? 0.215) * this.s;
        } else Object.assign(j, PersonModel.SUKHASANA);
        // (on a stool, up on its top)
        j.hy += this.seatRise();
        j.sp = (this.floorStyle() === "vajra" ? 0.03 : 0.04) + Math.sin(this.t * 0.9) * 0.01;
        j.hd = 0.08;
        if (this.breath >= 0) {
          // dhyana: tall spine, chest and shoulders rise with each breath in, chin slightly down
          j.sp = 0.01 - this.breath * 0.035;
          j.sLz -= this.breath * 0.05;
          j.sRz += this.breath * 0.05;
          j.hy += this.breath * 0.008;
          j.hd = 0.14 - this.breath * 0.04;
        }
        if (this.sitIdle && this.breath < 0 && !this.seatGest) this.seatedIdle(j, dt);
        if (this.seatGest) this.seatedGesture(j, dt);
        break;
      case "squat":
        // ukdu: on the heels, forearms on the knees (an old villager's rest), with his own habits
        Object.assign(j, this.squatJ());
        j.sp = 0.55 + Math.sin(this.t * 1.3) * 0.012;
        if (this.sitIdle && !this.seatGest) this.seatedIdle(j, dt);
        break;
      case "fallen":
        // as the fall left them (a ragdoll's), or the scripted heap
        if (this.fallJ) Object.assign(j, this.fallJ);
        // (face down, the arms out on the ground: they swung "forward", into the floor, the hands 24 cm under it)
        else Object.assign(j, { hy: 0.13, hz: -0.5, hx: Math.PI / 2, sp: 0, hd: -0.3, sLz: -1.3, sRz: 1.3, sLx: 0.35, sRx: 0.35, eL: -0.15, eR: -0.15, tLy: -0.15, tRy: 0.15, kL: 0.4, kR: 0.1, cL: 0.15, cR: 0.15, wtL: -1.2, wtR: -1.2, wfL: -0.4, wfR: -0.4 });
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
    // laughing: the head goes back and bobs with each "ha", the chest gives a little with each
    if (this.laughK > 0 && this.pose !== "dandavat" && this.pose !== "fallen") {
      j.hd += this.laughK * (-0.14 + 0.07 * this.laughP);
      j.sp += this.laughK * 0.035 * this.laughP;
    }
    this.runK = r;
    this.runSpeed = speed;
    // a steady run's stride joints follow their targets closely (eased in and out over ~1/4 s, so starting, stopping
    // and turning into a pose still blend)
    this.gaitK += ((moving && this.pose === "none" && this.stairK === 0 ? r : 0) - this.gaitK) * Math.min(1, dt * 4);
    // riding in a vehicle: the trunk gives with its braking, pulling away and bends (the hips stay on the seat)
    if (this.lean.fwd !== 0 || this.lean.side !== 0) {
      j.sp += this.lean.fwd;
      j.sz += this.lean.side;
    }
    // down a bus's narrow aisle: arms kept in, elbows a little bent, swinging less (clear of the seat backs)
    if (this.armsIn > 0) {
      const k = this.armsIn;
      if (this.holdHand >= 0) {
        j.sLx *= 1 - 0.6 * k;
        j.sLz += 0.16 * k;
        j.eL -= 0.4 * k;
      }
      if (this.holdHand <= 0) {
        j.sRx *= 1 - 0.6 * k;
        j.sRz -= 0.16 * k;
        j.eR -= 0.4 * k;
      }
    }
    // development: joint values to try live from the console, e.g. game.player.model.tune = { wfR: 0.5 }
    if (this.tune) Object.assign(j, this.tune);
    // sitting down cross-legged: the shins fold across only as the thighs come up, the left a little before the right
    // (folded at once, both shins swung in under the body while it still stood, and passed through each other)
    if (this.j && !this.trans && (j.kLz > 0.3 || j.kRz < -0.3 || j.tLt > 0.3 || j.tRt > 0.3)) {
      const lift = Math.min(1, Math.max(0, -this.j.tLx / 1.3));
      const l = lift * lift * (3 - 2 * lift), r = l * l * l;
      j.kLz *= l; j.aLz *= l; j.tLt *= l; j.kRz *= r; j.aRz *= r; j.tRt *= r;
    }
    this.seatBlend = Math.max(0, this.seatBlend - dt);
    if (this.btrans) {
      // down onto a bench or up off it (benchAt), then the steady pose
      this.btrans.t += dt;
      const done = this.btrans.t >= this.btrans.len;
      const bj = done ? j : this.benchAt(j);
      if (done) this.btrans = null;
      this.seatBlend = 0;
      this.apply(bj, done ? Math.min(1, dt * 11) : 1);
      this.animateCloth(0, swing, sw);
      this.animateMouth(dt);
      return;
    }
    if (this.trans) {
      // getting down onto the floor or up off it: the keys, exactly (the steady pose's own arms come in at the end)
      this.trans.t += dt;
      const done = this.trans.t >= this.trans.len;
      const tj = done ? j : this.transAt(j);
      if (done) {
        // (up off a stool: it was for that sitting only)
        if (this.trans.up) this.stool = null;
        this.trans = null;
      }
      this.seatBlend = 0;
      this.apply(tj, done ? Math.min(1, dt * 11) : 1);
      this.animateCloth(0, swing, sw);
      this.animateMouth(dt);
      return;
    }
    // (a clap is quick: at the usual blend the palms, chasing a beat that turns every half second, stopped 3 cm short)
    const quick = this.pose === "clap" && this.poseT > 0.6;
    const snap = this.snap;
    this.snap = false;
    this.apply(j, snap ? 1 : Math.min(1, dt * (this.pose === "fallen" ? 6 : this.seatBlend > 0 ? 4 : quick ? 24 : 11)));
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
    const f: Face = { ...FACE_REST, ...this.mood };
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
    else if (this.pose === "leap") set({ lidL: -0.4, lidR: -0.4, brow: 0.8, jaw: 0.35, oh: 0.5 });
    else if (this.pose === "sit" && this.breath >= 0) set({ lidL: 0.92, lidR: 0.92, smile: 0.15, browIn: -0.1 });
    if (sit === "jap" || sit === "dhyana") set({ lidL: 0.85, lidR: 0.85, smile: 0.2 });
    else if (sit === "bless") set({ smile: 0.5 });
    else if (sit === "beg") set({ browIn: -0.8, brow: 0.35, smile: -0.2 });
    else if (sit === "namaste") set({ smile: 0.35, lidL: 0.4, lidR: 0.4 });
    else if (sit === "cough") set({ lidL: 0.7, lidR: 0.7, browIn: 0.5, jaw: 0.3 });
    else if (sit === "scratch" || sit === "rubKnee") set({ browIn: 0.35, lidL: 0.25, lidR: 0.25 });
    else if (sit === "wipe") set({ lidL: 0.5, lidR: 0.5, browIn: 0.3 });
    else if (sit === "smoke") set({ lidL: 0.45, lidR: 0.5, oh: 0.6, jaw: 0.02, browIn: 0.2 });
    else if (sit === "spit") set({ oh: 0.8, jaw: 0.08, lidL: 0.3, lidR: 0.3 });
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
    // laughing: "ha-ha-ha", about four and a half a second, the jaw dropping and the eyes squeezing on each, trailing off
    this.laughK = 0;
    if (this.expr?.kind === "laugh") {
      const e = this.expr;
      const k = Math.min(1, e.t / 0.3, (e.len - e.t) / 0.5);
      const p = Math.abs(Math.sin(e.t * Math.PI * 4.6)) * (1 - 0.45 * (e.t / e.len));
      f.jaw += 0.6 * p * k;
      f.lidL += 0.15 * p * k;
      f.lidR += 0.15 * p * k;
      f.cheek += 0.2 * p * k;
      this.laughK = k;
      this.laughP = p;
    }
    this.loveK = this.expr?.kind === "love" ? Math.min(1, this.expr.t / 0.25, (this.expr.len - this.expr.t) / 0.4) : 0;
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
      // (and the jaw keeps up with a laugh's "ha"s, which the usual glide would smooth away)
      const quick = fast || (key === "jaw" && this.laughK > 0);
      this.face[key] += (f[key] - this.face[key]) * (quick ? Math.min(1, dt * 40) : k);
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
      // ---- the old smoker (squatting)
      case "smoke": { // the bidi to his lips, a long drag (the chest swells), eyes narrowed; the smoke comes after
        const drag = Math.min(1, t / (len * 0.7));
        return {
          sRx: -1.05, sRy: -0.32, sRz: 0.1, eR: -2.3, wtR: 0.7, wfR: -0.15, wdR: 0.1, cR: 0.4, iR: 0.4, tR: 0.3,
          hd: j.hd + 0.12, hdy: j.hdy * 0.3, sp: j.sp - 0.04 * drag,
        };
      }
      case "flick": // taps the ash off with the thumb, the hand out beside the knee
        return { sRx: -0.95, sRz: 0.35, eR: -0.75, wfR: 0.3, cR: 0.4, iR: 0.4, tR: 0.2 + 0.5 * Math.max(0, S(t * 16)), hd: j.hd + 0.15, hdy: j.hdy + 0.3 };
      case "spit": // turns his head aside and spits into the dust (an old habit)
        return { hdy: j.hdy - 0.75, hd: j.hd + 0.2 + 0.08 * Math.max(0, S(t * 6)), sp: j.sp + 0.05 };
      // ---- both
      case "look": // watches the street: a slow turn one way, then the other
        return { hdy: j.hdy + 0.6 * S(t * 0.7), sp: j.sp - 0.02 };
    }
    return {};
  }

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
    // sits in meditation until he moves (or ~5 minutes)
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
    const ramp = a.kind === "meditate" ? 1.4 : 0.8;
    const k = Math.min(1, t / ramp, (a.len - t) / ramp);
    const e = k * k * (3 - 2 * k);
    const to = this.anticPose(a, t, j);
    for (const key of Object.keys(to) as (keyof J)[]) j[key] = j[key] + ((to[key] as number) - j[key]) * e;
    return true;
  }

  /**
   * The leap out of a car's way, facing where they jump to: a quick crouch with the arms swung back, a push off the
   * back foot with the arms flung up and out (fingers spread: fright), knees tucked in the air, the touchdown taken
   * in the knees with the arms out for balance, then up again. The Npc moves the body along its arc (leapStep).
   */
  private leapAt(t: number): J {
    const S = this.standing();
    const h = this.hipY, s = this.s;
    const key = (o: Partial<J>): J => Object.assign({ ...S }, o);
    const flat = (th: number, kn: number) => -(th + kn); // the ankle that keeps a planted foot flat
    const keys: [number, J][] = [
      [0, S],
      [0.12, key({ hy: h - 0.12 * s, tLx: -0.55, tRx: -0.55, kL: 1.0, kR: 1.0, aL: flat(-0.55, 1.0), aR: flat(-0.55, 1.0), sp: 0.3, hd: -0.15,
        sLx: 0.55, sRx: 0.55, eL: -0.5, eR: -0.5, cL: 0.3, cR: 0.3 })],
      [0.24, key({ hy: h + 0.01 * s, tLx: -0.9, kL: 1.1, aL: 0.2, tRx: 0.35, kR: 0.25, aR: 0.6, toeR: 0.5, sp: 0.35, hd: -0.25,
        sLx: -1.6, sRx: -1.25, sLz: -0.35, sRz: 0.35, eL: -0.35, eR: -0.5, cL: -0.1, cR: -0.1, tL: 0, tR: 0, fsL: 0.7, fsR: 0.7 })],
      [0.44, key({ hy: h - 0.04 * s, tLx: -1.1, kL: 1.5, aL: 0.3, tRx: -0.45, kR: 1.4, aR: 0.4, sp: 0.3, hd: -0.2,
        sLx: -1.9, sRx: -1.7, sLz: -0.6, sRz: 0.6, eL: -0.3, eR: -0.3, cL: -0.1, cR: -0.1, fsL: 0.8, fsR: 0.8 })],
      [0.62, key({ hy: h - 0.03 * s, tLx: -0.5, kL: 0.5, aL: 0, tRx: -0.2, kR: 0.6, aR: 0.2, sp: 0.25, hd: -0.1,
        sLx: -1.2, sRx: -1.0, sLz: -0.7, sRz: 0.7, eL: -0.4, eR: -0.4, fsL: 0.5, fsR: 0.5 })],
      [0.76, key({ hy: h - 0.15 * s, tLx: -0.85, kL: 1.3, aL: flat(-0.85, 1.3), tRx: -0.75, kR: 1.35, aR: flat(-0.75, 1.35), sp: 0.45, hd: -0.2,
        sLx: -0.9, sRx: -0.8, sLz: -0.45, sRz: 0.45, eL: -0.6, eR: -0.6, cL: 0.2, cR: 0.2, fsL: 0.3, fsR: 0.3 })],
      [1.1, S],
      [LEAP_LEN, S],
    ];
    let i = 0;
    while (i < keys.length - 2 && t > keys[i + 1][0]) i++;
    const [ta, a] = keys[i], [tb, b] = keys[i + 1];
    const x = Math.max(0, Math.min(1, (t - ta) / (tb - ta)));
    const k = x * x * (3 - 2 * x);
    const out = { ...a };
    for (const key of KEYS) out[key] = a[key] + (b[key] - a[key]) * k;
    return out;
  }

  /** Ukdu, the desi squat: heels flat, knees wide, forearms resting on the knees, hands hanging loose between
   *  them (once Arjun's idle antic, now an old villager's way of resting). */
  private squatJ(): Partial<J> {
    const S = this.hipY;
    const T = 0.42 * (S / 0.92), th = 1.95, kn = 2.5;
    const drop = T * (Math.cos(th) + Math.cos(th - kn));
    return {
      hy: S - T * 2 + drop, hz: -T * (Math.sin(th) + Math.sin(th - kn)) * 0.9, sp: 0.55, hd: -0.35,
      // heels flat: the foot level again (its pitch undoes the thigh's and the knee's). It was kn - th - 0.1, the sign
      // turned round: the toes pointed down a radian and sank 7.7 cm into the ground (tests/bones.test.ts)
      tLx: -th, tRx: -th, tLy: -0.38, tRy: 0.38, kL: kn, kR: kn, aL: th - kn, aR: th - kn, toeL: 0.1, toeR: 0.1,
      sLx: -0.75, sLz: -0.12, eL: -0.9, cL: 0.45, wfL: 0.4,
      // the right forearm across the right knee, the hand hanging off its outer side with the bidi between the first
      // two fingers (held in the middle it was hidden between the knees), the others loosely curled
      sRx: -0.8, sRz: 0.4, eR: -0.75, cR: 0.4, iR: 0.4, tR: 0.35, wfR: 0.2,
      skirt: 0.5,
    };
  }

  /** Between the lips, in world space (the bidi's smoke comes out here). */
  /** Rest a carried thing on the right palm as it is now (a palm turned up, as in "give"): parented to palmR so it
   *  goes where the hand goes, its origin `lift` above the real palm (the stand-in palm node is a few cm off the
   *  worn body's: the prasad hung 5 cm under Pandit-ji's palm). */
  putOnPalm(prop: TransformNode, lift = 0.02) {
    prop.parent = this.palmR;
    const at = this.skin?.palmCentre(1, new Vector3());
    const B = this.skin?.handBasis(1, new Quaternion());
    if (!at || !B) return void prop.position.set(0, -0.02, 0.05);
    // the palm's normal (the hand's z; of its two sides, the one facing up) and the thing's up along it
    const n = Vector3.Forward().rotateByQuaternionToRef(B, new Vector3());
    if (n.y < 0) n.scaleInPlace(-1);
    at.addInPlace(n.scale(lift));
    this.palmR.computeWorldMatrix(true);
    const W = this.palmR.getWorldMatrix();
    Vector3.TransformCoordinatesToRef(at, W.clone().invert(), prop.position);
    const pq = new Quaternion();
    W.decompose(undefined, pq);
    const wq = new Quaternion();
    Quaternion.FromUnitVectorsToRef(Vector3.Up(), n, wq);
    prop.rotationQuaternion = Quaternion.Inverse(pq).multiply(wq);
  }

  mouthPoint(out: Vector3): Vector3 {
    const h = this.head;
    h.computeWorldMatrix(true);
    return Vector3.TransformCoordinatesFromFloatsToRef(0, 0.075 * this.s, 0.115 * this.s, h.getWorldMatrix(), out);
  }

  /** The seated move playing now (sadhu, poor man, smoker), for props that follow it (the bidi's smoke). */
  get sitMoveNow(): { kind: string; t: number; len: number } | null {
    return this.sitAct;
  }

  /** The target joints of an antic at time t (blended over the standing pose by the caller). */
  private anticPose(a: { kind: Antic; t: number; len: number; cues: number }, t: number, j: J): Partial<J> {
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
      case "meditate": {
        // sits down cross-legged, closes the eyes and breathes slow and deep
        const br = Math.sin(t * 0.9);
        const S = PersonModel.SUKHASANA;
        return { ...S, sLz: S.sLz! - br * 0.04, sRz: S.sRz! + br * 0.04, sp: 0.01 - br * 0.035, hd: 0.14 - br * 0.04 };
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
    const dt = this.dtNow;
    // the blend's own speed changes smoothly too: a pose that blended fast (the leap, k = dt*20) handing over to one
    // that blends slowly would otherwise halve every joint's speed in one frame
    // (after a scripted animation that sets the joints outright, k = 1, the next blend starts at its own speed: its
    // targets jump, so every joint eases in anyway)
    this.kNow = this.kNow < 0 ? k : this.kNow + (k - this.kNow) * Math.min(1, dt * 10);
    const kk = Math.min(1, this.kNow);
    if (j === target || k >= 1 || !(dt > 0)) {
      for (const key of KEYS) {
        j[key] = target[key];
        // (remembered, so a jump to the next pose's targets is seen)
        this.lastTarget.set(key, target[key]);
        this.lastSpeed.delete(key);
      }
      this.kNow = -1;
    } else {
      // (the jump's threshold is a speed, set in a 60 fps frame: at a phone's 20-30 fps a hand that the puja's or the
      // havan's solver carries steadily at 3-6 rad/s moves its target 0.15-0.3 rad a frame, and was taken for a jump
      // every frame, its ease restarting each time: the arm stood still until the motion slowed)
      const jf = Math.max(1, dt * 60);
      for (const key of KEYS) {
        const goal = target[key];
        // a jump in the target: the joint sets off gently instead of at full speed in the first frame (a smoothed
        // blend starts at its fastest, which read as a snap whenever a pose, a habit or a warm-up began or ended)
        // (a target already moving fast, steadily, has not jumped: one carried round by the puja's solver at 8 rad/s
        // was taken for a jump every frame, its ease restarting each time, and the shoulder stood still for four
        // frames, then raced 1.3 rad behind to catch up. A jump leaps well past the speed it had a frame before: a
        // steady motion changes its speed by a few percent a frame, a new pose by far more, even one begun while the
        // hand was already moving, a shopkeeper's arranging into his walk)
        const last = this.lastTarget.get(key);
        const gk = this.gaitK > 0 && GAIT_KEYS.has(key) ? this.gaitK : 0;
        const step = last === undefined ? 0 : Math.abs(goal - last);
        const was = (this.lastSpeed.get(key) ?? 0) * dt;
        if (last !== undefined && step > (key === "hy" || key === "hz" ? JUMP_HIPS : JUMP_ANGLE) * (1 + 5 * gk) * jf && step > 1.6 * was) this.easeT.set(key, 0);
        this.lastTarget.set(key, goal);
        this.lastSpeed.set(key, step / dt);
        if (gk > 0.5) this.easeT.delete(key); // (a steady run's targets move fast; nothing there is a new pose)
        let e = this.easeT.get(key);
        let ke = kk + (Math.min(1, dt * 45) - kk) * gk;
        if (e !== undefined) {
          e += dt / EASE_IN;
          if (e >= 1) this.easeT.delete(key);
          else {
            this.easeT.set(key, e);
            ke *= e * e * (3 - 2 * e);
          }
        }
        const lim = ((RATE[key] ?? RATE_ANGLE) + 30 * gk) * dt;
        const d = (goal - j[key]) * ke;
        j[key] += d > lim ? lim : d < -lim ? -lim : d;
      }
    }
    limitJoints(j);
    this.j = j;
    // on a flight of steps each foot finds its own tread (set on the smoothed joints, so the feet land exactly)
    this.stairGait(j, this.moving, this.runK, dt);
    this.runGait(j);
    this.place(j);
    // while a pose blends in, the feet can pass under the floor on the way (the hips drop faster than the legs fold):
    // the hips are lifted so the soles stay on it. The dandavat is left alone (knees and hands on the floor).
    // (a scripted fall only while it tips over: lying, the toes rest on the ground)
    if (j !== target && k < 1 && this.pose !== "dandavat" && !(this.pose === "fallen" && this.poseT > 1) && this.stairK === 0 && this.runLegK === 0) {
      const low = this.soleLow() - this.hipPin; // (the walk's own sole correction below is not a blend's sinking)
      // (every pose's own soles rest at or above -1.3 cm: measured on the steady poses, the squat the lowest)
      if (low < -0.02) {
        j.hy += -0.02 - low;
        this.place(j);
      }
    }
    // walking, the soles on the ground: the hips ride on the stance leg so its sole is as low as a standing sole (the
    // stride's bob alone floated the walk 3-6 cm, the hips rising as the legs passed higher than a straight leg
    // reaches: neither foot touched the ground). Fades out into the run, whose flight is its own. Measured on the
    // rig's soles, against the same body's standing soles; close to the camera only. The correction is placed, not
    // kept in the joints (kept, the blend toward the stride's own height fought it every frame).
    // (off on a flight of steps: there the stair gait sets each foot on its own tread; on again as soon as the feet
    // are off it, while the stair gait still fades: kept off, the walk's bob floated both feet 4 cm off the ground
    // for the first steps past the foot of a flight)
    if (this.pose === "none" && (this.stairK === 0 || !this.stairOn) && this.nearCamera(196)) {
      // (standing: the hard minimum; walking: a soft one, raised by its own bias for a flat foot's heel and toe, so the
      // hips ease from one foot onto the other; smoothed over ~55 ms)
      const low = (this.moving ? this.soleLow(SOLE_SOFT) + SOLE_SOFT * Math.LN2 : this.soleLow()) - this.hipPin;
      if (!this.moving && !this.trans) this.standSole += (low - this.standSole) * Math.min(1, dt * 4);
      const want = this.moving ? (this.standSole - low) * (1 - this.runK) : 0;
      this.hipPin += (want - this.hipPin) * Math.min(1, dt * 18);
      this.place(j);
    } else if (this.hipPin !== 0) {
      this.hipPin = Math.abs(this.hipPin) < 0.001 ? 0 : this.hipPin * (1 - Math.min(1, dt * 8));
      this.place(j);
    }
    this.afterPlace(j);
  }

  /** Each joint node set from the joint angles. */
  private place(j: J) {
    this.hips.position.set(0, j.hy + this.footLift + this.stairLift + this.hipPin + this.runLift + this.soleLift(), j.hz);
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
    const L = this.stairK > 0 ? this.stairLegs : this.runLegK > 0 ? this.runLegs : null;
    // the hip's turn shared between the thigh and the knee (the shin and foot end up the same either way): all at the
    // hip stretched a dhoti's front between the thighs past tearing as they came down; all at the knee would twist the
    // knee's skin
    const kt = PersonModel.KNEE_TWIST, tl = L ? 0 : j.tLt, tr = L ? 0 : j.tRt;
    this.thigh(this.thL, L ? L.tLx : j.tLx, j.tLy, tl * (1 - kt), 1);
    this.thigh(this.thR, L ? L.tRx : j.tRx, j.tRy, tr * (1 - kt), -1);
    this.knL.rotation.set(L ? L.kL : j.kL, -tl * kt, j.kLz);
    this.knR.rotation.set(L ? L.kR : j.kR, tr * kt, j.kRz);
    this.anL.rotation.set(L ? L.aL : j.aL, 0, j.aLz);
    this.anR.rotation.set(L ? L.aR : j.aR, 0, j.aRz);
  }

  private static twistQ = new Quaternion();
  /** How much of the hip's turn (tLt, tRt) the knee takes: half (tests/dhoti.test.ts: all at the hip a dhoti's front
   *  stretched 3.8-4.1x sitting down, a tear; three quarters showed its inside on the phone bodies). */
  static KNEE_TWIST = 0.5;
  /** A thigh: its pitch and yaw, and first its turn `tw` about its own line (the hip rotating; `side` 1 left, -1
   *  right, so + turns either knee out). A quaternion: the turn can't be one more Euler angle on the thigh. */
  private thigh(n: TransformNode, x: number, y: number, tw: number, side: number) {
    const q = n.rotationQuaternion ?? (n.rotationQuaternion = new Quaternion());
    Quaternion.RotationYawPitchRollToRef(y, x, 0, q);
    if (tw) {
      Quaternion.RotationAxisToRef(Vector3.UpReadOnly, -side * tw, PersonModel.twistQ);
      q.multiplyInPlace(PersonModel.twistQ);
    }
  }

  private soleTmp = new Vector3();
  private rootInvTmp = new Matrix();
  /** The lowest point of either sole (heel or toe) above the ground, as the joint nodes are now. */
  /** The rig's lowest sole point (heels and toes, root frame). `soft` > 0: a soft minimum over them (m), which
   *  changes smoothly as the weight goes from heel to toe to the other foot. */
  private soleLow(soft = 0): number {
    this.root.computeWorldMatrix(true).invertToRef(this.rootInvTmp);
    const s = this.s;
    let low = Infinity;
    const ys: number[] = [];
    for (const [th, kn, an] of [[this.thL, this.knL, this.anL], [this.thR, this.knR, this.anR]]) {
      this.hips.computeWorldMatrix(true);
      th.computeWorldMatrix(true);
      kn.computeWorldMatrix(true);
      const w = an.computeWorldMatrix(true).multiply(this.rootInvTmp);
      for (const z of [-0.05, 0.17]) {
        const y = Vector3.TransformCoordinatesFromFloatsToRef(0, -0.07 * s, z * s, w, this.soleTmp).y;
        ys.push(y);
        low = Math.min(low, y);
      }
    }
    if (!(soft > 0)) return low;
    let sum = 0;
    for (const y of ys) sum += Math.exp(-(y - low) / soft);
    return low - soft * Math.log(sum);
  }

  /** The rest of a frame once the joints are placed: cloth, the arms against the body, the worn skin. */
  private afterPlace(j: J) {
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
    // the arms rest against the body instead of passing into it (close by only: beyond ~14 m, 9 m on phones,
    // nobody sees an elbow in a kurta)
    if (BodyContact.enabled && this.nearCamera(isLowTextures() ? 81 : 196)) {
      this.contact.legs = this.pose !== "sit" && this.pose !== "dandavat";
      this.contact.hold =
        this.pose === "pranam" || this.pose === "dandavat" || this.pose === "clap" ||
        this.seatGest === "pranam" || this.sitAct?.kind === "namaste" || this.joinHold;
      this.contact.world = this.nearCamera(36);
      this.contact.solve(this.dtNow);
    }
    this.skin?.update(this.shoesOn, this.j, this.face, Wind.gust, this.dtNow);
    this.keepFeetUp();
    this.clothOnFloor();
    this.heartEyes();
    // where the hands really are, wrists bent, for next frame's contacts
    if (this.skin) {
      for (let i = 0; i < 2; i++) {
        const el = i ? this.elR : this.elL;
        const c = this.skin.palmCentre(i, this.palmTmp);
        if (!c) continue;
        el.computeWorldMatrix(true).invertToRef(this.invTmp);
        Vector3.TransformCoordinatesToRef(c, this.invTmp, (this.contact.hand[i] ??= new Vector3()));
      }
    }
  }
  private palmTmp = new Vector3();
  private invTmp = new Matrix();
  /** Metres the hips are raised (or lowered) on a flight of steps so the foot carrying the weight stands on its
   *  tread, and how far the stair gait has taken over (0..1, easing in and out near a flight). */
  private stairLift = 0;
  private stairK = 0;
  /** on a flight of steps now (the stair gait fades in and out over its own time) */
  private stairOn = false;
  /** The legs as the stair gait sets them (used by place instead of the smoothed walk's, while it is on). */
  private stairLegs = { tLx: 0, kL: 0, aL: 0, tRx: 0, kR: 0, aR: 0 };
  /** 0 walking .. 1 running, this frame */
  private runK = 0;
  /** the stride is locked to a flight's treads (and the phase offset that keeps it from jumping when it locks) */
  private stairPhase = false;
  private stairOff = 0;
  /**
   * Climbing and coming down steps. The body is carried along the flight's even slope (the physics ramp, or Npc's
   * glide); here each leg is bent by two-bone IK (thigh and shin, in the leg's own forward plane) so its foot lands
   * flat on the tread under it, the swinging foot lifts over the nosing of the next one, and the hips ride on the
   * foot that carries the weight (blended through the double support, so the body rises a step at a time).
   * Standing on two treads, the hips sit on the lower foot and the upper knee bends. The stride is the walk's own.
   */
  /** the run's legs and hips as runGait sets them (place uses them while runLegK > 0) */
  private runLegs = { tLx: 0, kL: 0, aL: 0, tRx: 0, kR: 0, aR: 0 };
  private runLegK = 0;
  private runLift = 0;
  private runSpeed = 0;
  /**
   * The run, leg by leg (two-bone IK in each leg's forward plane, on the smoothed joints, as on the stairs). A fixed
   * sine for thigh and knee could not run: the hips were highest just as the front leg reached out, so it touched
   * down ~3 frames close under the body, the planted foot was dragged along, and the swinging foot scraped the ground
   * mid-swing. Here, from each leg's place in the stride (mid-stance at phase 0, the left; the right half a cycle on):
   *  - stance: the ball of the foot stays where it landed (it moves back under the hips at the running speed); the
   *    foot is flat, then rolls onto the ball and the toes push off (heel up to 0.8 rad);
   *  - swing: the heel kicks up behind, the knee drives through high in front, the shin swings out and draws back a
   *    little onto the next landing, ~20 cm in front of the hip;
   *  - the hips: highest at touchdown and toe-off with the leg nearly straight, giving 2 cm through the stance, and
   *    on a short arc through the flight (both feet off the ground, gravity's height for its time).
   * The stance takes as long as the leg's reach allows at this speed and cadence (~22% of the stride at 4.5 m/s,
   * ~16% sprinting), so the planted foot never slides.
   */
  private runGait(j: J) {
    const K = this.gaitK;
    if (K < 0.01 || this.stairK > 0) {
      this.runLegK = 0;
      this.runLift = 0;
      return;
    }
    this.runLegK = K;
    const s = this.s;
    const T = 0.42 * s, S = 0.42 * s, A = 0.07 * s, FB = 0.13 * s;
    const v = Math.max(2.4, this.runSpeed);
    const w = this.cadence(v, 1);
    const reach = (T + S) * 0.97;
    const PUSH = 1.0; // the foot's pitch at toe-off (rad, toes down)
    const xTd = 0.25 * s; // the ankle lands this far in front of the hip joint
    const xTo = -0.40 * s; // and leaves the ground this far behind it, up on the ball
    const ballTd = xTd + FB;
    // (rolling onto the ball, the foot turns about the ball of the sole, 7 cm under the ankle: the ankle stands at
    //  A cos + FB sin over the ground, and FB cos - A sin behind the ball)
    const ballTo = xTo + FB * Math.cos(PUSH) - A * Math.sin(PUSH);
    const D = Math.max(0.12, Math.min(0.42, ((ballTd - ballTo) * w) / (2 * Math.PI * v))); // stance share of a stride
    const hEdge = A + Math.sqrt(reach * reach - xTd * xTd); // the hip joint at touchdown: the leg at its reach
    const yTo = A * Math.cos(PUSH) + FB * Math.sin(PUSH);
    const hPeak = Math.max(0.2, Math.min(0.45, 0.25 + 0.06 * (v - 3))) * s; // the heel's kick, higher when faster
    const ss = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
    // (smootherstep: it also starts and ends without a change of acceleration)
    const ss5 = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * x * (x * (6 * x - 15) + 10));
    const ROLL = 0.35; // the heel starts to rise this far through the stance
    const wrap = (a: number) => ((((a + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
    const legs = [
      { th: "tLx", kn: "kL", an: "aL", a: wrap(this.phase) },
      { th: "tRx", kn: "kR", an: "aR", a: wrap(this.phase + Math.PI) },
    ] as const;
    const half = Math.PI * D;
    const tf = (Math.PI * (1 - 2 * D)) / w; // a flight's time (s)
    const tSt = (2 * half) / w; // a stance's time (s)
    const tSw = (2 * Math.PI - 2 * half) / w; // a swing's time (s)
    // the hips' dip through a stance: as deep as makes them meet and leave the ground at the flight's own vertical
    // speed (a spring), so they never change speed in a frame
    const drop = Math.min(0.06 * s, (9.81 * tf * tSt) / (2 * Math.PI));
    // a cubic from a to b over the swing, leaving at speed ma and arriving at speed mb (m/s; Hermite)
    const herm = (q: number, a: number, b: number, ma: number, mb: number) => {
      const q2 = q * q, q3 = q2 * q;
      return (2 * q3 - 3 * q2 + 1) * a + (q3 - 2 * q2 + q) * ma * tSw + (-2 * q3 + 3 * q2) * b + (q3 - q2) * mb * tSw;
    };
    let hJ = hEdge;
    const feet = legs.map((L) => {
      let x: number, y: number, pitch: number, toe: number;
      if (Math.abs(L.a) <= half) {
        const q = (L.a + half) / (2 * half);
        const ball = ballTd - (v * (L.a + half)) / w;
        // (eased in and out, over most of the stance: squeezed into its second half, a child's short stance jolted the
        //  foot 15 deg in a frame as the heel came up)
        const roll = ss5((q - ROLL) / (1 - ROLL));
        pitch = PUSH * roll;
        toe = 0.75 * roll; // the toes stay on the ground as the heel rises: bent up at the ball
        x = ball - FB * Math.cos(pitch) + A * Math.sin(pitch);
        y = A * Math.cos(pitch) + FB * Math.sin(pitch);
        hJ = hEdge - drop * Math.sin(Math.PI * q);
      } else {
        const u = (((L.a - half) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
        const qs = u / (2 * Math.PI - 2 * half);
        // forward: the foot keeps going back a little after toe-off (at half the running speed it left the ground
        // with), comes through, and draws back onto the landing (a third of it)
        x = herm(qs, xTo, xTd, -0.5 * v, -0.3 * v);
        // up: the heel's kick, highest ~40% of the way through, leaving the ground and settling onto the landing with
        // no vertical jolt (q^1.5 (1-q)^2, its peak scaled to hPeak; a lift starting at full speed jolted the thigh
        // ~20 deg in a frame at every toe-off)
        y = yTo + (A - yTo) * ss(qs) + hPeak * 10.9 * qs ** 1.5 * (1 - qs) * (1 - qs);
        // the foot straightens through the swing, its toes tipping up a little (most at 60%) and coming back level just
        // as it lands flat (ending at -0.1 rad, the old swing snapped 6 deg onto the flat landing in a frame)
        pitch = PUSH * (1 - ss(qs * 1.4)) - 0.1 * 28.9 * qs ** 3 * (1 - qs) * (1 - qs);
        toe = 0.75 * (1 - ss(qs * 2.5)); // and straighten after toe-off (the old bend dropped 0.75 rad in a frame)
        // in the flight just after this foot left the ground: the hips on gravity's arc to the other's touchdown
        const tUp = u / w;
        if (tUp < tf) hJ = hEdge + 0.5 * 9.81 * tUp * (tf - tUp);
      }
      return { x, y, pitch, toe };
    });
    j.toeL += (feet[0].toe - j.toeL) * K;
    j.toeR += (feet[1].toe - j.toeR) * K;
    legs.forEach((L, i) => {
      const { x, y, pitch } = feet[i];
      const d = hJ - y;
      const Dl = Math.max(0.3 * s, Math.min((T + S) * 0.997, Math.hypot(x, d)));
      const knee = Math.PI - Math.acos(Math.max(-1, Math.min(1, (T * T + S * S - Dl * Dl) / (2 * T * S))));
      const a1 = Math.atan2(x, Math.max(0.05, d)) + Math.acos(Math.max(-1, Math.min(1, (T * T + Dl * Dl - S * S) / (2 * T * Dl))));
      const o = this.runLegs;
      o[L.th] = j[L.th] + (-a1 - j[L.th]) * K;
      o[L.kn] = j[L.kn] + (knee - j[L.kn]) * K;
      o[L.an] = j[L.an] + (a1 - knee + pitch - j[L.an]) * K;
    });
    this.runLift = (hJ - RUN_HIP - (j.hy + this.footLift + this.hipPin)) * K;
  }
  /** strides a second (radians of the gait phase): a sprint quickens past the run's ~185 steps a minute to ~215 */
  private cadence(speed: number, r: number) {
    return 3.2 + Math.min(speed, 4.5) * 1.7 - r * 1.2 + Math.max(0, speed - 4.5) * 0.6;
  }
  private stairGait(j: J, moving: boolean, r: number, dt: number) {
    const P = this.root.position;
    const on = (this.pose === "none" || this.pose === "talk" || this.pose === "call") && r < 0.5 && Stairs.near(P.x, P.z);
    this.stairOn = on;
    this.stairK += ((on ? 1 : 0) - this.stairK) * Math.min(1, (dt || 0) * 6);
    if (this.stairK < 0.01) {
      this.stairK = 0;
      this.stairLift = 0;
      return;
    }
    const K = this.stairK;
    const s = this.s;
    // this body's own legs (SkinnedBody.legs, as the bench's sit-down uses them): the thigh and the shin, the thigh
    // joints' place under the hips (oy) and in front of them (oz), and the ankle's height standing (A), its soles'
    // thickness lifting the hips (sole). The rig's 0.42 m legs, 7 cm ankle and 2 cm joint drop are what it gives
    // with no skin: the IK set a long-shinned skin's foot into its tread and held a short-legged one's over it.
    const G = this.legGeo();
    const T = G.T, S = G.S, A = G.A;
    const sole = this.soleLift();
    // the walk's own hip correction (hipPin: the stride's bob held down 3-6 cm) as it will be placed this frame: it
    // fades out on the flight (update), and the legs counted from the hips without it put the feet that much into
    // the ground for the first strides of every flight (up to 2 cm at its foot)
    const pin = this.stairK > 0 && on ? (Math.abs(this.hipPin) < 0.001 ? 0 : this.hipPin * (1 - Math.min(1, (dt || 0) * 8))) : this.hipPin;
    const yaw = this.root.rotation.y;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const legs = [
      { th: "tLx", kn: "kL", an: "aL", lat: this.thL.position.x, ph: this.phase },
      { th: "tRx", kn: "kR", an: "aR", lat: this.thR.position.x, ph: this.phase + Math.PI },
    ] as const;
    // each foot: how far ahead of the hips the walk puts it, and the ground (relative to the body's place) under
    // it and a little ahead of it (the nosing the swinging foot must clear). Where a foot comes down is the walk's,
    // on the rig's legs, as the stride's lock onto the treads plans it (update: each ankle a little behind its tread's
    // middle); the skin's own legs only reach there. (Measured from the skin's thigh joint, the first footfall moved
    // 1-2 cm onto the first step's nosing: the toes on the tread lifted the whole foot level with it in front of the
    // riser while the other foot swung, both feet 15 cm off the steps.)
    const RT = 0.42 * s;
    const info = legs.map((L) => {
      const a1 = -j[L.th];
      const f = RT * Math.sin(a1) + RT * Math.sin(a1 - j[L.kn]);
      const x = P.x + fx * (f + j.hz) + rx * L.lat;
      const z = P.z + fz * (f + j.hz) + rz * L.lat;
      // the foot stands on the highest ground under it, heel to toes (going up, the front of the foot on the tread)
      const gr = (k: number) => (Stairs.ground(x + fx * k, z + fz * k) ?? P.y) - P.y;
      const g = Math.max(gr(-0.04), gr(0.06), gr(0.15) - 0.01);
      const ahead = Math.max(g, gr(0.25), gr(0.35));
      // weight on this leg: its stance half of the stride (cos > 0), eased through the double support
      const c = Math.cos(L.ph);
      const w = moving ? Math.max(0, Math.min(1, 0.5 + c * 1.6)) : 0.5;
      return { f, g, ahead, w };
    });
    let lift = moving ? (info[0].w * info[0].g + info[1].w * info[1].g) / (info[0].w + info[1].w || 1) : Math.min(info[0].g, info[1].g);
    // the walk's hips ride higher than a leg reaches to its tread (its stride bob): they come down until the leg
    // carrying the weight stands on its tread with the knee a little bent (else both feet hang over the steps)
    const reach = (T + S) * 0.97;
    // (the thigh joints' height over the body's place: the hips', less their drop to the joints, on the soles)
    const base = j.hy + this.footLift + lift + STAIR_HIP + sole + G.oy + pin;
    // (going down, the leading foot must reach the lower tread as the weight comes onto it: each leg counts from
    // half its weight up)
    let drop = 0;
    info.forEach((I) => {
      const need = base - (I.g + A) - Math.sqrt(Math.max(0, reach * reach - (I.f - G.oz) ** 2));
      drop = Math.max(drop, Math.max(0, need) * (moving ? Math.min(1, I.w * 2) : 1));
    });
    lift -= drop;
    // (coming down onto the next tread the hips follow quicker than they rise, so the landing leg reaches it)
    this.stairLift += (lift * K - this.stairLift) * Math.min(1, (dt || 0) * (lift * K < this.stairLift ? 28 : 14));
    const hipH = j.hy + this.footLift + this.stairLift + STAIR_HIP + sole + G.oy + pin;
    legs.forEach((L, i) => {
      const { g, ahead } = info[i];
      // (forward of the thigh joint)
      const f = info[i].f - G.oz;
      // the swinging foot (the swing half of its stride: cos < 0, progress sp 0..1 from toe-off to landing) rises
      // over the next tread's nosing and a little more; in double support and stance it is set on its tread
      const cyc = (((L.ph - Math.PI / 2) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
      const sp = moving && cyc < Math.PI ? cyc / Math.PI : -1;
      const swingK = sp >= 0 ? Math.sin(sp * Math.PI) : 0;
      const clear = sp >= 0 ? Math.max(0, ahead - g) * Math.min(1, sp * 3) * Math.min(1, (1 - sp) * 6) + 0.05 * swingK : 0;
      const d = hipH - (g + clear + A);
      let D = Math.hypot(f, d);
      D = Math.max(0.3 * s, Math.min((T + S) * 0.997, D));
      const knee = Math.PI - Math.acos(Math.max(-1, Math.min(1, (T * T + S * S - D * D) / (2 * T * S))));
      const a1 = Math.atan2(f, Math.max(0.05, d)) + Math.acos(Math.max(-1, Math.min(1, (T * T + D * D - S * S) / (2 * T * D))));
      const th = -a1;
      // the standing foot flat on its tread; the swinging one with its toes up, clear of the step
      const an = a1 - knee - swingK * 0.2;
      const o = this.stairLegs;
      o[L.th] = j[L.th] + (th - j[L.th]) * K;
      o[L.kn] = j[L.kn] + (knee - j[L.kn]) * K;
      o[L.an] = j[L.an] + (an - j[L.an]) * K;
    });
    // a slight lean into the climb (upright coming down)
    const up = info[0].ahead + info[1].ahead - info[0].g - info[1].g;
    if (moving && up > 0) j.sp += 0.07 * K;
  }

  /** metres the hips are raised so this body's own feet rest on the ground, not in it (keepFeetUp) */
  private footLift = 0;
  /** 0..1: how much of the body's own sole thickness (SkinnedBody.soleFit) lifts it now: all of it on its feet, none
   *  seated or lying (there the seat or the floor carries it); eased between, so standing up or sitting down rises
   *  and settles smoothly. */
  private soleK = 1;
  /** the feet carry the body now (not sitting on a seat, nor lying): getting down onto a floor too, until the seat
   *  lands (easeSole) */
  private feetCarry = true;
  private soleLift() {
    return this.skin ? this.skin.soleFit * this.soleK : 0;
  }
  private easeSole(dt: number) {
    let onFeet = this.pose !== "sit" && this.pose !== "bench" && this.pose !== "dandavat" && this.pose !== "fallen";
    this.feetCarry = onFeet;
    // getting down onto the floor or up off it, the soles carry the body until the seat (or the knees) take it
    const tr = this.trans;
    if (tr) {
      const C = tr.stool ? tr.stool.climb : 0;
      const end = (tr.style === "vajra" ? 2.25 : 2.55) + C;
      const t = tr.up ? end - tr.t / 0.88 : tr.t;
      onFeet = t < (tr.style === "vajra" ? 0.9 : 1.5) + C;
      // (and the feet are held to the floor a little past the landing; standing up, from as the legs uncross, so the
      // lift is there when they press on it just before the seat lifts: taken up only then, a foot sank 2.4 cm for a
      // few frames)
      this.feetCarry = t < (tr.style === "vajra" ? 0.9 : tr.up ? 2.0 : 1.75) + C;
    }
    const bt = this.btrans;
    if (bt) {
      const k = bt.t / bt.len;
      onFeet = bt.up ? k > 0.4 : k < 0.72;
      this.feetCarry = bt.up ? k > 0.3 : k < 0.84;
    }
    this.soleK += ((onFeet ? 1 : 0) - this.soleK) * Math.min(1, dt * 5);
  }
  /** the rig's lowest sole while standing still (root frame, m), and the walk's hip correction toward it (placed) */
  private standSole = -0.02;
  private hipPin = 0;
  private footInv = new Matrix();
  /**
   * Each body's feet are its own (longer, flatter, a woman's or a child's): a pose tuned on Arjun can press another
   * body's toes into the ground (the squat sank most bodies' toes 3-5 cm, tests/bones.test.ts). While standing still,
   * sitting or squatting, the worn body's own foot bones are measured and the hips lifted (from the next frame) until
   * they rest on it; the lift eases off again when it isn't needed. Not while walking (the stride is its own) nor lying.
   */
  private keepFeetUp() {
    const skin = this.skin;
    const dt = this.dtNow;
    const off = !skin || this.pose === "dandavat" || this.pose === "fallen" || this.moving || !(dt > 0) || this.stairK > 0.01;
    if (off) {
      // (eased off, as it eases on: dropped in two frames as a walk began, the whole body jolted)
      this.liftWant = 0;
      this.footLift = Math.max(0, this.footLift - Math.max(this.footLift * Math.min(1, (dt || 0) * 10), 0.01 * (dt || 0)));
      return;
    }
    // (sitting on a stool, or getting down onto it, the feet rest on its top; stepping up onto it or down off it they
    // are on the floor, its top or between: the lift holds as it was)
    const base = this.footBase();
    if (base === null) return;
    this.root.computeWorldMatrix(true).invertToRef(this.footInv);
    const low = skin.footLow(this.footInv) - base;
    if (!isFinite(low)) return;
    // (measured on the soles' own skin now: on the feet they rest on the ground within a few mm; seated, the hips are
    // on their seat and only feet deep in the ground lift them)
    // (getting down onto a floor the feet carry the body until the seat lands: held to the floor as closely as standing,
    // else a body whose own legs are a little shorter than the keys' sank its feet 2.7 cm into it at the deep squat)
    // (and while the legs cross or uncross on the seat, between the two: a foot sliding under the other knee pressed its
    // outer edge 1.9 cm into the floor, just short of what lifts a seated body)
    const seated = (this.pose === "sit" || this.pose === "bench") && !this.feetCarry;
    const crossing = seated && !!this.trans;
    const lo = crossing ? -0.008 : seated ? -0.02 : -0.004;
    const to = crossing ? -0.005 : seated ? -0.015 : -0.002;
    const rel = crossing ? -0.002 : seated ? -0.005 : 0.006;
    // the lift the feet need (measured under this frame's lift), and the lift eased toward it: set at once, the whole
    // body jumped a centimetre in one frame as a walk stopped, and every limb with it (a keeper's palm at 104 m/s²)
    if (low < lo) this.liftWant = Math.min(0.15, this.footLift + (to - low));
    else if (this.liftWant > 0 && low > rel) this.liftWant = Math.max(0, this.liftWant - Math.min(low - rel, 0.3 * dt));
    // (quicker getting down or up, the feet carrying the body: a foot pressed into the floor as the legs uncross was
    // caught only after it had sunk 2 cm)
    this.footLift += (this.liftWant - this.footLift) * Math.min(1, dt * (this.trans ? 30 : 12));
  }
  /** the foot lift keepFeetUp eases toward */
  private liftWant = 0;
  /** what the feet rest on above the person's place (m): a stool's top once up on it; null while stepping up onto
   *  it or down off it */
  private footBase(): number | null {
    const tr = this.trans;
    if (!tr?.stool) return this.pose === "sit" ? this.seatRise() : 0;
    const end = 2.55 + tr.stool.climb;
    const t = tr.up ? end - tr.t / 0.88 : tr.t;
    return t >= tr.stool.climb ? tr.stool.h : null;
  }

  private clothTmp = { y: 0, x: 0, z: 0, spread: 0 };
  /** how far above the person's place the floor their cloth lies on is: a stool's top once they are coming down on
   *  it (on their feet behind it or on its top the cloth hangs clear of both, so the change shows nowhere) */
  private clothRise() {
    const r = this.seatRise();
    if (!r || this.pose !== "sit") return 0;
    const tr = this.trans;
    if (!tr?.stool) return r;
    const end = 2.55 + tr.stool.climb;
    const t = tr.up ? end - tr.t / 0.88 : tr.t;
    return t > tr.stool.climb + 0.7 ? r : 0;
  }
  /**
   * Sitting, squatting or lying on a floor, the cloth that would hang through it lies on it (clothFloor.ts): a saree's
   * skirt and a dhoti's folds pool round the crossed legs. The floor is the one under the person (their root); on a
   * bench or a vehicle's seat it is the floor under the feet. Standing and walking, nothing.
   */
  private clothOnFloor() {
    const skin = this.skin;
    if (!skin) return;
    const p = this.pose;
    const spread = p === "sit" ? 0.35 : p === "squat" ? 0.2 : p === "bench" ? 0.1 : p === "dandavat" || p === "fallen" ? 0.0001 : -1;
    if (spread < 0) {
      setClothFloor(skin.meshes, null);
      return;
    }
    const at = this.root.getAbsolutePosition();
    const f = this.clothTmp;
    // (to the millimetre: a person sitting still binds their floor once, not every frame)
    f.y = Math.round((at.y + this.clothRise()) * 1000) / 1000;
    f.x = Math.round(at.x * 1000) / 1000;
    f.z = Math.round(at.z * 1000) / 1000;
    f.spread = spread;
    setClothFloor(skin.meshes, f);
  }

  /** A fall under physics, while it lasts; then the pose it ended in (the joints as the pose system holds them). */
  private rag: Ragdoll | null = null;
  private fallJ: Partial<J> | null = null;
  /** told how far the body travelled in its fall (the person's place moves with it) */
  onFallen: ((shift: Vector3) => void) | null = null;

  /** Knocked down: a ragdoll fall (moving with `push`, m/s) where physics allows, else the scripted one. */
  fall(push: Vector3) {
    this.setPose("fallen");
    if (!this.skin || !Ragdoll.can(this.root.getScene())) return;
    const s = this.height / 1.7;
    this.rag = new Ragdoll(this.root.getScene(), {
      root: this.root, hips: this.hips, spine: this.spine, head: this.head,
      shL: this.shL, elL: this.elL, palmL: this.palmL, shR: this.shR, elR: this.elR, palmR: this.palmR,
      thL: this.thL, knL: this.knL, anL: this.anL, thR: this.thR, knR: this.knR, anR: this.anR,
    }, s, push);
  }

  private ragStep(dt: number) {
    const done = this.rag!.step(dt);
    if (done) this.settle();
    this.skin?.update(this.shoesOn, this.j, this.face, Wind.gust, dt);
  }

  private settle() {
    this.rag = null;
    // the joints as the fall left them become the pose; the person's place moves to where the hips came down
    this.root.computeWorldMatrix(true);
    const hipsW = this.hips.getAbsolutePosition().clone();
    const shift = hipsW.subtract(this.root.getAbsolutePosition());
    shift.y = 0;
    const e = (n: TransformNode) => n.rotation;
    const qe = (n: TransformNode) => (n.rotationQuaternion ? n.rotationQuaternion.toEulerAngles() : n.rotation);
    const ao = this.armOut;
    this.fallJ = {
      hy: Math.max(0.08, hipsW.y - this.root.getAbsolutePosition().y), hz: 0,
      hx: e(this.hips).x, py: e(this.hips).y, pr: e(this.hips).z,
      sp: e(this.spine).x, tw: e(this.spine).y, sz: e(this.spine).z,
      hd: e(this.head).x, hdy: e(this.head).y,
      sLx: e(this.shL).x, sLy: e(this.shL).y, sLz: e(this.shL).z + ao,
      sRx: e(this.shR).x, sRy: e(this.shR).y, sRz: e(this.shR).z - ao,
      eL: e(this.elL).x, eLz: e(this.elL).z, eR: e(this.elR).x, eRz: e(this.elR).z,
      tLx: qe(this.thL).x, tLy: qe(this.thL).y, tRx: qe(this.thR).x, tRy: qe(this.thR).y, tLt: 0, tRt: 0,
      kL: e(this.knL).x, kLz: e(this.knL).z, kR: e(this.knR).x, kRz: e(this.knR).z,
    };
    if (this.j) Object.assign(this.j, this.fallJ);
    if (this.onFallen) this.onFallen(shift);
    else this.root.position.addInPlace(shift);
    // the hips back under the person's (moved) place, as the pose system puts them
    this.hips.position.set(0, this.fallJ.hy!, 0);
    this.root.computeWorldMatrix(true);
    this.hips.computeWorldMatrix(true);
  }

  /** Heart eyes: a heart over each eye, beating, while the "love" look lasts (made then, gone after). */
  private heartEyes() {
    const eyes = this.loveK > 0.01 ? this.skin?.eyes() : null;
    if (!eyes) {
      if (this.hearts) for (const h of this.hearts) h.dispose();
      this.hearts = null;
      return;
    }
    const scene = this.root.getScene();
    this.hearts ??= eyes.map((_, i) => {
      const p = MeshBuilder.CreatePlane(`heart${i}`, { size: 1 }, scene);
      p.material = heartMat(scene);
      p.billboardMode = Mesh.BILLBOARDMODE_ALL;
      p.isPickable = false;
      return p;
    });
    if (!this.heartsHooked) {
      this.heartsHooked = true;
      this.root.onDisposeObservable.addOnce(() => this.hearts?.forEach((h) => h.dispose()));
    }
    const fwd = this.root.forward;
    const size = 0.045 * this.loveK * (1 + 0.12 * Math.sin(this.t * 9));
    eyes.forEach((e, i) => {
      const h = this.hearts![i];
      h.position.copyFrom(e.computeWorldMatrix(true).getTranslation()).addInPlace(fwd.scale(0.03));
      h.scaling.setAll(size);
    });
  }

  private nearCamera(d2: number) {
    const cam = this.root.getScene().activeCamera;
    return !cam || Vector3.DistanceSquared(cam.globalPosition, this.root.getAbsolutePosition()) < d2;
  }

  /** Arms and head of a gesture made sitting down, over the crossed legs. A pranam or an offering ends by itself
   *  (the hands go back to the knees); talking lasts until the pose is set to "sit" again. */
  private seatedGesture(j: J, dt: number) {
    const T = (this.seatGestT += dt);
    const kind = this.seatGest!;
    // the hands leave chin mudra
    j.iL = j.iR = REST_HAND.i;
    if (kind === "pranam") {
      const k = Math.min(1, Math.max(0, (T - 0.35) / 0.9));
      this.namasteFor(j, k * k * (3 - 2 * k));
      j.hd = 0.28 * Math.min(1, T / 1.1);
      j.sp += 0.08;
      if (T > 3) this.seatGest = null;
    } else if (kind === "give") {
      // the ahuti, as in the user's havan reference: the right arm reaches out over the kund at chest height, the
      // fingers gathered round the samagri, and open to let it fall at "Svaha"; the left hand rests at the chest
      const open = Math.min(1, Math.max(0, (T - 0.9) / 0.25));
      Object.assign(j, {
        sRx: -1.5, sRy: -0.12, sRz: 0.05, eR: -0.35, wtR: 0.6, wfR: 0.2 - 0.25 * open, wdR: 0,
        cR: 0.35 - 0.3 * open, tR: 0.45 - 0.3 * open, fsR: -0.7 + 0.6 * open,
      });
      Object.assign(j, { sLx: -0.15, sLy: 0.45, sLz: 0.3, eL: -1.65, wtL: -0.6, wfL: 0.1, wdL: -0.6, cL: 0.1, tL: 0.1, fsL: -1.2 });
      j.sp += 0.2;
      j.hd = 0.22;
      if (T > 1.8) this.seatGest = null;
    } else if (kind === "bless") {
      // ashirvad from where they sit: the right palm raised and turned out (abhaya), the left still on the knee, a
      // slow nod
      const k = Math.min(1, T / 0.7);
      const e = k * k * (3 - 2 * k);
      const to: Partial<J> = { sRx: -0.55, sRy: -0.2, sRz: 0.05, eR: -1.75, eRz: 0.1, cR: -0.05, tR: 0.1, iR: 0, wfR: -0.35, wtR: 1.2, wdR: 0.2, fsR: -0.75 };
      for (const key of Object.keys(to) as (keyof J)[]) j[key] += (to[key]! - j[key]) * e;
      j.hd = 0.05 + 0.07 * Math.sin(T * 1.4) * e;
      if (T > 4) this.seatGest = null;
    } else {
      const t = this.t;
      j.sRx = -0.55 + Math.sin(t * 2.7) * 0.12; j.sRz = 0.15;
      j.eR = -1.15 + Math.sin(t * 3.4) * 0.3;
      j.wfL = j.wfR = 0;
      j.hd = 0.04 + Math.sin(t * 2.6) * 0.06;
      PersonModel.talkHands(j, t);
    }
  }

  /** Take up pose `p`. instant: already in it, no sitting down or blending (a person placed where they sit). */
  setPose(p: Pose, instant = false) {
    if (p !== "fallen") {
      this.fallJ = null;
      this.rag?.dispose();
      this.rag = null;
    }
    // seated (on the floor or a bench), a talk, offering, pranam or blessing is made with the arms only: the person
    // stays sitting (a sadhu stood all the way up to bless, and sat down again)
    if ((this.pose === "sit" || this.pose === "bench") && (p === "talk" || p === "give" || p === "pranam" || p === "bless")) {
      if (this.seatGest !== p) this.seatGestT = 0;
      this.seatGest = p;
      return;
    }
    this.seatGest = null;
    if (p !== this.pose) {
      // (a bench sit-down or stand-up under way gives way to whatever comes now: leaping clear of a car, a fall)
      this.btrans = null;
      // on the floor from standing, or up off it: played as it is done (not when first placed, nor out of sight
      // of any skin: a person put down already sitting is just sitting)
      const onFeet = (q: Pose) => !SEATED.includes(q) && q !== "fallen" && q !== "dandavat" && q !== "leap";
      if (instant) {
        this.trans = null;
        this.snap = true;
      } else if (this.j && this.skin && p === "sit" && onFeet(this.pose)) {
        const style = this.floorStyle();
        const stool = this.stoolTrans();
        const len = (style === "vajra" ? 2.25 : 2.55) + (stool ? stool.climb : 0);
        const reach = this.floorSitReach();
        // the person's place moves back onto the seat behind the feet (the body stays where it stands); standing
        // behind a stool, forward onto it
        this.shiftPlace(stool ? stool.behind : -reach);
        this.trans = { up: false, t: 0, len, style, reach, from: { ...this.j }, stool };
      } else if (this.j && this.skin && this.pose === "sit" && onFeet(p)) {
        const style = this.floorStyle();
        const stool = this.stoolTrans();
        const reach = this.floorSitReach();
        const len = ((style === "vajra" ? 2.25 : 2.55) + (stool ? stool.climb : 0)) * 0.88;
        // the person's place moves over the feet, ahead of the seat (the body is drawn from there, still seated); off
        // a stool, behind it, where they step back down to
        this.shiftPlace(stool ? -stool.behind : reach);
        this.trans = { up: true, t: 0, len, style, reach, from: { ...this.j }, stool };
      } else this.trans = null;
      if (this.pose === "dandavat" && p !== "dandavat" && this.poseDone) {
        const done = this.poseDone;
        this.poseDone = null;
        done();
      }
      if (!instant && (SEATED.includes(p) || SEATED.includes(this.pose))) this.seatBlend = 1.3;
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
    return this.pose === "dandavat" || this.pose === "shoes" || this.trans !== null || this.btrans !== null;
  }

  get position(): Vector3 {
    return this.root.position;
  }

  /** Development only: joint overrides applied on top of the current pose every frame. */
  tune: Partial<J> | null = null;
  /** the hands are joined in a pose made from outside (the puja's namaste): the body contact leaves the arms be */
  joinHold = false;

  /** Sitting ("bench") on a seat of a given height: the hips `h` m over the floor under the feet. `full`: sat right
   *  back on the cushion (the thighs rest on it, level; a child's feet hang), else perched on its edge. Null: the
   *  bench pose as it was tuned (a park bench). */
  seat: { h: number; full: boolean } | null = null;
  /** Extra trunk lean (radians, forward and to the side) on top of any pose: a rider swaying with the vehicle. */
  readonly lean = { fwd: 0, side: 0 };
  /** 0..1: the arms kept in to the body (a bus's aisle). */
  armsIn = 0;

  /**
   * The legs for a seat of height h (hips over the floor): the soles on the floor in front, the shins leaning forward
   * the lower the seat (a car's back seat) and upright on a chair-height one; sat full back the thighs never slope down
   * into the cushion, so a child's feet hang clear of a bus floor. Rig lengths (the worn body follows the rig).
   */
  private seatLegs(j: J, h: number, full: boolean) {
    const s = this.s;
    // the body's own legs (legGeo: a worn body's bones, its thigh joints on the hips; with the rig's 0.42 m bones an old
    // woman's feet were 2 cm into the ground and 4 cm off where they were meant to be), and the ankle over the floor
    // counting its soles (a thick-soled body's shoes went 2-3 cm into a vehicle's floor, and keepFeetUp lifted the
    // rider off the cushion to free them)
    const L = this.legGeo();
    const phi = Math.max(0, Math.min(0.42, (0.56 * s - h) * 2.2));
    const kneeY = L.A + L.S * Math.cos(phi);
    let th = Math.acos(Math.max(-0.45, Math.min(0.995, (h + L.oy - kneeY) / L.T)));
    let kn = th - phi;
    if (full && th < 1.5) {
      // the floor is further than the legs reach with the thighs on the cushion: they rest level, the shins hang
      th = 1.5;
      kn = 1.5 - 0.12;
    }
    j.hy = h;
    j.hz = -0.02;
    j.tLx = j.tRx = -th;
    j.kL = j.kR = kn;
    // the soles flat on the floor (0.02 + 0.8 (kn - th) put the toes down and the heels up: 1-2 cm into it); clear of
    // it, the feet relax, the toes dropping
    const hang = this.ankleAt(L, h, -0.02, 0, th, kn).y - L.A;
    const flat = th - kn, relaxed = 0.02 + (kn - th) * 0.8;
    j.aL = j.aR = flat + (relaxed - flat) * Math.min(1, Math.max(0, hang / 0.05));
  }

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
 *  and fingers meet (within ~1–2 cm at the index tips) with the hands at heart height. */
type NamasteFix = Partial<Record<"sx" | "sy" | "sz" | "e" | "wt" | "wf" | "wd" | "c", number>>;
const NAMASTE_FIX: Record<string, NamasteFix> = {
  arjun: { wd: -0.02 },
  pandit: { sx: -0.1, sz: 0.07, e: -0.01, wt: 0.09, wf: 0.03, wd: 0.09, c: -0.02 },
  kamla: { sx: -0.09, sy: 0.08, sz: -0.02, e: -0.02, wt: 0.01, wd: -0.06, c: -0.09 },
  dadi: { sx: -0.09, sy: 0.12, sz: 0.01, e: -0.09, wt: 0.13, wf: 0.04, wd: -0.12, c: -0.01 },
  ramesh: { sx: -0.01, sz: 0.01, wd: 0.03 },
  mehta: { sx: -0.01, sz: 0.01, wt: 0.06, wf: -0.01, wd: -0.02, c: -0.02 },
  gopal: { sx: -0.03, sz: 0.04, e: 0.01, wt: 0.02, wf: -0.15, wd: -0.13, c: -0.09 },
  sadhu: { sx: -0.13, sy: 0.01, sz: 0.09, e: 0.03, wt: 0.1, wd: -0.1 },
  lady_saree1: { sx: -0.12, sy: 0.01, sz: 0.04, e: 0.03, wt: -0.04, wf: -0.14, wd: -0.22, c: -0.06 },
  lady_saree2: { sx: -0.12, sy: 0.07, sz: -0.02, e: 0.01, wf: 0.08, wd: 0.01, c: -0.08 },
  lady_salwar1: { sx: -0.03, sy: 0.07, sz: 0.09, e: -0.03, wt: -0.08, wf: 0.01, wd: -0.06, c: -0.09 },
  lady_salwar2: { sx: -0.1, sy: -0.04, sz: 0.1, e: 0.04, wt: -0.04, wf: -0.06, c: -0.07 },
  student_girl: { sx: -0.04, sy: 0.03, sz: 0.05, e: -0.01, wt: -0.14, wf: -0.15, wd: -0.12, c: -0.06 },
  young_man: { sy: 0.01, sz: -0.04, e: -0.01, wt: 0.05, wf: -0.03, wd: -0.15, c: 0.01 },
  biz_tie: { sx: 0.03, sy: 0.01, e: -0.01, wt: 0.03, wf: -0.1, wd: -0.14, c: -0.02 },
  biz_bundi: { sx: -0.07, sz: 0.06, e: 0.02, wt: 0.02, wf: -0.16, wd: -0.15, c: -0.07 },
  shop_halfshirt: { sx: -0.07, sz: 0.05, e: -0.03, wt: 0.14, wf: -0.1, wd: -0.22, c: 0.03 },
  shop_kurta: { sx: -0.04, sy: 0.06, sz: -0.03, wt: 0.04, wf: 0.04, wd: -0.05, c: -0.04 },
  // the street folk's Blender bodies (2026-12-15): palms within about a centimetre, like Arjun's
  poor_elder: { sy: 0.03 },
  labourer: {},
  school_boy: { sy: 0.02 },
  school_girl: { sy: -0.08 },
  tourist_m: { sy: 0.04 },
  tourist_f: { sy: -0.02 },
  tourist_m2: { sy: -0.01 },
};

/** The children's Blender bodies (modelled at about twelve). */
export const CHILD_GLB = new Set(["school_boy", "school_girl"]);

/**
 * How much larger a child's head is drawn than their body's own (1: as modelled). The school bodies are twelve-year-olds
 * (1.45-1.5 m); scaled down whole to a younger child's height they were small teenagers, a head too small for the body
 * (a six-year-old's head is about a sixth of their height, a twelve-year-old's a seventh). So the shorter the child,
 * the larger the head, up to 14% at 1.12 m.
 */
export function childHead(glb: string, height: number) {
  if (!CHILD_GLB.has(glb)) return 1;
  return 1 + 0.14 * Math.max(0, Math.min(1, (1.48 - height) / 0.36));
}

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
