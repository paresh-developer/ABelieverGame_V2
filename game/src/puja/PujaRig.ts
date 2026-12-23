import { Quaternion, Vector3 } from "@babylonjs/core";
import type { Joints, PersonModel } from "../npc/PersonModel";

/** Hand shapes for the puja (finger curl, thumb, spread, wrist turn/flex/deviation, index). */
export type HandShape = "relax" | "fist" | "pinch" | "cup" | "open" | "three" | "bell" | "flat";

const SHAPES: Record<HandShape, { c: number; t: number; fs: number; wt: number; wf: number; wd: number; i: number }> = {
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
  private tune: Partial<Joints> = {};

  /** Wishes are worked out but never applied (a solo puja: Pandit-ji is not on the asana). */
  muted = false;

  constructor(readonly model: PersonModel) {}

  /** Start a new frame of joint wishes. */
  begin() {
    this.tune = {};
    this.steadied = [false, false];
  }

  // the wrist's learned correction that keeps a held thing pointing where it should (steady), per hand
  private wc = [{ f: 0, d: 0, t: 0 }, { f: 0, d: 0, t: 0 }];
  private steadied = [false, false];
  private hb = new Quaternion();

  /**
   * Turn the wrist so that a thing held fast in the hand (a lota) points its up `cur` toward `want` (world): the
   * hand carries the vessel, so to keep it upright as the arm reaches, or to tip it to pour, the wrist bends (flexion
   * and deviation, learned a little each frame from how far off it is: right for every body's own hands). Call after
   * shape(); `dt` the frame time.
   */
  steady(side: 0 | 1, cur: Vector3, want: Vector3, dt: number) {
    const B = this.model.skin?.handBasis(side, this.hb);
    if (!B) return;
    const X = Vector3.Right().rotateByQuaternionToRef(B, new Vector3());
    const Y = Vector3.Up().rotateByQuaternionToRef(B, new Vector3());
    const Z = Vector3.Forward().rotateByQuaternionToRef(B, new Vector3());
    const e = Vector3.Cross(cur, want); // the turn still wanted, as an axis scaled by its sine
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
  }

  release() {
    this.model.tune = null;
    this.model.faceTune = null;
  }

  /** Set joints directly (namaste, spine, head …). */
  set(j: Partial<Joints>) {
    Object.assign(this.tune, j);
  }

  /** Put a hand's palm at a world point (side 0 left, 1 right); `out` swings the elbow out (radians). */
  reach(side: 0 | 1, target: Vector3, out = 0.18) {
    const s = this.solve(side, target, out);
    if (side) Object.assign(this.tune, { sRx: s.x, sRy: s.y, sRz: s.z, eR: s.e, eRz: 0 });
    else Object.assign(this.tune, { sLx: s.x, sLy: s.y, sLz: s.z, eL: s.e, eLz: 0 });
  }

  shape(side: 0 | 1, h: HandShape, extra: Partial<{ c: number; t: number; fs: number; wt: number; wf: number; wd: number }> = {}) {
    const v = { ...SHAPES[h], ...extra };
    if (side) Object.assign(this.tune, { cR: v.c, tR: v.t, fsR: v.fs, wtR: v.wt, wfR: v.wf, wdR: v.wd, iR: v.i });
    else Object.assign(this.tune, { cL: v.c, tL: v.t, fsL: v.fs, wtL: v.wt, wfL: v.wf, wdL: v.wd, iL: v.i });
  }

  /** Hands pressed together at the heart (seated pranam). `join` 0..1 brings them together. */
  namaste(join = 1, lift = 0) {
    const apart = 1 - join;
    Object.assign(this.tune, {
      sLx: -0.128 - lift * 0.5, sLy: 0.437 - 0.3 * apart, sLz: 0.307, eL: -1.838 + lift * 0.25,
      sRx: -0.128 - lift * 0.5, sRy: -0.437 + 0.3 * apart, sRz: -0.307, eR: -1.838 + lift * 0.25,
      wtL: -0.596, wtR: -0.596, wfL: 0.113, wfR: 0.113, wdL: -0.886, wdR: -0.886,
      cL: 0.085 + 0.15 * apart, cR: 0.085 + 0.15 * apart, tL: 0.3 * apart, tR: 0.3 * apart,
      fsL: -1.6 + 1.2 * apart, fsR: -1.6 + 1.2 * apart, iL: 0, iR: 0,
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
  /**
   * Coordinate descent on shoulder pitch / swing and elbow bend (the shoulder's roll held at `out`):
   * each trial pose is set on the real nodes and the palm measured, then the nodes are put back.
   * Warm-started from last frame, so it settles in a few iterations and never jumps.
   */
  private solve(side: 0 | 1, target: Vector3, out: number): ArmSol {
    const r = this.model.rig();
    const sh = side ? r.shR : r.shL;
    const el = side ? r.elR : r.elL;
    const palm = side ? r.palmR : r.palmL;
    const saveSh = sh.rotation.clone();
    const saveEl = el.rotation.clone();
    const s = this.sol[side];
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
      case "lap": return m.root.position.add(new Vector3(0, 0.2 * hs, 0)).add(fwd.scale(0.22 * hs));
      case "kneeR": return m.root.position.add(new Vector3(0, 0.12, 0)).add(fwd.scale(0.2)).add(right.scale(0.22));
      case "kneeL": return m.root.position.add(new Vector3(0, 0.12, 0)).add(fwd.scale(0.2)).add(right.scale(-0.22));
    }
  }
}
