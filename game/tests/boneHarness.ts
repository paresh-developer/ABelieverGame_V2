/**
 * The bone harness shared by the bone test files (bones.test.ts and any bones.*.test.ts): every animation, bone by bone, on the real Blender bodies (the GLBs the game wears), run headless.
 *
 * Each animation the model studio offers (src/studio/anims.ts) is played frame by frame at 60 fps and every bone of
 * the worn skeleton is measured in the body's own space, independently of the pose code's sign conventions:
 *  - elbows and knees bend only the human way (the forearm forward, the shin back) and never past ~12° straight;
 *  - each finger joint (index, middle, ring, little: knuckle, middle and end joints) and each thumb joint bends toward
 *    the palm (the side the Blender rest hand curls to) and inside a human range, never back over the hand;
 *  - wrists stay inside a human bend from the forearm;
 *  - neighbouring fingertips never meet inside each other, and the fingers of a hand never cross;
 *  - no bone goes under the floor, and the body never floats off it;
 *  - the hands and elbows never sink into the trunk, the knees and feet never into each other;
 *  - no bone snaps: its turn from one frame to the next stays below a pop;
 *  - every bone stays finite and every bone keeps its length.
 * A failure names the animation, the bone, the worst value and when it happened.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { LoadAssetContainerAsync, Matrix, NullEngine, Scene, type TransformNode, Vector3 } from "@babylonjs/core";
import "@babylonjs/loaders/glTF";
import { bodySource } from "../src/npc/SkinnedBody";
import { BodyContact } from "../src/npc/BodyContact";
import { PersonModel, type PersonSpec } from "../src/npc/PersonModel";
import type { Anim } from "../src/studio/anims";
import { MODELS } from "../src/studio/models";

export const DT = 1 / 60;
export const DEG = Math.PI / 180;
export const SIDES = ["l", "r"] as const;
export const FINGERS = ["index", "middle", "ring", "pinky"] as const;

/** Human limits the measurements are held to (degrees, metres). */
export const LIM = {
  hyperElbow: 12, // past straight, the wrong way
  hyperKnee: 10,
  elbowMax: 155,
  kneeMax: 165,
  knuckle: [-30, 100] as [number, number], // finger base: back a little (an open, pressed hand) .. 100° into the palm
  fingerMid: [-12, 115] as [number, number],
  fingerEnd: [-15, 95] as [number, number],
  thumb: [-30, 95] as [number, number],
  wrist: 95, // total bend of the hand from the forearm's line
  floor: -0.03, // the lowest bone head may dip this far below the feet's ground (soft soles, a toe pressed down)
  float: 0.16, // ...and the lowest bone must be at least this close to it
  trunk: 0.055, // a hand or an elbow at least this far from the trunk's middle line (the skin is ~12 cm out)
  knees: 0.07, // the two knees, the two ankles: at least this far apart
  ankles: 0.05,
  tipGap: 0.004, // neighbouring fingertips (bone heads of the end joints) never closer than this
  pop: 35, // a bone's turn in one frame (degrees): more is a snap, not a movement
  // smoothness: how far a bone's frame lands from where its last two frames were carrying it (degrees; the second
  // difference of its turning, a jolt). A sudden start, stop or reversal at 60 fps shows here; steady motion of any
  // speed does not.
  jerk: 14, // the worst today is 12.5° (the fist forming as a run starts); every snap measured before the ease-in was 20-50°
};

/** The worst jolt seen per animation (see LIM.jerk), for tuning: printed when BONE_STATS is set. */
export const jerkStats = new Map<string, { v: number; bone: string; t: number }>();

export interface Hinge {
  name: string;
  a: string; // parent bone
  b: string; // the bone that bends at its head
  range: [number, number]; // signed bend allowed (degrees, + = the human way)
  axis?: Vector3; // calibrated bend axis in a's frame
}

export type Bones = Map<string, TransformNode>;

let engine: NullEngine;
let scene: Scene;

/** The headless scene, the real GLBs from disk, physics-free contact and a fixed random sequence: call once per test file. */
export function setupBodies() {
  beforeAll(() => {
    engine = new NullEngine();
    scene = new Scene(engine);
    bodySource.noTextures = true;
    bodySource.load = (s, file) =>
      LoadAssetContainerAsync(new Uint8Array(readFileSync(`public/assets/characters/${file}.glb`)), s, { pluginExtension: ".glb" });
    // the arms-against-the-body solver needs the physics world and the measured skin: it runs in the game, and its
    // pushes only ever move the arms out of the body, so the poses are tested as authored
    BodyContact.enabled = false;
    // the seated habits and idle drift pick at random: a fixed sequence, so every run sees the same frames
    let seed = 12345;
    vi.spyOn(Math, "random").mockImplementation(() => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646);
  });
  afterAll(() => {
    vi.restoreAllMocks();
    scene.dispose();
    engine.dispose();
  });
}

/** The harness's headless scene (after setupBodies' beforeAll), for tests that build more than bodies in it. */
export const bodyScene = () => scene;

export async function person(spec: PersonSpec): Promise<{ m: PersonModel; bones: Bones }> {
  const m = new PersonModel(scene, spec);
  for (let i = 0; i < 400 && !m.skin; i++) await new Promise((r) => setTimeout(r, 5));
  if (!m.skin) throw new Error(`${spec.glb}: body did not load`);
  const bones: Bones = new Map();
  const prefix = `${m.root.name}_`;
  for (const n of m.skin.root.getDescendants(false) as TransformNode[]) if (n.name.startsWith(prefix)) bones.set(n.name.slice(prefix.length), n);
  return { m, bones };
}

/** World matrices fresh, parents first; positions and axes in the person's own space (feet at y = 0). The full
 *  matrices are kept (the glTF root mirrors z, so a decomposed rotation would be a reflection's). */
export class Frame {
  pos = new Map<string, Vector3>();
  mat = new Map<string, Matrix>();
  inv = new Map<string, Matrix>();
  constructor(m: PersonModel, bones: Bones) {
    m.root.computeWorldMatrix(true);
    const inv = m.root.getWorldMatrix().clone().invert();
    for (const n of m.skin!.root.getDescendants(false) as TransformNode[]) n.computeWorldMatrix(true);
    for (const [name, n] of bones) {
      const M = n.getWorldMatrix().multiply(inv);
      this.mat.set(name, M);
      this.pos.set(name, M.getTranslation());
    }
  }
  p(b: string) {
    return this.pos.get(b)!;
  }
  /** a bone's own direction (glTF from Blender: a bone points along its local +Y) */
  dir(b: string) {
    return Vector3.TransformNormal(Vector3.Up(), this.mat.get(b)!).normalize();
  }
  /** a direction given in bone b's frame, now in the person's space */
  toWorld(b: string, v: Vector3) {
    return Vector3.TransformNormal(v, this.mat.get(b)!);
  }
  toLocal(b: string, v: Vector3) {
    let i = this.inv.get(b);
    if (!i) this.inv.set(b, (i = this.mat.get(b)!.clone().invert()));
    return Vector3.TransformNormal(v, i);
  }
  /** how far (degrees) bone b's frame is from where frames o1 (last) and o2 (the one before) were carrying it */
  jolt(b: string, o1: Frame, o2: Frame) {
    let worst = 0;
    for (const ax of [Vector3.Right(), Vector3.Up(), Vector3.Forward()]) {
      const u = Vector3.TransformNormal(ax, this.mat.get(b)!).normalize();
      const u1 = Vector3.TransformNormal(ax, o1.mat.get(b)!).normalize();
      const u2 = Vector3.TransformNormal(ax, o2.mat.get(b)!).normalize();
      const pred = u1.scale(2).subtract(u2).normalize();
      worst = Math.max(worst, Math.acos(Math.max(-1, Math.min(1, Vector3.Dot(u, pred)))) / DEG);
    }
    return worst;
  }
  /** how far (degrees) bone b's frame turned since frame o */
  turn(b: string, o: Frame) {
    let worst = 0;
    for (const ax of [Vector3.Right(), Vector3.Up(), Vector3.Forward()]) {
      const u = Vector3.TransformNormal(ax, this.mat.get(b)!).normalize();
      const v = Vector3.TransformNormal(ax, o.mat.get(b)!).normalize();
      worst = Math.max(worst, Math.acos(Math.max(-1, Math.min(1, Vector3.Dot(u, v)))) / DEG);
    }
    return worst;
  }
}

/** A joint's bend: how far the child bone turns from the parent's line (any way), and how much of that is the
 *  wrong way about the joint's human bend axis (0 when it bends the right way or only sideways). */
export function bendOf(f: Frame, h: Hinge): { total: number; back: number } {
  const u = f.dir(h.a), v = f.dir(h.b);
  const axis = f.toWorld(h.a, h.axis!).normalize();
  const c = Vector3.Cross(u, v);
  const total = Math.acos(Math.max(-1, Math.min(1, Vector3.Dot(u, v)))) / DEG;
  const along = Vector3.Dot(c, axis); // sin of the bend about the human axis (+ = the human way)
  return { total, back: along < 0 ? Math.asin(Math.min(1, -along)) / DEG : 0 };
}

export function hinges(bones: Bones): Hinge[] {
  const out: Hinge[] = [];
  for (const sd of SIDES) {
    out.push({ name: `elbow_${sd}`, a: `upperarm_${sd}`, b: `lowerarm_${sd}`, range: [-LIM.hyperElbow, LIM.elbowMax] });
    out.push({ name: `knee_${sd}`, a: `thigh_${sd}`, b: `calf_${sd}`, range: [-LIM.hyperKnee, LIM.kneeMax] });
    for (const fg of FINGERS) {
      out.push({ name: `${fg}_knuckle_${sd}`, a: `hand_${sd}`, b: `${fg}_01_${sd}`, range: LIM.knuckle });
      out.push({ name: `${fg}_middle_${sd}`, a: `${fg}_01_${sd}`, b: `${fg}_02_${sd}`, range: LIM.fingerMid });
      out.push({ name: `${fg}_end_${sd}`, a: `${fg}_02_${sd}`, b: `${fg}_03_${sd}`, range: LIM.fingerEnd });
    }
    out.push({ name: `thumb_middle_${sd}`, a: `thumb_01_${sd}`, b: `thumb_02_${sd}`, range: LIM.thumb });
    out.push({ name: `thumb_end_${sd}`, a: `thumb_02_${sd}`, b: `thumb_03_${sd}`, range: LIM.thumb });
  }
  return out.filter((h) => bones.has(h.a) && bones.has(h.b));
}

/**
 * Each hinge's bend axis, found from anatomy rather than from the pose code: elbows and knees bent by the rig must
 * carry the forearm forward and the shin back (checked here: the axis is then taken from them); fingers bend toward
 * the palm and the thumb across it. The palm side comes from the hand's own shape, as anatomy has it: with the
 * fingers pointing ahead and the thumb's side known, a right palm faces fingers x thumb-side (the person's x to
 * their right, y up, z ahead), a left palm the other way. (Not from the rest hand's curl: some bodies rest with a
 * finger's end joint a little over-straight, which would turn the reference round.)
 */
export function calibrate(m: PersonModel, bones: Bones, hs: Hinge[]) {
  m.setPose("none");
  m.antics = false;
  // the rest hand: the body's fingers as modelled (no curl, no spread), for the palm side
  m.tune = { cL: 0, cR: 0, tL: 0, tR: 0, fsL: 0, fsR: 0, iL: 0, iR: 0, wfL: 0, wfR: 0, wdL: 0, wdR: 0, wtL: 0, wtR: 0 };
  for (let i = 0; i < 90; i++) m.update(DT, 0);
  const rest = new Frame(m, bones);
  // a clear bend of the elbows and knees (the hips lowered so the feet stay down)
  m.tune = { eL: -1.4, eR: -1.4, tLx: -0.8, tRx: -0.8, kL: 1.4, kR: 1.4 };
  for (let i = 0; i < 90; i++) m.update(DT, 0);
  const bent = new Frame(m, bones);
  m.tune = null;
  const problems: string[] = [];
  const palm = new Map<string, { P: Vector3; T: Vector3 }>();
  for (const sd of SIDES) {
    const F = rest.p(`middle_02_${sd}`).subtract(rest.p(`middle_01_${sd}`)).normalize();
    const T = rest.p(`index_01_${sd}`).subtract(rest.p(`pinky_01_${sd}`)).normalize();
    const P = Vector3.Cross(F, T).scale(sd === "r" ? 1 : -1).normalize();
    palm.set(sd, { P, T });
  }
  for (const h of hs) {
    const limb = h.name.startsWith("elbow") || h.name.startsWith("knee");
    if (limb) {
      const u = bent.dir(h.a), v = bent.dir(h.b);
      // the forearm must now point forward (+z), the shin back (-z), as human joints bend
      const want = h.name.startsWith("elbow") ? 1 : -1;
      if (Math.sign(v.z) !== want) problems.push(`${h.name}: the rig bends it the wrong way (child dir z ${v.z.toFixed(2)})`);
      h.axis = bent.toLocal(h.a, Vector3.Cross(u, v).normalize());
      continue;
    }
    const sd = h.name.endsWith("_l") ? "l" : "r";
    const { P, T } = palm.get(sd)!;
    // fingers curl to the palm; the thumb across it, toward the little finger
    const to = h.name.startsWith("thumb") ? P.subtract(T).normalize() : P;
    const u = rest.dir(h.a);
    h.axis = rest.toLocal(h.a, Vector3.Cross(u, to).normalize());
  }
  return problems;
}

export interface Worst {
  v: number;
  t: number;
  what: string;
}

/** Play one animation and measure every bone; returns the problems found (empty = good). */
export function check(m: PersonModel, bones: Bones, hs: Hinge[], anim: Anim, seconds: number): string[] {
  const size = m.height / 1.7; // a child's trunk and legs are slimmer: the gaps scale with the body
  // back to standing, nothing held, then the animation from its start
  m.setPose("none");
  m.antics = false;
  m.stopAnticNow();
  m.holdHand = 0;
  m.sitIdle = null;
  m.tune = null;
  for (let i = 0; i < 150; i++) m.update(DT, 0); // (seated poses take over a second to leave)
  anim.start(m);
  const speed = anim.speed ?? 0;
  const worst = new Map<string, Worst>();
  const note = (key: string, v: number, t: number, what: string) => {
    const w = worst.get(key);
    if (!w || v > w.v) worst.set(key, { v, t, what });
  };
  const rest = new Frame(m, bones);
  const restLen = new Map<string, number>();
  for (const [name, n] of bones) {
    const parent = n.parent as TransformNode | null;
    const pn = parent?.name.slice(m.root.name.length + 1);
    // (the pelvis moves on its own: the hips' height and place are animated)
    // (nor do the muscle helpers: a bicep, a shoulder's cap and a kneecap are pushed out as the joint folds)
    if (/^(bicep|delt|knee)_/.test(name)) continue;
    if (pn && pn !== "Root" && name !== "pelvis" && rest.pos.has(pn)) restLen.set(name, Vector3.Distance(rest.p(name), rest.p(pn)));
  }
  let prev: Frame | null = null;
  let prev2: Frame | null = null;
  // (the first frames hand over from standing to the animation's start: a pop is checked there, a jolt from 0.1 s on)
  const has = (b: string) => bones.has(b);
  const frames = Math.round(seconds / DT);
  let ran = 0;
  for (let i = 0; i < frames; i++) {
    m.update(DT, speed);
    const t = (i + 1) * DT;
    const f = new Frame(m, bones);
    ran++;
    // finite, and every bone keeps its length
    for (const [name, p] of f.pos) {
      if (!isFinite(p.x) || !isFinite(p.y) || !isFinite(p.z)) note(`nan:${name}`, 1, t, `${name}: not a number`);
      const L0 = restLen.get(name);
      if (L0 === undefined) continue;
      const pn = (bones.get(name)!.parent as TransformNode).name.slice(m.root.name.length + 1);
      const d = Math.abs(Vector3.Distance(p, f.p(pn)) - L0);
      if (d > 0.002) note(`len:${name}`, d, t, `${name}: length changed by ${(d * 1000).toFixed(1)} mm`);
    }
    // hinges
    for (const h of hs) {
      const { total, back } = bendOf(f, h);
      const [lo, hi] = h.range;
      if (back > -lo) note(`back:${h.name}`, back + lo, t, `${h.name} bent ${back.toFixed(0)}° the wrong way (allowed ${-lo}°)`);
      if (total > hi) note(`bend:${h.name}`, total - hi, t, `${h.name} bent ${total.toFixed(0)}° (allowed ${hi}°)`);
    }
    for (const sd of SIDES) {
      // wrists: the hand's line against the forearm's
      if (has(`hand_${sd}`) && has(`middle_01_${sd}`)) {
        const hand = f.p(`middle_01_${sd}`).subtract(f.p(`hand_${sd}`)).normalize();
        const w = Math.acos(Math.max(-1, Math.min(1, Vector3.Dot(hand, f.dir(`lowerarm_${sd}`))))) / DEG;
        if (w > LIM.wrist) note(`wrist:${sd}`, w - LIM.wrist, t, `wrist_${sd} bent ${w.toFixed(0)}° from the forearm (allowed ${LIM.wrist}°)`);
      }
      // fingertips: neighbours never inside each other, and the order index-middle-ring-little kept across the hand
      const tips = FINGERS.map((fg) => `${fg}_03_${sd}`).filter(has);
      for (let k = 0; k + 1 < tips.length; k++) {
        const d = Vector3.Distance(f.p(tips[k]), f.p(tips[k + 1]));
        if (d < LIM.tipGap) note(`tips:${tips[k]}`, LIM.tipGap - d, t, `${tips[k]} and ${tips[k + 1]} ${(d * 1000).toFixed(1)} mm apart (merged)`);
      }
      if (tips.length === 4 && has(`index_01_${sd}`) && has(`pinky_01_${sd}`)) {
        const across = f.p(`index_01_${sd}`).subtract(f.p(`pinky_01_${sd}`));
        const order = tips.map((b) => Vector3.Dot(f.p(b.replace("_03_", "_02_")), across));
        for (let k = 0; k + 1 < 4; k++)
          if (order[k] < order[k + 1] - 0.006) note(`cross:${sd}${k}`, order[k + 1] - order[k], t, `${FINGERS[k]} and ${FINGERS[k + 1]} fingers crossed over (${sd})`);
      }
      // hands and elbows out of the trunk (the line from the pelvis to the neck)
      if (has("pelvis") && has("neck_01")) {
        const a = f.p("pelvis"), b = f.p("neck_01");
        const ab = b.subtract(a);
        for (const part of [`hand_${sd}`, `lowerarm_${sd}`]) {
          if (!has(part)) continue;
          const p = f.p(part);
          const k = Math.max(0, Math.min(1, Vector3.Dot(p.subtract(a), ab) / ab.lengthSquared()));
          const d = Vector3.Distance(p, a.add(ab.scale(k)));
          if (k > 0.05 && k < 0.95 && d < LIM.trunk * size) note(`trunk:${part}`, LIM.trunk - d, t, `${part} ${(d * 100).toFixed(1)} cm from the trunk's middle (inside the body)`);
        }
      }
    }
    // knees and ankles apart
    for (const [l, r, min] of [["calf_l", "calf_r", LIM.knees], ["foot_l", "foot_r", LIM.ankles]] as const) {
      if (!has(l) || !has(r)) continue;
      const d = Vector3.Distance(f.p(l), f.p(r));
      if (d < min * size) note(`apart:${l}`, min - d, t, `${l} and ${r} ${(d * 100).toFixed(1)} cm apart (inside each other)`);
    }
    // the floor: nothing under it, and the body standing / sitting / lying on it, not floating
    let low = Infinity, lowName = "";
    for (const [name, p] of f.pos) if (p.y < low) (low = p.y), (lowName = name);
    if (low < LIM.floor) note("floor", LIM.floor - low, t, `${lowName} ${(-low * 100).toFixed(1)} cm under the floor`);
    if (low > LIM.float) note("float", low - LIM.float, t, `lowest bone (${lowName}) ${(low * 100).toFixed(1)} cm above the floor (floating)`);
    // pops
    if (prev) {
      for (const name of f.mat.keys()) {
        const a = f.turn(name, prev);
        if (a > LIM.pop) note(`pop:${name}`, a - LIM.pop, t, `${name} turned ${a.toFixed(0)}° in one frame (a snap)`);
      }
    }
    if (prev && prev2 && t > 0.1) {
      for (const name of f.mat.keys()) {
        // (blinks are quick by nature: the lids and eyes are left out)
        if (/^(bicep|delt|knee|lid|eye)_?/.test(name)) continue;
        const a = f.jolt(name, prev, prev2);
        if (a > LIM.jerk) note(`jerk:${name}`, a - LIM.jerk, t, `${name} jolted ${a.toFixed(1)}° off its path in one frame (not smooth)`);
        const key = `${m.spec.glb}:${anim.id}`;
        const js = jerkStats.get(key);
        if (!js || a > js.v) jerkStats.set(key, { v: a, bone: name, t });
      }
    }
    prev2 = prev;
    prev = f;
    if (anim.ended?.(m) && i > 30) break;
  }
  expect(ran).toBeGreaterThan(10);
  return [...worst.values()].map((w) => `${w.what} at ${w.t.toFixed(2)} s`);
}

/** How long to play each animation: one-offs to their end, loops long enough to show their cycle and habits. */
export function lengthOf(a: Anim): number {
  if (a.id === "dandavat") return 8.6;
  if (/^sit[A-Z]|squatSmoker/.test(a.id)) return 45; // several seated habits
  if (a.group.startsWith("Warm-ups")) return a.id === "meditate" ? 8 : 16;
  if (a.speed) return 4;
  return 7;
}

export const arjun = MODELS.find((x) => x.id === "arjun")!;
/** The other bodies get the core moves (each body's hands and proportions differ). */
export const CORE = new Set(["stand", "walk", "run", "pranam", "dandavat", "sit", "bench", "squat", "talk", "wave"]);
export const others = MODELS.filter((x) => x.id !== "arjun" && x.spec().glb && existsSync(`public/assets/characters/${x.spec().glb}.glb`));

export function suite(model: (typeof MODELS)[number], anims: Anim[]) {
  describe(`${model.label}: every bone`, () => {
    let m: PersonModel, bones: Bones, hs: Hinge[];
    beforeAll(async () => {
      ({ m, bones } = await person(model.spec()));
      hs = hinges(bones);
    }, 60000);
    afterAll(() => m.root.dispose());

    it("has hands, fingers, thumbs and legs to measure", () => {
      for (const b of ["pelvis", "spine_01", "head", "upperarm_l", "lowerarm_r", "hand_l", "index_03_r", "thumb_03_l", "thigh_r", "calf_l", "foot_r"])
        expect(bones.has(b), b).toBe(true);
      expect(hs.length).toBeGreaterThanOrEqual(2 * (2 + 12 + 2));
    });

    it("bends elbows and knees the human way, fingers toward the palm", () => {
      expect(calibrate(m, bones, hs)).toEqual([]);
    });

    for (const a of anims) {
      it(`${a.label} (${a.id})`, () => {
        if (!hs[0].axis) calibrate(m, bones, hs);
        expect(check(m, bones, hs, a, lengthOf(a))).toEqual([]);
      }, 60000);
    }
  });
}

