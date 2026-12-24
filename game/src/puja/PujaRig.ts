import { Quaternion, Vector3 } from "@babylonjs/core";
import type { Joints, PersonModel } from "../npc/PersonModel";

/** Hand shapes for the puja (finger curl, thumb, spread, wrist turn/flex/deviation, index). */
export type HandShape = "relax" | "fist" | "pinch" | "cup" | "open" | "three" | "bell" | "flat" | "mrigi" | "tilak";

const SHAPES: Record<HandShape, { c: number; t: number; fs: number; wt: number; wf: number; wd: number; i: number; p?: number }> = {
  relax: { c: 0.3, t: 0.35, fs: -0.5, wt: 0, wf: 0.05, wd: 0, i: 0 },
  // round a lota's neck or a stick: a full grip, thumb over
  fist: { c: 0.88, t: 0.65, fs: -0.7, wt: 0.1, wf: 0, wd: 0, i: 0 },
  // a flower or a leaf between thumb and fingers
  pinch: { c: 0.5, t: 0.6, fs: -0.8, wt: 0.5, wf: 0.1, wd: 0, i: 0.05 },
  // the palm turned up, slightly hollow: water, akshat, flowers, the sankalpa
  cup: { c: 0.16, t: 0.22, fs: -0.75, wt: 1.45, wf: -0.1, wd: 0, i: 0 },
  // open and giving
  open: { c: -0.04, t: 0.1, fs: -0.75, wt: 0.9, wf: -0.1, wd: 0, i: 0 },
  // three fingers together and straight for the tripundra, palm toward the stone
  three: { c: 0.04, t: 0.55, fs: -0.95, wt: -0.2, wf: 0.25, wd: 0, i: 0 },
  // the ghanti's handle: a fist, the wrist ringing it
  bell: { c: 1, t: 0.15, fs: -1, wt: 0.2, wf: 0, wd: 0, i: 0 },
  // a plate on the flat palm
  flat: { c: 0.02, t: 0.15, fs: -0.8, wt: 1.5, wf: -0.25, wd: 0, i: 0 },
  // mrigi mudra, a havan's ahuti of samagri: the thumb's tip on the middle and ring fingers' (the pinch of samagri
  // between them), the index and little finger out, the palm turned up
  mrigi: { c: 0.62, t: 0.72, fs: -0.55, wt: 1.4, wf: 0.05, wd: 0, i: 0.85, p: 0.85 },
  // a tilak with the thumb: the thumb out straight, its pad carrying the kumkum, the fingers loosely curled
  tilak: { c: 0.78, t: 0.0, fs: -0.8, wt: 0.25, wf: 0.1, wd: 0, i: 0 },
};

/** How fast the wrist learns to steady a held vessel (per second), and which way each wrist bend turns it. */
const STEADY_GAIN = 6;
const STEADY_SIGN = { f: 1, d: 1, t: 1 };
const STEADY_SIGN_L = { f: -1, d: 1, t: -1 };

type ArmSol = { x: number; y: number; z: number; e: number };

/**
 * Drives one seated person's arms, hands, head and face for the puja through PersonModel.tune
 * (joint values applied on top of the sitting pose every frame; the model smooths toward them, so
 * every change eases in). Hands reach world points by a small solver that moves the model's real
 * shoulder and elbow and measures where the palm ends up: the reach is right for each body's own
 * arm lengths, Blender body or stand-in.
 */
export class PujaRig {
  private sol: [ArmSol, ArmSol] = [
    { x: -0.5, y: 0.1, z: -0.15, e: -1.0 },
    { x: -0.5, y: -0.1, z: 0.15, e: -1.0 },
  ];
  /**
   * Each reach of a frame starts from where the same reach (by its turn in the frame) ended the frame before: a
   * gesture blended over another reaches the same arm twice a frame, and with one solution for both, each began
   * from the other's and got only part of the way (the elbow's target flipped between 0 and -0.5 every frame).
   */
  private slots: [ArmSol[], ArmSol[]] = [[], []];
  private calls = [0, 0];
  private tune: Partial<Joints> = {};

  /** Wishes are worked out but never applied (a solo puja: Pandit-ji is not on the asana). */
  muted = false;

  constructor(readonly model: PersonModel) {}

  /** Start a new frame of joint wishes. */
  /** how far the hands are joined this frame: namaste()'s join, less whatever share of either arm a gesture took
   *  since (see commit()) */
  private joinK = 0;
  /** inside blend(k): the gesture's share of the arms */
  private gestK = 1;

  begin() {
    this.calls[0] = this.calls[1] = 0;
    this.joinK = 0;
    this.tune = {};
    this.steadied = [false, false];
    this.miss[0] = this.miss[1] = 0;
  }

  // the wrist's learned correction that keeps a held thing pointing where it should (steady), per hand
  private wc = [{ f: 0, d: 0, t: 0 }, { f: 0, d: 0, t: 0 }];
  private steadied = [false, false];
  private hb = new Quaternion();

  /**
   * Turn the wrist so that a thing held fast in the hand (a lota) points its up `cur` toward `want` (world): the
   * hand carries the vessel, so to keep it upright as the arm reaches, or to tip it to pour, the wrist bends (flexion
   * and deviation, learned a little each frame from how far off it is: right for every body's own hands). Call after
   * shape(); `dt` the frame time. A second pair (`cur2` toward `want2`) sets the hand's whole turn: a palm up with its
   * fingers toward the fire, say.
   */
  steady(side: 0 | 1, cur: Vector3, want: Vector3, dt: number, cur2?: Vector3, want2?: Vector3) {
    const B = this.model.skin?.handBasis(side, this.hb);
    if (!B) return;
    const X = Vector3.Right().rotateByQuaternionToRef(B, new Vector3());
    const Y = Vector3.Up().rotateByQuaternionToRef(B, new Vector3());
    const Z = Vector3.Forward().rotateByQuaternionToRef(B, new Vector3());
    const e = Vector3.Cross(cur, want); // the turn still wanted, as an axis scaled by its sine
    if (cur2 && want2) e.addInPlace(Vector3.Cross(cur2, want2));
    const c = this.wc[side];
    // (the left wrist's bends mirror the right's)
    const k = Math.min(1, dt * STEADY_GAIN), S = side ? STEADY_SIGN : STEADY_SIGN_L;
    c.f = Math.max(-1.3, Math.min(1.3, c.f + Vector3.Dot(e, X) * k * S.f));
    c.d = Math.max(-1.1, Math.min(1.1, c.d + Vector3.Dot(e, Z) * k * S.d));
    // (the forearm's twist turns it about the hand's own line, where the wrist cannot)
    c.t = Math.max(-1.2, Math.min(1.2, c.t + Vector3.Dot(e, Y) * k * S.t));
    this.steadied[side] = true;
    const t = this.tune;
    if (side) (t.wfR = (t.wfR ?? 0) + c.f), (t.wdR = (t.wdR ?? 0) + c.d), (t.wtR = (t.wtR ?? 0) + c.t);
    else (t.wfL = (t.wfL ?? 0) + c.f), (t.wdL = (t.wdL ?? 0) + c.d), (t.wtL = (t.wtL ?? 0) + c.t);
  }

  /** Apply this frame's wishes (empty = the plain sitting pose). */
  commit() {
    // a wrist no longer steadying anything lets its correction go
    for (const side of [0, 1]) if (!this.steadied[side]) (this.wc[side].f *= 0.9), (this.wc[side].d *= 0.9), (this.wc[side].t *= 0.9);
    if (this.muted) return;
    this.model.tune = Object.keys(this.tune).length ? this.tune : null;
    // palms joined: the body contact leaves the arms as made (the elbows rest on the ribs). (Judged by the hands'
    // distance alone, Arjun's namaste in the puja sat at the very edge of "joined": every push on an arm moved the
    // palm a centimetre across that line and back, the arms pushed out and let go every few frames, the hands shaking.)
    this.model.joinHold = this.joinK > 0.6;
  }

  release() {
    this.model.joinHold = false;
    this.model.tune = null;
    this.model.faceTune = null;
  }

  /**
   * Run `gesture` (reaches, shapes, set …) and keep `k` of what it asks over this frame's wishes so far: a gesture
   * fading in over another (the hands joined, say) and out again, instead of switching in one frame (the puja's
   * gestures once switched outright: a cupped hand into namaste turned the wrist 2 rad in a frame). Keys nothing set
   * before blend from where the joint is now.
   */
  blend(k: number, gesture: () => void) {
    if (k <= 0) return;
    if (k >= 1) return gesture();
    const before: Record<string, number | undefined> = { ...this.tune };
    this.gestK = k;
    gesture();
    this.gestK = 1;
    const j = this.model.joints as unknown as Record<string, number>;
    const t = this.tune as Record<string, number>;
    for (const key of Object.keys(t)) {
      const a = before[key] ?? j[key];
      if (a !== undefined) t[key] = a + (t[key] - a) * k;
    }
  }

  /** Turn the chest a little more (radians, + toward the right) on top of what look() turned it: after look(). */
  twist(extra: number) {
    this.tune.tw = Math.max(-0.45, Math.min(0.45, (this.tune.tw ?? 0) + extra));
  }

  /** Set joints directly (namaste, spine, head …). */
  set(j: Partial<Joints>) {
    Object.assign(this.tune, j);
  }

  /**
   * Put a hand's palm at a world point (side 0 left, 1 right); `out` swings the elbow out (radians). `soft`: a point
   * past the arm's reach is drawn in smoothly to just short of it, so the elbow never locks straight (reaching out for
   * something too far, then drawing back, a locked elbow bent all at once as the point came within reach: 0.8 rad in a
   * frame, seen at the havan).
   */
  reach(side: 0 | 1, target: Vector3, out = 0.18, soft = false) {
    this.joinK *= 1 - this.gestK;
    const s = this.solve(side, soft ? this.within(side, target) : target, out);
    if (side) Object.assign(this.tune, { sRx: s.x, sRy: s.y, sRz: s.z, eR: s.e, eRz: 0 });
    else Object.assign(this.tune, { sLx: s.x, sLy: s.y, sLz: s.z, eL: s.e, eLz: 0 });
  }

  shape(side: 0 | 1, h: HandShape, extra: Partial<{ c: number; t: number; fs: number; wt: number; wf: number; wd: number }> = {}) {
    const v = { ...SHAPES[h], ...extra };
    if (side) Object.assign(this.tune, { cR: v.c, tR: v.t, fsR: v.fs, wtR: v.wt, wfR: v.wf, wdR: v.wd, iR: v.i, pR: v.p ?? 0 });
    else Object.assign(this.tune, { cL: v.c, tL: v.t, fsL: v.fs, wtL: v.wt, wfL: v.wf, wdL: v.wd, iL: v.i, pL: v.p ?? 0 });
  }

  /** Hands pressed together at the heart (seated pranam). `join` 0..1 brings them together. */
  namaste(join = 1, lift = 0) {
    this.joinK = join;
    const apart = 1 - join;
    Object.assign(this.tune, {
      sLx: -0.128 - lift * 0.5, sLy: 0.437 - 0.3 * apart, sLz: 0.307, eL: -1.838 + lift * 0.25,
      sRx: -0.128 - lift * 0.5, sRy: -0.437 + 0.3 * apart, sRz: -0.307, eR: -1.838 + lift * 0.25,
      wtL: -0.596, wtR: -0.596, wfL: 0.113, wfR: 0.113, wdL: -0.886, wdR: -0.886,
      cL: 0.085 + 0.15 * apart, cR: 0.085 + 0.15 * apart, tL: 0.3 * apart, tR: 0.3 * apart,
      fsL: -1.6 + 1.2 * apart, fsR: -1.6 + 1.2 * apart, iL: 0, iR: 0, pL: 0, pR: 0,
    });
  }

  /** Turn the head to look at a world point (with a little of the chest). */
  look(at: Vector3, amount = 1) {
    const m = this.model;
    const head = m.rig().head;
    head.computeWorldMatrix(true);
    const hp = head.getAbsolutePosition();
    const d = at.subtract(hp);
    const yaw = m.root.rotation.y;
    const fwd = Math.atan2(d.x, d.z);
    let turn = fwd - yaw;
    while (turn > Math.PI) turn -= Math.PI * 2;
    while (turn < -Math.PI) turn += Math.PI * 2;
    const pitch = Math.atan2(-d.y, Math.hypot(d.x, d.z));
    Object.assign(this.tune, {
      hdy: Math.max(-1.1, Math.min(1.1, turn * 0.8)) * amount,
      hd: Math.max(-0.5, Math.min(0.7, pitch * 0.75)) * amount + 0.05,
      tw: Math.max(-0.3, Math.min(0.3, turn * 0.2)) * amount,
    });
  }

  /** Lean the upper body forward (+) toward the work. */
  lean(sp: number) {
    this.tune.sp = sp;
  }

  face(f: Partial<{ lidL: number; lidR: number; smile: number; brow: number; browIn: number }> | null) {
    if (this.muted) return;
    this.model.faceTune = f;
  }

  // ------------------------------------------------------------------ the solver
  private len: [number, number] = [0, 0];

  /** The arm's length, shoulder to palm (measured once: the bones are rigid). */
  private armLen(side: 0 | 1) {
    if (!this.len[side]) {
      const r = this.model.rig();
      const sh = side ? r.shR : r.shL, el = side ? r.elR : r.elL, palm = side ? r.palmR : r.palmL;
      for (const n of [sh, el, palm]) n.computeWorldMatrix(true);
      const S = sh.getAbsolutePosition(), E = el.getAbsolutePosition(), P = palm.getAbsolutePosition();
      this.len[side] = Vector3.Distance(S, E) + Vector3.Distance(E, P);
    }
    return this.len[side];
  }

  /**
   * "Soft" reach: past 90% of the arm's length a point is drawn in toward the shoulder, ever more gently, never past
   * 98.5% (the elbow keeps a little bend, as a real arm reaching does), so the solution moves smoothly however far the
   * point goes. A gesture's far point drawn in like this before its path is eased out to it and back has the hand
   * leave it from a standstill: drawn in only where the hand is aimed each frame, an aim past the arm's reach held the
   * hand still while it moved away, and the hand set off at the aim's full speed (0.8 rad of elbow in a frame).
   */
  inReach(side: 0 | 1, target: Vector3) {
    return this.within(side, target);
  }

  private within(side: 0 | 1, target: Vector3) {
    const r = this.model.rig();
    const sh = side ? r.shR : r.shL;
    sh.computeWorldMatrix(true);
    const S = sh.getAbsolutePosition();
    const v = target.subtract(S);
    const d = v.length();
    const L = this.armLen(side);
    const r0 = 0.9 * L, lim = 0.985 * L;
    if (d <= r0) return target;
    return S.add(v.scaleInPlace((r0 + (lim - r0) * (1 - Math.exp(-(d - r0) / (lim - r0)))) / d));
  }

  /**
   * Coordinate descent on shoulder pitch / swing and elbow bend (the shoulder's roll held at `out`):
   * each trial pose is set on the real nodes and the palm measured, then the nodes are put back.
   * Warm-started from last frame, so it settles in a few iterations and never jumps.
   */
  // how far the touching fingers reach past the palm now, per hand (world), and which fingers
  private tipOff: [Vector3, Vector3] = [new Vector3(), new Vector3()];
  private tipBy: [string, string] = ["", ""];

  /**
   * Put the fingers, not the palm, on a world point: the three middle fingertips (drawing chandan), the index tip, the
   * thumb's tip (a tilak) or the pinch between thumb and index. The palm is aimed at the point less how far those
   * fingers reach past it now, eased (the fingers' own shape changes frame to frame). Soft by default (see reach).
   * (reached with the palm, the fingers went 5-8 cm into what they were to touch, or the palm stopped short and the
   * fingers only just met it)
   */
  touch(side: 0 | 1, target: Vector3, by: "three" | "index" | "thumb" | "pinch" | "pads", out = 0.18, soft = true) {
    const m = this.model;
    const pts = m.skin?.handPoints(side);
    if (pts) {
      const palm = side ? m.rig().palmR : m.rig().palmL;
      palm.computeWorldMatrix(true);
      const tip = (f: Vector3[]) => f[2].add(f[2].subtract(f[1]).scaleInPlace(0.8));
      const at =
        by === "pinch" ? pts.thumb[2].add(pts.fingers[0][1]).scaleInPlace(0.5)
        : by === "index" ? tip(pts.fingers[0])
        : by === "thumb" ? tip(pts.thumb)
        : by === "pads" ? this.pad(side, pts.fingers[1])
        : tip(pts.fingers[0]).addInPlace(tip(pts.fingers[1])).addInPlace(tip(pts.fingers[2])).scaleInPlace(1 / 3);
      const want = palm.getAbsolutePosition().subtract(at);
      const o = this.tipOff[side];
      if (this.tipBy[side] !== by) {
        o.copyFrom(want);
        this.tipBy[side] = by;
      } else o.addInPlace(want.subtractInPlace(o).scaleInPlace(0.25));
    }
    this.reach(side, target.add(this.tipOff[side]), out, soft);
  }

  /** The pad of a finger's end segment (its joints: knuckle, middle, end), on the palm's side of the bone. */
  private pad(side: 0 | 1, f: Vector3[]) {
    const p = f[2].add(f[2].subtract(f[1]).scaleInPlace(0.45));
    const ax = this.handAxes(side);
    return ax ? p.addInPlace(ax.palm.scale(0.008)) : p;
  }

  /**
   * A hand's axes now (world, unit): the way its fingers point (wrist to knuckles) and the way its palm faces. Null
   * without finger bones.
   */
  handAxes(side: 0 | 1): { fingers: Vector3; palm: Vector3 } | null {
    const B = this.model.skin?.handBasis(side, this.hb);
    if (!B) return null;
    const fingers = Vector3.Up().rotateByQuaternionToRef(B, new Vector3());
    // (the basis's third axis is the back of the right hand, the palm of the left: the knuckles' line runs the other
    // way across a mirrored hand)
    const palm = Vector3.Forward().rotateByQuaternionToRef(B, new Vector3()).scaleInPlace(side ? -1 : 1);
    return { fingers, palm };
  }

  /** How far each palm ended from the point its last reach asked for (m): 0 when the arm got there. */
  readonly miss: [number, number] = [0, 0];
  /** where each palm was last asked to go (world) */
  readonly aim: [Vector3, Vector3] = [new Vector3(), new Vector3()];

  private solve(side: 0 | 1, target: Vector3, out: number): ArmSol {
    const r = this.model.rig();
    const sh = side ? r.shR : r.shL;
    const el = side ? r.elR : r.elL;
    const palm = side ? r.palmR : r.palmL;
    const saveSh = sh.rotation.clone();
    const saveEl = el.rotation.clone();
    const n = this.calls[side]++;
    const s = (this.slots[side][n] ??= { ...this.sol[side] });
    s.z = side ? out : -out;
    const lim = side
      ? { x: [-3.0, 0.9], y: [-1.35, 1.35], e: [-2.55, 0.05] }
      : { x: [-3.0, 0.9], y: [-1.35, 1.35], e: [-2.55, 0.05] };
    const err = (x: number, y: number, e: number) => {
      sh.rotation.set(x, y, s.z);
      el.rotation.set(e, 0, 0);
      sh.computeWorldMatrix(true);
      el.computeWorldMatrix(true);
      palm.computeWorldMatrix(true);
      const p = palm.getAbsolutePosition();
      // a small pull toward a relaxed elbow keeps the arm natural when many poses reach the point
      return Vector3.DistanceSquared(p, target) + 0.0004 * (e + 1.1) * (e + 1.1);
    };
    const clamp = (v: number, [a, b]: number[]) => Math.max(a, Math.min(b, v));
    let best = err(s.x, s.y, s.e);
    let step = 0.25;
    for (let it = 0; it < 22 && step > 0.004; it++) {
      let improved = false;
      for (const k of ["x", "y", "e"] as const) {
        for (const dir of [1, -1]) {
          const t = { x: s.x, y: s.y, e: s.e };
          t[k] = clamp(t[k] + dir * step, lim[k]);
          const v = err(t.x, t.y, t.e);
          if (v < best) {
            best = v;
            s.x = t.x;
            s.y = t.y;
            s.e = t.e;
            improved = true;
            break;
          }
        }
      }
      if (!improved) step *= 0.5;
    }
    err(s.x, s.y, s.e);
    this.miss[side] = Vector3.Distance(palm.getAbsolutePosition(), target);
    this.aim[side].copyFrom(target);
    Object.assign(this.sol[side], s);
    sh.rotation.copyFrom(saveSh);
    el.rotation.copyFrom(saveEl);
    sh.computeWorldMatrix(true);
    el.computeWorldMatrix(true);
    palm.computeWorldMatrix(true);
    return { ...s };
  }

  /** Where a body point is now (world): the head, the mouth, the chest, the forehead. */
  point(which: "head" | "mouth" | "nose" | "chest" | "forehead" | "lap" | "kneeR" | "kneeL"): Vector3 {
    const m = this.model;
    const r = m.rig();
    const yaw = m.root.rotation.y;
    const fwd = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const right = new Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    r.head.computeWorldMatrix(true);
    const h = r.head.getAbsolutePosition();
    const hs = m.height / 1.72;
    switch (which) {
      case "head": return h.clone();
      case "forehead": return h.add(new Vector3(0, 0.2 * hs, 0)).add(fwd.scale(0.11 * hs));
      case "nose": return h.add(new Vector3(0, 0.12 * hs, 0)).add(fwd.scale(0.13 * hs));
      case "mouth": return h.add(new Vector3(0, 0.07 * hs, 0)).add(fwd.scale(0.15 * hs));
      case "chest": return h.add(new Vector3(0, -0.2 * hs, 0)).add(fwd.scale(0.2 * hs));
      // (over the seat: on a stool it is its height above the floor under the place)
      case "lap": return m.root.position.add(new Vector3(0, 0.2 * hs + m.seatRise(), 0)).add(fwd.scale(0.22 * hs));
      case "kneeR": return m.root.position.add(new Vector3(0, 0.12 + m.seatRise(), 0)).add(fwd.scale(0.2)).add(right.scale(0.22));
      case "kneeL": return m.root.position.add(new Vector3(0, 0.12 + m.seatRise(), 0)).add(fwd.scale(0.2)).add(right.scale(-0.22));
    }
  }
}
