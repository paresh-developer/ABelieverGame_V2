import { Matrix, PhysicsRaycastResult, Quaternion, Vector3, type AbstractMesh, type PhysicsEngineV2, type TransformNode } from "@babylonjs/core";
import { GROUP } from "../core/helpers";

/**
 * The body as solid parts (the user: "it can't go beyond the real world human body, and this body should react
 * on other body part touches it"). After the joints are posed, each arm's hand, forearm and elbow are tested against
 * the torso, the head (a ball) and both thighs (tubes narrowing to the knee); where one has sunk in, the arm swings at
 * the shoulder until it rests on the surface. The push comes on at once and lets go over a fraction of a second, so
 * an arm settles against the body with some weight instead of snapping.
 *
 * The torso is measured in bands up the spine (chest, belly and waist each have their own depth in front, behind and
 * to the side), all from the person's own mesh, cloth included: a hand rests on the kurta, not inside it. The parts
 * are sized from the inner side of the skin, so a pose that already rests a hand on the body (pranam at the chest,
 * chin mudra on the knees, elbows on the knees in a squat) stays as it was tuned: only clear sinking is pushed out.
 *
 * Then the limbs against each other and the world: a forearm or hand that passes into the other arm's (folded arms,
 * hands crossing) and a knee, shin or ankle that passes into the other leg (crossed legs, a stumble) are parted, half
 * each, swinging at the shoulder or the hip; and a hand or elbow that would go into a wall, a stall, a car or the
 * ground (a physics ray from the shoulder) stops on its surface.
 */
export interface ContactRig {
  hips: TransformNode;
  spine: TransformNode;
  head: TransformNode;
  shL: TransformNode;
  elL: TransformNode;
  palmL: TransformNode;
  shR: TransformNode;
  elR: TransformNode;
  palmR: TransformNode;
  thL: TransformNode;
  knL: TransformNode;
  thR: TransformNode;
  knR: TransformNode;
  anL?: TransformNode;
  anR?: TransformNode;
}

/** How many bands the torso is measured in, from ty0 to ty1 up the spine. */
const BANDS = 5;

/** Part sizes, metres (scaled with the person). */
export interface BodySizes {
  /** torso, in the spine's frame: from/to height, and per band the depth in front, behind and the half width */
  ty0: number;
  ty1: number;
  front: number[];
  back: number[];
  side: number[];
  /** head ball: radius and centre height above the head joint (the neck) */
  hr: number;
  hc: number;
  /** thigh radius at the hip end and at the knee */
  thigh0: number;
  thigh1: number;
  upper: number;
  fore: number;
  hand: number;
  /** calf radius (the shin) */
  calf?: number;
}

/** sunk deeper than this before the arm is pushed out */
const TOL = 0.004;
// (a part is pushed out to the tolerance itself, not past it: as a pose drifts across it (a breath, a lean) the push grows
// from nothing. Pushed 2 mm clear, a resting hand jumped 2 mm the moment its sinking crossed the line.)
/** how fast a push lets go once nothing presses (per second) */
const RELEASE = 7;

/** how far a rotation turns (rad) */
const angleOf = (q: Quaternion) => 2 * Math.acos(Math.min(1, Math.abs(q.w)));
const PROBES = ["hand", "forearm (wrist end)", "forearm (elbow end)", "elbow"];
const tmpV = new Vector3();
const tmpC = new Vector3();

/** The closest point of segment a-b to p (into `out`); returns how far along it is (0..1). */
function closestOnSeg(p: Vector3, a: Vector3, b: Vector3, out: Vector3) {
  const ab = b.subtract(a);
  const t = Math.max(0, Math.min(1, Vector3.Dot(p.subtract(a), ab) / Math.max(1e-9, ab.lengthSquared())));
  out.copyFrom(a).addInPlace(ab.scaleInPlace(t));
  return t;
}

const pos = (n: TransformNode) => n.getAbsolutePosition();

/** A value of a band profile at height y (linear between band centres). */
function band(arr: number[], y: number, y0: number, y1: number) {
  const f = Math.max(0, Math.min(arr.length - 1, ((y - y0) / Math.max(1e-6, y1 - y0)) * arr.length - 0.5));
  const i = Math.min(arr.length - 2, Math.floor(f));
  return arr[i] + (arr[i + 1] - arr[i]) * (f - i);
}

export class BodyContact {
  /** off: the old see-through behaviour (studio comparison) */
  static enabled = true;
  /** per arm (left, right): the correction on the shoulder's local rotation as shown (see settle()) */
  private corr = [Quaternion.Identity(), Quaternion.Identity()];
  /** per arm: the correction this frame's pose needs, found afresh every frame from the pose as given */
  private found = [Quaternion.Identity(), Quaternion.Identity()];
  /** the hands were close enough last frame to count as joined */
  private wasJoined = false;
  /** per arm: the shoulder's local rotation as the pose gave it this frame, before any push */
  private given = [new Quaternion(), new Quaternion()];
  private raw = new Quaternion();
  private q = new Quaternion();
  /** pushes made (each one an arm moved out of a part), for the studio */
  pushes = 0;
  /** the last push: which arm, against what, how deep (studio) */
  last = "";
  /** where the middle of each palm is in its forearm's frame (from the skin last frame: the wrist bend moves the hand
   *  well off the forearm's line, as in pranam or chin mudra); null: on the forearm's line (the stand-ins) */
  readonly hand: (Vector3 | null)[] = [null, null];

  constructor(private rig: ContactRig, public sizes: BodySizes) {}

  /** Sizes for a body of scale `s` (the stand-ins, and the bounds for measured ones). */
  static defaults(s: number, female: boolean, build = 1, torsoLen = 0.45 * s): BodySizes {
    const w = (female ? 0.13 : 0.14) * s * build, d = (female ? 0.09 : 0.095) * s * build;
    return {
      ty0: 0.02 * s, ty1: torsoLen - 0.02,
      front: Array(BANDS).fill(d), back: Array(BANDS).fill(d), side: Array(BANDS).fill(w),
      hr: 0.095 * s, hc: 0.1 * s,
      thigh0: 0.075 * s * build, thigh1: 0.05 * s * build,
      upper: 0.042 * s, fore: 0.032 * s, hand: 0.02 * s, calf: 0.045 * s * build,
    };
  }

  /**
   * Measure the parts from the skinned mesh (its skeleton prepared for the joints as they stand now): each vertex
   * goes by the bone that moves it most. Results stay within human bounds of the defaults (a wide skirt is not a
   * thigh). The torso and forearm are taken at the outside of the clothes (high percentiles: an arm rests on the
   * shirt and doesn't sink into it, as in the user's corrected frames); the thighs lower, as a skirt is not a thigh.
   */
  measure(meshes: AbstractMesh[], d: BodySizes) {
    const r = this.rig;
    for (const n of [r.hips, r.spine, r.head, r.shL, r.elL, r.palmL, r.thL, r.knL, r.anL]) n?.computeWorldMatrix(true);
    const spineInv = r.spine.getWorldMatrix().clone().invert();
    const B = () => Array.from({ length: BANDS }, () => [] as number[]);
    const front = B(), back = B(), side = B();
    const thigh0: number[] = [], thigh1: number[] = [], upper: number[] = [], fore: number[] = [], head: number[] = [], calf: number[] = [];
    const headC = Vector3.TransformCoordinates(new Vector3(0, d.hc, 0), r.head.getWorldMatrix());
    const P = new Vector3(), L = new Vector3(), C = new Vector3();
    for (const m of meshes) {
      if (!m.skeleton) continue;
      const data = m.getPositionData(true, true);
      const idx = m.getVerticesData("matricesIndices"), w = m.getVerticesData("matricesWeights");
      if (!data || !idx || !w) continue;
      const bones = m.skeleton.bones;
      const wm = m.getWorldMatrix();
      for (let v = 0; v < data.length / 3; v++) {
        let bi = 0, bw = -1;
        for (let k = 0; k < 4; k++) if (w[v * 4 + k] > bw) (bw = w[v * 4 + k]), (bi = idx[v * 4 + k]);
        const name = bones[bi]?.name ?? "";
        Vector3.TransformCoordinatesFromFloatsToRef(data[v * 3], data[v * 3 + 1], data[v * 3 + 2], wm, P);
        if (/spine|pelvis/.test(name)) {
          Vector3.TransformCoordinatesToRef(P, spineInv, L);
          if (L.y < d.ty0 || L.y > d.ty1) continue;
          const b = Math.min(BANDS - 1, Math.floor(((L.y - d.ty0) / (d.ty1 - d.ty0)) * BANDS));
          if (Math.abs(L.x) < 0.08) (L.z > 0 ? front : back)[b].push(Math.abs(L.z));
          if (Math.abs(L.z) < 0.06) side[b].push(Math.abs(L.x));
        } else if (/^thigh_l/.test(name)) {
          const t = closestOnSeg(P, pos(r.thL), pos(r.knL), C);
          const dist = P.subtract(C).length();
          if (t < 0.35) thigh0.push(dist);
          else if (t > 0.7) thigh1.push(dist);
        } else if (/^calf_l/.test(name) && r.anL) {
          const t = closestOnSeg(P, pos(r.knL), pos(r.anL), C);
          if (t > 0.2 && t < 0.8) calf.push(P.subtract(C).length());
        } else if (/^upperarm_l/.test(name)) {
          closestOnSeg(P, pos(r.shL), pos(r.elL), C);
          upper.push(P.subtract(C).length());
        } else if (/^lowerarm_l/.test(name)) {
          closestOnSeg(P, pos(r.elL), pos(r.palmL), C);
          fore.push(P.subtract(C).length());
        } else if (/^head/.test(name)) head.push(P.subtract(headC).length());
      }
    }
    const pct = (a: number[], q: number, def: number) => (a.length < 3 ? def : a.sort((x, y) => x - y)[Math.floor(a.length * q)]);
    const within = (v: number, def: number, lo: number, hi: number) => Math.max(def * lo, Math.min(def * hi, v));
    // (a band with nothing measured takes its neighbour's)
    const bands = (a: number[][], def: number[]) => {
      const v = a.map((x) => (x.length < 3 ? NaN : pct(x, 0.8, 0)));
      for (let i = 0; i < v.length; i++) if (isNaN(v[i])) v[i] = v.find((x) => !isNaN(x)) ?? def[i];
      return v.map((x, i) => within(x, def[i], 0.6, 1.8));
    };
    this.sizes = {
      ...d,
      front: bands(front, d.front),
      back: bands(back, d.back),
      side: bands(side, d.side),
      thigh0: within(pct(thigh0, 0.35, d.thigh0), d.thigh0, 0.75, 1.5),
      thigh1: within(pct(thigh1, 0.35, d.thigh1), d.thigh1, 0.75, 1.5),
      upper: within(pct(upper, 0.35, d.upper), d.upper, 0.75, 1.4),
      fore: within(pct(fore, 0.6, d.fore), d.fore, 0.75, 1.4),
      hr: within(pct(head, 0.4, d.hr), d.hr, 0.85, 1.25),
      calf: within(pct(calf, 0.35, d.calf ?? 0.045), d.calf ?? 0.045, 0.7, 1.5),
    };
    return this.sizes;
  }

  // this frame's body, computed once (the arms don't move it)
  private spineW = new Matrix();
  private spineInv = new Matrix();
  private headC = new Vector3();
  private thA = [new Vector3(), new Vector3()];
  private thB = [new Vector3(), new Vector3()];
  private L = new Vector3();
  private d = new Vector3();
  private probe = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  private n = new Vector3();
  private bestN = new Vector3();
  private at = new Vector3();
  private mR = new Matrix();
  private mT = new Matrix();
  private mW = new Matrix();
  private mP = new Matrix();
  private sc = new Vector3();
  private tr = new Vector3();
  private lq = new Quaternion();
  private inv = new Quaternion();
  private what = "";

  /** How far the ball (`p`, radius `rad`) has sunk into the torso, the head or a thigh; the way out into `out`. */
  private sink(p: Vector3, rad: number, out: Vector3): number {
    const S = this.sizes;
    let best = 0;
    // torso: in the spine's own frame; its cross-section an oval (front and back depths differ), squeezed round
    const L = Vector3.TransformCoordinatesToRef(p, this.spineInv, this.L);
    const y = Math.max(S.ty0, Math.min(S.ty1, L.y));
    const rz = band(L.z >= 0 ? S.front : S.back, y, S.ty0, S.ty1);
    const k = rz / band(S.side, y, S.ty0, S.ty1);
    const dx = L.x * k, dy = L.y - y, dz = L.z;
    const dist = Math.hypot(dx, dy, dz);
    const dep = rz + rad - dist;
    if (dep > best && dist > 1e-6) {
      best = dep;
      this.what = "torso";
      tmpV.set((dx / dist) * k, dy / dist, dz / dist);
      Vector3.TransformNormalToRef(tmpV, this.spineW, out);
      out.normalize();
    }
    // head
    p.subtractToRef(this.headC, this.d);
    let len = this.d.length();
    const hd = S.hr + rad - len;
    if (hd > best && len > 1e-6) (best = hd), (this.what = "head"), out.copyFrom(this.d).scaleInPlace(1 / len);
    // thighs, narrowing to the knee
    for (let i = 0; i < 2; i++) {
      const t = closestOnSeg(p, this.thA[i], this.thB[i], tmpC);
      p.subtractToRef(tmpC, this.d);
      len = this.d.length();
      const td = S.thigh0 + (S.thigh1 - S.thigh0) * t + rad - len;
      if (td > best && len > 1e-6) (best = td), (this.what = i ? "right thigh" : "left thigh"), out.copyFrom(this.d).scaleInPlace(1 / len);
    }
    return best;
  }

  /** Push the arms out of the body (call after the joints are set; the skin follows afterwards). */
  solve(dt: number) {
    const r = this.rig, S = this.sizes;
    r.hips.computeWorldMatrix(true);
    this.spineW.copyFrom(r.spine.computeWorldMatrix(true));
    this.spineW.invertToRef(this.spineInv);
    Vector3.TransformCoordinatesToRef(tmpV.set(0, S.hc, 0), r.head.computeWorldMatrix(true), this.headC);
    for (let i = 0; i < 2; i++) {
      this.thA[i].copyFrom((i ? r.thR : r.thL).computeWorldMatrix(true).getTranslation());
      this.thB[i].copyFrom((i ? r.knR : r.knL).computeWorldMatrix(true).getTranslation());
    }
    for (const n of [r.shL, r.elL, r.palmL, r.shR, r.elR, r.palmR]) n.computeWorldMatrix(true);
    // palms pressed together (pranam, the dandavat's namaste) tie the two arms into one: swinging either
    // at its shoulder parts the hands (seen in the studio), so a joined pose is left as it was made (in pranam the
    // elbows rest against the ribs)
    const handAt = (i: number, out: Vector3) => {
      const hl = this.hand[i];
      const el = i ? r.elR : r.elL;
      return hl ? Vector3.TransformCoordinatesToRef(hl, el.getWorldMatrix(), out) : out.copyFrom(pos(i ? r.palmR : r.palmL));
    };
    // (a pose that joins the hands says so from its start: judged only by the hands' distance, the arms were pushed
    // apart all the way in, let go within 7 cm, pushed again: the pranam stuttered and the palms never met)
    // (and once joined they stay so until 10 cm apart: Arjun's namaste in the puja held the palms 6-7 cm apart, and every
    // push moved them a centimetre across the line and back, the arms shaking)
    const near = Vector3.DistanceSquared(handAt(0, this.probe[0]), handAt(1, this.probe[1])) < (this.wasJoined ? 0.1 * 0.1 : 0.07 * 0.07);
    this.wasJoined = near;
    const joined = this.hold || near;
    const ease = Math.exp(-RELEASE * Math.max(0, dt));
    // every frame the arms are pushed out afresh from the pose as given; settle() then weighs that against last frame
    for (let side = 0; side < 2; side++) {
      const sh = side ? r.shR : r.shL, el = side ? r.elR : r.elL, palm = side ? r.palmR : r.palmL;
      const corr = this.found[side].set(0, 0, 0, 1);
      this.getLocal(sh, this.raw);
      this.given[side].copyFrom(this.raw);
      for (let iter = 0; iter < 3 && !joined; iter++) {
        if (iter > 0) {
          sh.computeWorldMatrix(true);
          el.computeWorldMatrix(true);
          palm.computeWorldMatrix(true);
        }
        const S0 = pos(sh), E = pos(el), W = pos(palm);
        // the hand, two points down the forearm and the elbow
        const P = this.probe;
        handAt(side, P[0]);
        Vector3.LerpToRef(E, W, 0.62, P[1]);
        Vector3.LerpToRef(E, W, 0.3, P[2]);
        P[3].copyFrom(E);
        let deep = 0, which = -1, what = "";
        for (let i = 0; i < 4; i++) {
          const d = this.sink(P[i], i ? S.fore : S.hand, this.n);
          if (d > deep) (deep = d), (which = i), (what = this.what), this.bestN.copyFrom(this.n);
        }
        if (which < 0 || deep <= TOL) break;
        // swing the arm at the shoulder so that point comes out to the surface
        if (!this.swing(sh, S0, P[which], this.bestN, deep - TOL, this.raw, corr)) break;
        this.last = `${side ? "right" : "left"} ${PROBES[which]} on the ${what} (${Math.round(deep * 1000)} mm)`;
      }
    }
    // the arms against each other, then against the body again (parting them may have put an elbow in the ribs)
    if (!joined) {
      for (let round = 0; round < 2; round++) {
        if (!this.armsApart(handAt) && round) break;
        this.bodyAgain(handAt);
      }
    }
    this.legsApart(ease);
    // (not in a pose made against the floor and the hands: the dandavat's hands on the ground would bend the elbows)
    if (!this.hold) this.touchWorld();
    this.settle(this.corr, this.found, this.given, [r.shL, r.shR], ease);
  }

  /**
   * The push each limb needed this frame (`found`, from the pose as given), against the push shown last frame
   * (`shown`): more is taken at once (a limb never shows inside the body), less eases out at RELEASE (a limb leaving
   * the body glides back to its pose). A pose standing still needs the same push every frame and stands still.
   * (The push shown used to be let go a little every frame and pushed again whenever that had put the limb back in:
   * a forearm resting on the side or a thigh sank 4 mm and jumped back out every few frames, the hand shaking by 1-2
   * cm in a pose that stood still, Arjun's beside Pandit-ji in the puja most of all.)
   */
  private settle(shown: Quaternion[], found: Quaternion[], given: Quaternion[], nodes: TransformNode[], ease: number) {
    const r = this.rig;
    for (let side = 0; side < 2; side++) {
      const was = shown[side], now = found[side];
      if (angleOf(now) >= angleOf(was) - 1e-4) {
        was.copyFrom(now);
        continue;
      }
      Quaternion.SlerpToRef(now, was, ease, was);
      if (Math.abs(was.w) > 0.9999995) was.set(0, 0, 0, 1);
      was.multiplyToRef(given[side], this.lq);
      this.setLocal(nodes[side], this.lq);
      this.refresh(nodes[side], side ? r.elR : r.elL, side ? r.palmR : r.palmL);
    }
  }

  /** Swing `node` about its pivot `S0` so that the point `p` moves `by` along `dir`; the change is kept in `corr` as a
   *  push on the pose as given (`raw`: the node's own rotation before any push). False when it can't. */
  private swing(node: TransformNode, S0: Vector3, p: Vector3, dir: Vector3, by: number, raw: Quaternion, corr: Quaternion) {
    const at = this.at.copyFrom(p);
    const from = at.subtract(S0);
    const to = at.addInPlace(tmpV.copyFrom(dir).scaleInPlace(by)).subtractInPlace(S0);
    if (from.length() < 0.05) return false;
    Quaternion.FromUnitVectorsToRef(from.normalize(), to.normalize(), this.q);
    this.q.toRotationMatrix(this.mR);
    Matrix.TranslationToRef(-S0.x, -S0.y, -S0.z, this.mT);
    node.getWorldMatrix().multiplyToRef(this.mT, this.mW);
    this.mW.multiplyToRef(this.mR, this.mT);
    Matrix.TranslationToRef(S0.x, S0.y, S0.z, this.mR);
    this.mT.multiplyToRef(this.mR, this.mW);
    (node.parent as TransformNode).getWorldMatrix().invertToRef(this.mP);
    this.mW.multiplyToRef(this.mP, this.mT);
    this.mT.decompose(this.sc, this.lq, this.tr);
    this.setLocal(node, this.lq);
    Quaternion.InverseToRef(raw, this.inv);
    this.lq.multiplyToRef(this.inv, corr);
    node.computeWorldMatrix(true);
    this.pushes++;
    return true;
  }

  /** The arms against the torso, head and thighs once more, on top of the pushes made so far. */
  private bodyAgain(handAt: (i: number, out: Vector3) => Vector3) {
    const r = this.rig, S = this.sizes;
    const P = this.probe;
    for (let side = 0; side < 2; side++) {
      const sh = side ? r.shR : r.shL, el = side ? r.elR : r.elL, palm = side ? r.palmR : r.palmL;
      this.refresh(sh, el, palm);
      const E = pos(el), W = pos(palm);
      handAt(side, P[0]);
      Vector3.LerpToRef(E, W, 0.62, P[1]);
      Vector3.LerpToRef(E, W, 0.3, P[2]);
      P[3].copyFrom(E);
      let deep = 0, which = -1;
      for (let i = 0; i < 4; i++) {
        const d = this.sink(P[i], i ? S.fore : S.hand, this.n);
        if (d > deep) (deep = d), (which = i), this.bestN.copyFrom(this.n);
      }
      if (which >= 0 && deep > TOL) this.push(sh, P[which], this.bestN, deep - TOL, this.found[side]);
    }
  }

  private prevQ = new Quaternion();
  private curQ = new Quaternion();
  /** A further push on a limb already posed (and perhaps pushed): swung at its own pivot, the push added to `corr`. */
  private push(node: TransformNode, p: Vector3, dir: Vector3, by: number, corr: Quaternion) {
    this.prevQ.copyFrom(corr);
    this.getLocal(node, this.curQ);
    // (swing() keeps the change from the current rotation, this push alone; the earlier ones ride under it)
    if (!this.swing(node, pos(node).clone(), p, dir, by, this.curQ, corr)) return false;
    corr.multiplyToRef(this.prevQ, this.q);
    corr.copyFrom(this.q);
    return true;
  }

  /** How far ball `p` (radius `rad`) is into the capsule a-b (radius ra at a, rb at b); the way out into `out`. */
  private intoCapsule(p: Vector3, rad: number, a: Vector3, b: Vector3, ra: number, rb: number, out: Vector3) {
    const t = closestOnSeg(p, a, b, tmpC);
    p.subtractToRef(tmpC, out);
    const len = out.length();
    if (len < 1e-6) return 0;
    out.scaleInPlace(1 / len);
    return ra + (rb - ra) * t + rad - len;
  }

  private refresh(...ns: (TransformNode | undefined)[]) {
    for (const n of ns) n?.computeWorldMatrix(true);
  }

  /** One arm's hand and forearm out of the other's (folded arms, crossed hands). Arms that cross lie one over the
   *  other: the one further out in front at the crossing moves out, the inner one stays resting on the body. */
  private armsApart(handAt: (i: number, out: Vector3) => Vector3): boolean {
    const r = this.rig, S = this.sizes;
    const P = this.ap;
    let moved = false;
    for (let iter = 0; iter < 4; iter++) {
      this.refresh(r.shL, r.elL, r.palmL, r.shR, r.elR, r.palmR);
      // the deepest point of the left arm in the right's, and where each is at that point
      const lE = pos(r.elL), rE = pos(r.elR);
      const lH = handAt(0, this.hA), rH = handAt(1, this.hB);
      let deep = 0, which = -1;
      for (let i = 0; i < 5; i++) {
        Vector3.LerpToRef(lE, lH, 1 - i * 0.24, P[i]);
        const d = this.intoCapsule(P[i], i ? S.fore : S.hand, rE, rH, S.fore, S.hand, this.n);
        if (d > deep) (deep = d), (which = i), this.bestN.copyFrom(this.n);
      }
      if (which < 0 || deep <= TOL) break;
      // in front: further along the body's forward axis (the spine frame's z)
      const fwd = Vector3.TransformNormalToRef(tmpV.set(0, 0, 1), this.spineW, this.fw).normalize();
      const pL = P[which];
      closestOnSeg(pL, rE, rH, this.at);
      const leftOut = Vector3.Dot(pL, fwd) >= Vector3.Dot(this.at, fwd);
      // the outer arm is pushed away from the other, with the body's forward always in its way out
      const n = this.bestN; // from the right arm to the left
      if (!leftOut) n.scaleInPlace(-1);
      if (Vector3.Dot(n, fwd) < 0.3) n.addInPlace(fwd.scale(0.3 - Vector3.Dot(n, fwd))).normalize();
      const side = leftOut ? 0 : 1;
      const p = leftOut ? pL : this.at.clone();
      if (!this.push(side ? r.shR : r.shL, p, n, deep - TOL, this.found[side])) break;
      this.refresh(side ? r.elR : r.elL, side ? r.palmR : r.palmL);
      moved = true;
      this.last = `${side ? "right" : "left"} forearm over the other arm (${Math.round(deep * 1000)} mm)`;
    }
    return moved;
  }
  private fw = new Vector3();
  private hA = new Vector3();
  private hB = new Vector3();
  private ap = [new Vector3(), new Vector3(), new Vector3(), new Vector3(), new Vector3()];

  /** legs against each other (off while sitting cross-legged: that pose's legs are folded on each other by hand, and
   *  the user confirmed it as it is) */
  legs = true;
  /** per leg: the push on the hip's rotation as shown, and as this frame's pose needs it (as the arms') */
  private legCorr = [Quaternion.Identity(), Quaternion.Identity()];
  private legFound = [Quaternion.Identity(), Quaternion.Identity()];
  private legRaw = [new Quaternion(), new Quaternion()];
  private lp = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];

  /** Knee, shin and ankle out of the other leg's thigh and calf, half each, swung at the hip. Legs folded on purpose
   *  rest on each other (cross-legged), so only a clear sinking (a centimetre) is pushed. */
  private legsApart(ease: number) {
    const r = this.rig, S = this.sizes;
    if (!r.anL || !r.anR) return;
    const calf = S.calf ?? 0.045;
    const LTOL = 0.01;
    for (let side = 0; side < 2; side++) {
      this.legFound[side].set(0, 0, 0, 1);
      this.getLocal(side ? r.thR : r.thL, this.legRaw[side]);
    }
    // the deepest point of either leg in the other; the leg on top there lifts off (a folded leg rests on the one
    // beneath, which stays on the ground)
    const P = this.lp, up = Vector3.UpReadOnly;
    for (let iter = 0; iter < 3 && this.legs; iter++) {
      this.refresh(r.thL, r.knL, r.anL, r.thR, r.knR, r.anR);
      let deep = 0, which = -1, leg = 0;
      for (let side = 0; side < 2; side++) {
        const th = side ? r.thR : r.thL, kn = side ? r.knR : r.knL, an = side ? r.anR : r.anL;
        const oT = pos(side ? r.thL : r.thR), oK = pos(side ? r.knL : r.knR), oA = pos(side ? r.anL : r.anR);
        const pts = [pos(kn), Vector3.Lerp(pos(kn), pos(an), 0.5), pos(an), Vector3.Lerp(pos(th), pos(kn), 0.6)];
        for (let i = 0; i < 4; i++) {
          const rad = i === 3 ? S.thigh1 : i === 2 ? calf * 0.7 : calf;
          for (const [a, b, ra, rb] of [[oK, oA, calf, calf * 0.7], [oT, oK, S.thigh0, S.thigh1]] as const) {
            const d = this.intoCapsule(pts[i], rad, a, b, ra, rb, this.n);
            if (d > deep) (deep = d), (which = i), (leg = side), this.bestN.copyFrom(this.n), P[0].copyFrom(pts[i]), P[1].copyFrom(tmpC);
          }
        }
      }
      if (which < 0 || deep <= LTOL) break;
      // P[0] on `leg`, P[1] the nearest point of the other: the higher one moves, upward-ish
      const n = this.bestN; // from the other leg to `leg`
      let side = leg;
      let p = P[0];
      if (P[1].y > P[0].y + 0.01) {
        side = 1 - leg;
        p = P[1];
        n.scaleInPlace(-1);
      }
      if (n.y < 0) n.y = 0;
      if (n.lengthSquared() < 1e-6) n.copyFrom(up);
      n.normalize();
      const th = side ? r.thR : r.thL;
      if (!this.push(th, p, n, deep - LTOL, this.legFound[side])) break;
      this.last = `${side ? "right" : "left"} leg over the other (${Math.round(deep * 1000)} mm)`;
    }
    this.settle(this.legCorr, this.legFound, this.legRaw, [r.thL, r.thR], ease);
  }

  /** the world's solid things a hand stops at (not people: they are pushed by the physics) */
  static engine: PhysicsEngineV2 | null = null;
  /** test the world this frame (close to the camera only: four rays a person) */
  world = true;
  /** the pose joins the hands (pranam, dandavat, clapping): the arms are left as it makes them */
  hold = false;
  private ray = new PhysicsRaycastResult();
  private rayTo = new Vector3();
  /** Hands and elbows stop at walls, stalls, cars and the ground: a ray from the shoulder through each, a hand's
   *  breadth beyond; where it meets something nearer, the arm swings back until the part rests on the surface. */
  private touchWorld() {
    const eng = BodyContact.engine;
    if (!eng || !this.world) return;
    const r = this.rig, S = this.sizes;
    for (let side = 0; side < 2; side++) {
      const sh = side ? r.shR : r.shL, el = side ? r.elR : r.elL, palm = side ? r.palmR : r.palmL;
      this.refresh(sh, el, palm);
      const S0 = pos(sh).clone();
      for (const [part, rad] of [[palm, S.hand], [el, S.fore]] as const) {
        const p = pos(part);
        const dir = p.subtract(S0);
        const len = dir.length();
        if (len < 0.05) continue;
        dir.scaleInPlace(1 / len);
        S0.addToRef(dir.scale(len + rad), this.rayTo);
        eng.raycastToRef(S0, this.rayTo, this.ray, { collideWith: GROUP.STATIC | GROUP.PROP | GROUP.CAR | GROUP.TRAFFIC });
        if (!this.ray.hasHit) continue;
        const n = this.ray.hitNormalWorld;
        // the part's centre should sit a radius off the surface: how far past that it is, along the normal
        const deep = Vector3.Dot(this.ray.hitPointWorld.subtract(p), n) + rad;
        if (deep <= TOL || Vector3.Dot(n, dir) > 0) continue;
        // where it should be; pointing into the surface an arm can't get there by turning at the shoulder: the elbow
        // bends first, just enough to shorten the reach, then the arm turns to put the part on the surface
        const T = p.add(n.scale(deep - TOL));
        if (part === palm) {
          const E = pos(el), a = Vector3.Distance(S0, E), b = Vector3.Distance(E, p);
          const dT = Math.max(Math.abs(a - b) + 0.02, Math.min(a + b - 0.001, Vector3.Distance(S0, T)));
          const phi0 = Math.acos(Math.max(-1, Math.min(1, Vector3.Dot(S0.subtract(E).normalize(), p.subtract(E).normalize()))));
          const phi = Math.acos(Math.max(-1, Math.min(1, (a * a + b * b - dT * dT) / (2 * a * b))));
          if (phi < phi0 - 0.01) {
            el.rotation.x -= phi0 - phi; // (the elbow flexes about its own x, toward negative)
            this.refresh(el, palm);
          }
        }
        const p2 = pos(part);
        const to = T.subtract(p2);
        const by = to.length();
        if (by < 1e-4 || !this.push(sh, p2, to.scaleInPlace(1 / by), by, this.found[side])) continue;
        this.refresh(el, palm);
        this.last = `${side ? "right" : "left"} ${part === palm ? "hand" : "elbow"} on a surface (${Math.round(deep * 1000)} mm)`;
        break;
      }
    }
  }

  /** A node's local rotation, whichever way it is kept: the thighs by quaternion (PersonModel.thigh(): their turn
   *  about their own line), the rest by Euler angles. (The thighs' Euler angles, read and written here, were never
   *  used: the legs were pushed apart without effect.) */
  private getLocal(n: TransformNode, out: Quaternion) {
    if (n.rotationQuaternion) return out.copyFrom(n.rotationQuaternion);
    return Quaternion.FromEulerVectorToRef(n.rotation, out);
  }

  private setLocal(n: TransformNode, q: Quaternion) {
    if (n.rotationQuaternion) n.rotationQuaternion.copyFrom(q);
    else q.toEulerAnglesToRef(n.rotation);
  }
}
