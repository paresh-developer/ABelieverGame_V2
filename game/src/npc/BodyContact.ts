import { Matrix, Quaternion, Vector3, type AbstractMesh, type TransformNode } from "@babylonjs/core";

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
}

/** sunk deeper than this before the arm is pushed out */
const TOL = 0.004;
/** how fast a push lets go once nothing presses (per second) */
const RELEASE = 7;

const IDENT = Quaternion.Identity();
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
  /** per arm (left, right): the correction on the shoulder's local rotation, eased back to none */
  private corr = [Quaternion.Identity(), Quaternion.Identity()];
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
      upper: 0.042 * s, fore: 0.032 * s, hand: 0.02 * s,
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
    for (const n of [r.hips, r.spine, r.head, r.shL, r.elL, r.palmL, r.thL, r.knL]) n.computeWorldMatrix(true);
    const spineInv = r.spine.getWorldMatrix().clone().invert();
    const B = () => Array.from({ length: BANDS }, () => [] as number[]);
    const front = B(), back = B(), side = B();
    const thigh0: number[] = [], thigh1: number[] = [], upper: number[] = [], fore: number[] = [], head: number[] = [];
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
    // palms pressed together (pranam, the joined hands of the dandavat) tie the two arms into one: swinging either
    // at its shoulder parts the hands (seen in the studio), so a joined pose is left as it was made (in pranam the
    // elbows rest against the ribs)
    const handAt = (i: number, out: Vector3) => {
      const hl = this.hand[i];
      const el = i ? r.elR : r.elL;
      return hl ? Vector3.TransformCoordinatesToRef(hl, el.getWorldMatrix(), out) : out.copyFrom(pos(i ? r.palmR : r.palmL));
    };
    const joined = Vector3.DistanceSquared(handAt(0, this.probe[0]), handAt(1, this.probe[1])) < 0.07 * 0.07;
    const ease = Math.exp(-RELEASE * Math.max(0, dt));
    for (let side = 0; side < 2; side++) {
      const sh = side ? r.shR : r.shL, el = side ? r.elR : r.elL, palm = side ? r.palmR : r.palmL;
      const corr = this.corr[side];
      // the last push lets go a little, then rides on this frame's pose (nothing to do once it has let go)
      const pushed = Math.abs(corr.w) < 0.999999;
      if (pushed) {
        Quaternion.SlerpToRef(IDENT, corr, ease, corr);
        if (Math.abs(corr.w) > 0.9999995) corr.set(0, 0, 0, 1);
      }
      Quaternion.FromEulerVectorToRef(sh.rotation, this.raw);
      if (pushed) {
        corr.multiplyToRef(this.raw, this.lq);
        this.setLocal(sh, this.lq);
      }
      for (let iter = 0; iter < 3 && !joined; iter++) {
        if (pushed || iter > 0) {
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
        const at = this.at.copyFrom(P[which]);
        const from = at.subtract(S0);
        const to = at.addInPlace(this.bestN.scaleInPlace(deep - TOL * 0.5)).subtractInPlace(S0);
        if (from.length() < 0.05) break;
        Quaternion.FromUnitVectorsToRef(from.normalize(), to.normalize(), this.q);
        this.q.toRotationMatrix(this.mR);
        Matrix.TranslationToRef(-S0.x, -S0.y, -S0.z, this.mT);
        sh.getWorldMatrix().multiplyToRef(this.mT, this.mW);
        this.mW.multiplyToRef(this.mR, this.mT);
        Matrix.TranslationToRef(S0.x, S0.y, S0.z, this.mR);
        this.mT.multiplyToRef(this.mR, this.mW);
        (sh.parent as TransformNode).getWorldMatrix().invertToRef(this.mP);
        this.mW.multiplyToRef(this.mP, this.mT);
        this.mT.decompose(this.sc, this.lq, this.tr);
        this.setLocal(sh, this.lq);
        // kept as the push on the pose as given
        Quaternion.InverseToRef(this.raw, this.inv);
        this.lq.multiplyToRef(this.inv, corr);
        this.pushes++;
        this.last = `${side ? "right" : "left"} ${PROBES[which]} on the ${what} (${Math.round(deep * 1000)} mm)`;
      }
    }
  }

  private setLocal(n: TransformNode, q: Quaternion) {
    q.toEulerAnglesToRef(n.rotation);
  }
}
