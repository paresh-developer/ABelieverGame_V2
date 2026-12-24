import { Vector3 } from "@babylonjs/core";
import { angleDiff } from "../core/helpers";
import type { Npc } from "../npc/Npc";
import type { Flight } from "../world/Stairs";
import { groundY } from "../world/StreetLife";
import type { Cabin, Seat, XZ } from "./Cabin";
import type { VehicleModel } from "./VehicleModels";

/**
 * One person getting into a vehicle, riding in it and getting out: a queue of small moves played one after another, in
 * the vehicle's own frame (it stands still while anyone gets on or off; it moves with them seated). Every move starts
 * from where the last one left the body, so walking, the steps, the turns, sitting down and standing up, perching on a
 * seat's edge and swinging the legs in all flow into each other:
 *
 *   walk → up the steps → along the aisle → turn into the row → turn to face forward → sit back → ride (swaying) →
 *   stand → out into the aisle → down the steps → walk
 *
 * The body is the townsperson's own (Npc), posed by its PersonModel: the walk and the stair gait for the feet, "bench"
 * with a seat height for sitting (PersonModel.seat), a lean for the sway. Riding, the physics capsule is put away.
 */

export type Move =
  | { t: "walk"; to: XZ; speed?: number }
  | { t: "side"; to: XZ; yaw: number }
  | { t: "turn"; yaw: number }
  | { t: "sit"; seat: Seat }
  | { t: "stand"; seat: Seat }
  | { t: "perchSit"; seat: Seat }
  | { t: "swingIn"; seat: Seat }
  | { t: "swingOut"; seat: Seat }
  | { t: "perchStand"; seat: Seat }
  | { t: "wait"; s: number }
  | { t: "until"; f: () => boolean }
  | { t: "do"; f: () => void }
  | { t: "ride" };

/** How far the hips' joint sits above the bottom of the seat, for a body of scale s (measured on the worn bodies:
 *  tests/riders.test.ts). */
export function seatDrop(npc: Npc) {
  return seatDropOf(npc.model);
}

/** seatDrop for a body (the player's too). */
export function seatDropOf(model: Npc["model"]) {
  return 0.1 * (model.height / 1.7) + (SEAT_FIT[model.spec.glb ?? ""] ?? 0);
}

/** Each body's own seat, measured (tests/riders.test.ts): how much higher (+) or lower its hips sit than the rule, so
 *  that the bottom (or a skirt's underside) rests on the cushion. */
const SEAT_FIT: Record<string, number> = {
  school_girl: 0.055, // her skirt: it rests on the seat, not through it
  lady_salwar2: 0.022,
  lady_salwar1: -0.012,
  biz_tie: -0.01,
};

/** Hip height (over the floor under the feet) seated full back on a seat. */
export function seatHeight(npc: Npc, seat: Seat) {
  return seat.top - seat.floor + seatDrop(npc);
}

const ss = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

/** The vehicle's frame: a point given in it, in the world, and back. */
export class Frame {
  constructor(readonly model: VehicleModel) {}
  get yaw() {
    return this.model.root.rotation.y;
  }
  get base() {
    return this.model.root.position;
  }
  toWorld(x: number, y: number, z: number, out = new Vector3()) {
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    const b = this.base;
    return out.set(b.x + c * x + s * z, b.y + y, b.z - s * x + c * z);
  }
  toLocal(p: Vector3): { x: number; y: number; z: number } {
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    const dx = p.x - this.base.x, dz = p.z - this.base.z;
    return { x: c * dx - s * dz, y: p.y - this.base.y, z: s * dx + c * dz };
  }
  /** The ground (street, kerb, footpath) under a point of the frame, in the frame's heights. */
  ground(x: number, z: number) {
    const w = this.toWorld(x, 0, z);
    return groundY(w.x, w.z) - this.base.y;
  }
}

/** The bus's door steps as a flight of the town's Stairs (so the stair gait sets each foot on its tread), while it
 *  stands square to the street (it always does at the stand). Null if it stands at an angle. */
export function stepsFlight(f: Frame, cabin: Cabin): Flight | null {
  const st = cabin.steps;
  if (!st) return null;
  const s = Math.sin(f.yaw), c = Math.cos(f.yaw);
  const zc = (st.z0 + st.z1) / 2;
  const p0 = f.toWorld(st.a0, 0, zc), p1 = f.toWorld(st.a1, 0, zc);
  const q0 = f.toWorld(st.a0, 0, st.z0), q1 = f.toWorld(st.a0, 0, st.z1);
  const y0 = f.ground(st.a0 - 0.1, zc) + f.base.y;
  const y1 = f.base.y + cabin.floor;
  if (Math.abs(c) < 0.02) return { axis: "z", a0: p0.z, a1: p1.z, c0: q0.x, c1: q1.x, y0, y1, n: st.n };
  if (Math.abs(s) < 0.02) return { axis: "x", a0: p0.x, a1: p1.x, c0: q0.z, c1: q1.z, y0, y1, n: st.n };
  return null;
}

export class Ride {
  /** The body's root in the vehicle's frame, and its facing there. */
  readonly at = { x: 0, y: 0, z: 0 };
  yaw = 0;
  private moves: Move[] = [];
  private cur: Move | null = null;
  private t = 0;
  private from = { x: 0, y: 0, z: 0, yaw: 0, h: 0 };
  /** Walking speed now (for the gait), and whether the body is inside (its capsule put away). */
  private speed = 0;
  inside = false;
  seated: Seat | null = null;
  /** Seconds spent on the current move (Boarding watches for anyone stuck). */
  get moveT() {
    return this.t;
  }
  /** The vehicle's motion, for the sway (speed m/s, turning rad/s). */
  motion: () => { speed: number; yawRate: number } = () => ({ speed: 0, yawRate: 0 });
  private lastSpeed = 0;
  private sway = { f: 0, s: 0, vf: 0, vs: 0 };
  /** Drawn and posed (Boarding turns far riders off). */
  shown = true;

  constructor(readonly npc: Npc, readonly frame: Frame, readonly cabin: Cabin) {
    this.pull();
  }

  /** Take the body's place and facing from where it stands now (in the world). */
  pull() {
    const l = this.frame.toLocal(this.npc.position);
    this.at.x = l.x;
    this.at.y = l.y;
    this.at.z = l.z;
    this.yaw = this.npc.yaw - this.frame.yaw;
  }

  /** Put the body somewhere in the vehicle at once (at the start: someone already riding). */
  placeSeated(seat: Seat) {
    this.at.x = seat.x;
    this.at.z = seat.z;
    this.at.y = seat.floor;
    this.yaw = seat.yaw;
    this.seated = seat;
    this.inside = true;
    this.npc.model.seat = { h: seatHeight(this.npc, seat), full: true };
    this.npc.model.setPose("bench");
    this.settle = true;
    this.push();
  }

  /** Placed seated: the first pose is taken at once (no blend from standing), as soon as the body is there. */
  private settle = false;

  queue(...m: Move[]) {
    this.moves.push(...m);
  }

  /** Nothing left to do (and not riding: a ride lasts until more moves are queued). */
  get idle() {
    return !this.cur && !this.moves.length;
  }
  get riding() {
    return this.cur?.t === "ride";
  }
  get busy() {
    return !!this.cur && this.cur.t !== "ride";
  }
  /** What it is doing now. */
  get doing() {
    return this.cur?.t ?? null;
  }

  update(dt: number) {
    // a ride ends as soon as something else is asked for
    if (this.cur?.t === "ride" && this.moves.length) this.cur = null;
    if (!this.cur && this.moves.length) this.begin(this.moves.shift()!);
    this.speed = 0;
    if (this.cur && this.step(this.cur, dt)) {
      this.cur = null;
      if (this.moves.length) this.begin(this.moves.shift()!);
    }
    this.swayStep(dt);
    // the arms in, between the seats (a bus's aisle and rows); eased
    const want = this.cabin.steps && this.inside && !this.seated && Math.abs(this.at.x) < this.cabin.aisleX + 0.75 && this.cur?.t !== "ride" && this.cur?.t !== "side" && this.cur?.t !== "stand" ? 1 : 0;
    this.npc.model.armsIn += (want - this.npc.model.armsIn) * Math.min(1, dt * 5);
    if (this.npc.model.armsIn < 0.01) this.npc.model.armsIn = 0;
    this.push();
    if (this.shown) {
      const snap = this.settle && !!this.npc.model.skin;
      if (snap) {
        this.settle = false;
        this.npc.model.update(3, 0); // (the body's own update: the Npc's caps a frame's time)
      }
      this.npc.ride(dt, this.speed, this.inside);
    }
  }

  private begin(m: Move) {
    this.cur = m;
    this.t = 0;
    this.from = { x: this.at.x, y: this.at.y, z: this.at.z, yaw: this.yaw, h: this.npc.model.seat?.h ?? 0 };
    const model = this.npc.model;
    switch (m.t) {
      case "sit":
        // (the bench pose comes a beat later, once the hips have started back: see step)
        model.seat = { h: seatHeight(this.npc, m.seat), full: true };
        this.inside = true;
        break;
      case "perchSit": {
        const g = this.frame.ground(m.seat.perch!.x, m.seat.perch!.z);
        model.seat = { h: m.seat.top + seatDrop(this.npc) - g, full: false };
        model.setPose("bench");
        this.inside = true;
        break;
      }
      case "stand":
      case "perchStand":
        // (still seated a beat: the hips slide to the seat's edge, out from under the roof, before the legs
        // straighten, see step)
        this.seated = null;
        break;
      case "ride":
        model.lean.fwd = 0;
        break;
    }
  }

  /** One frame of a move; true when it is done. */
  private step(m: Move, dt: number): boolean {
    this.t += dt;
    const npc = this.npc;
    switch (m.t) {
      case "walk": {
        const dx = m.to.x - this.at.x, dz = m.to.z - this.at.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.02) return true;
        const want = Math.atan2(dx, dz);
        const off = angleDiff(this.yaw, want);
        // facing well away from the way: turn on the spot first (small steps), then set off
        if (Math.abs(off) > 0.55 && d > 0.15) {
          this.turnStep(want, dt);
          return false;
        }
        this.yaw += off * Math.min(1, dt * 7);
        const sp = (m.speed ?? npc.walkSpeed ?? 1.2) * (this.onSteps() ? 0.38 : 1) * Math.min(1, 0.35 + d * 1.5);
        const step = Math.min(d, sp * dt);
        this.at.x += (dx / d) * step;
        this.at.z += (dz / d) * step;
        this.at.y += (this.heightAt(this.at.x, this.at.z) - this.at.y) * Math.min(1, dt * 10);
        this.speed = sp;
        // up the steps and in through the door (or out of it): inside the bus once past the bottom tread
        const st = this.cabin.steps;
        if (st) this.inside = this.at.x > st.a0 - 0.02;
        return false;
      }
      case "turn":
        return this.turnStep(m.yaw, dt);
      case "side": {
        // shuffling sideways into (or out of) a row of seats, facing along it: small steps, the body squared to the
        // seats so neither hands nor knees go into the seat backs
        const dx = m.to.x - this.at.x, dz = m.to.z - this.at.z;
        const d = Math.hypot(dx, dz);
        this.yaw += angleDiff(this.yaw, m.yaw) * Math.min(1, dt * 6);
        if (d < 0.015) return true;
        const step = Math.min(d, 0.4 * dt * Math.min(1, 0.4 + d * 2));
        this.at.x += (dx / d) * step;
        this.at.z += (dz / d) * step;
        this.speed = 0.3;
        return false;
      }
      case "sit": {
        // back from the spot in front of the seat onto it, as the knees fold (the bench pose's blend): the hips go
        // back first, then the knees fold, so the feet never swing forward into the seat ahead
        if (this.t >= 0.25 && npc.model.pose !== "bench") npc.model.setPose("bench");
        const k = ss(this.t / 0.75);
        this.at.x = this.from.x + (m.seat.x - this.from.x) * k;
        this.at.z = this.from.z + (m.seat.z - this.from.z) * k;
        this.yaw += angleDiff(this.yaw, m.seat.yaw) * Math.min(1, dt * 6);
        if (this.t >= 1.5) {
          this.seated = m.seat;
          return true;
        }
        return false;
      }
      case "stand": {
        // forward to the cushion's edge, then up off it onto the feet in front of it (a little in from the wall
        // first, at a window); the knees stay over the cushion, not down through its edge
        if (this.t >= 0.25 && npc.model.pose === "bench") {
          npc.model.seat = null;
          npc.model.setPose("none");
        }
        const k = ss(this.t / 1.0);
        this.at.x = this.from.x + (m.seat.stand.x - this.from.x) * ss(this.t / 0.6);
        this.at.z = this.from.z + (m.seat.stand.z - this.from.z) * k;
        return this.t >= 1.25;
      }
      case "perchSit": {
        // backing onto the seat's edge from outside, facing out
        const p = m.seat.perch!;
        const k = ss(this.t / 1.0);
        this.at.x = this.from.x + (p.x - this.from.x) * k;
        this.at.z = this.from.z + (p.z - this.from.z) * k;
        this.yaw += angleDiff(this.yaw, p.yaw) * Math.min(1, dt * 6);
        // a duck of the head under the roof's edge as one sits
        npc.model.lean.fwd = 0.28 * Math.sin(Math.min(1, this.t / 1.2) * Math.PI);
        if (this.t >= 1.25) {
          npc.model.lean.fwd = 0;
          return true;
        }
        return false;
      }
      case "swingIn":
      case "swingOut": {
        // the hips stay on the seat; the feet come up off the ground onto the floor (or down) while the body turns
        // to face forward (or out) and slides across (the lift first, so the feet clear the sill)
        const p = m.seat.perch!;
        const inward = m.t === "swingIn";
        const T = 1.7;
        const u = Math.min(1, this.t / T);
        const gOut = this.frame.ground(p.x, p.z);
        const hipY = m.seat.top + seatDrop(npc);
        // 0..1 along the way in: lift (0..0.4: feet up, a third of the turn), then turn and slide (0.4..1)
        const w = inward ? u : 1 - u;
        const lift = ss(w / 0.4);
        // (the slide in leads the rest of the turn: the feet are past the sill before they sweep forward)
        const turn = 0.3 * ss(w / 0.4) + 0.7 * ss((w - 0.5) / 0.5);
        const slide = ss((w - 0.3) / 0.5);
        const footY = gOut + (m.seat.floor + 0.04 - gOut) * lift - 0.04 * slide + 0.06 * Math.sin(Math.PI * lift) * (1 - slide);
        this.at.y = footY;
        this.yaw = p.yaw + angleDiff(p.yaw, m.seat.yaw) * turn;
        this.at.x = p.x + (m.seat.x - p.x) * slide;
        this.at.z = p.z + (m.seat.z - p.z) * slide;
        npc.model.seat = { h: hipY - footY, full: slide > 0.98 };
        if (u >= 1) {
          if (inward) this.seated = m.seat;
          return true;
        }
        return false;
      }
      case "perchStand": {
        const p = m.seat.perch!;
        if (this.t >= 0.3 && npc.model.pose === "bench") {
          npc.model.seat = null;
          npc.model.setPose("none");
        }
        const k = ss(this.t / 1.0);
        this.at.x = p.x + (p.out.x - p.x) * k;
        this.at.z = p.z + (p.out.z - p.z) * k;
        this.at.y += (this.frame.ground(this.at.x, this.at.z) - this.at.y) * Math.min(1, dt * 8);
        // the head ducked under the roof's edge as one rises
        npc.model.lean.fwd = 0.34 * Math.sin(Math.min(1, this.t / 1.2) * Math.PI);
        if (this.t >= 1.25) {
          npc.model.lean.fwd = 0;
          this.inside = false;
          return true;
        }
        return false;
      }
      case "wait":
        return this.t >= m.s;
      case "until":
        return m.f();
      case "do":
        m.f();
        return true;
      case "ride":
        return false;
    }
  }

  private turnStep(yaw: number, dt: number) {
    const diff = angleDiff(this.yaw, yaw);
    const st = Math.sign(diff) * Math.min(Math.abs(diff), dt * 2.8);
    this.yaw += st;
    // a turn on the spot reads as small steps
    this.speed = Math.abs(diff) > 0.04 ? 0.3 : 0;
    return Math.abs(diff) < 0.03;
  }

  private onSteps() {
    const st = this.cabin.steps;
    return !!st && this.at.x > st.a0 - 0.3 && this.at.x < st.a1 + 0.2 && this.at.z > st.z0 - 0.4 && this.at.z < st.z1 + 0.4;
  }

  /** The height the feet walk on at (x, z) of the frame: the ground outside, the steps' even slope, the floor. */
  heightAt(x: number, z: number) {
    const st = this.cabin.steps;
    if (!st) return this.frame.ground(x, z);
    const zIn = z > st.z0 - 0.35 && z < st.z1 + 0.35;
    if (zIn && x <= st.a0) return this.frame.ground(x, z);
    if (zIn && x < st.a1) {
      const g = this.frame.ground(st.a0 - 0.1, (st.z0 + st.z1) / 2);
      return g + (this.cabin.floor - g) * ((x - st.a0) / (st.a1 - st.a0));
    }
    if (Math.abs(x) < 1.12) return this.cabin.floor;
    return this.frame.ground(x, z);
  }

  /** Riding: the trunk gives with the vehicle (forward on the brakes, back pulling away, out of the bends), springy. */
  private swayStep(dt: number) {
    const model = this.npc.model;
    const busyLean = this.cur && (this.cur.t === "perchSit" || this.cur.t === "perchStand");
    if (!(dt > 0) || busyLean) return;
    const { speed, yawRate } = this.motion();
    const acc = (speed - this.lastSpeed) / dt;
    this.lastSpeed = speed;
    const inVehicle = this.inside && (this.seated || this.cur?.t === "ride");
    const wantF = inVehicle ? Math.max(-0.1, Math.min(0.12, -acc * 0.03)) : 0;
    const wantS = inVehicle ? Math.max(-0.1, Math.min(0.1, -yawRate * speed * 0.025)) : 0;
    // a damped spring, so a stop rocks the body forward and back once
    const S = this.sway;
    S.vf += ((wantF - S.f) * 40 - S.vf * 9) * dt;
    S.vs += ((wantS - S.s) * 40 - S.vs * 9) * dt;
    S.f += S.vf * dt;
    S.s += S.vs * dt;
    // the road's small bumps
    const bump = inVehicle && speed > 0.5 ? Math.sin(performance.now() * 0.011 + this.npc.yaw * 7) * 0.006 * Math.min(1, speed / 5) : 0;
    model.lean.fwd = S.f + bump;
    model.lean.side = S.s;
  }

  /** Put the body where the move says (in the world). */
  private push() {
    const f = this.frame;
    f.toWorld(this.at.x, this.at.y, this.at.z, this.npc.position);
    this.npc.yaw = f.yaw + this.yaw;
  }
}

/** The moves up the steps, along the aisle into a seat (a bus). */
export function walkIn(cabin: Cabin, seat: Seat): Move[] {
  const m: Move[] = [{ t: "walk", to: cabin.doorOut }, { t: "walk", to: cabin.doorIn! }];
  for (const p of cabin.entry ?? []) m.push({ t: "walk", to: p });
  m.push({ t: "walk", to: seat.aisle });
  // (a beat with the feet together, then the turn in the aisle, where there is room for the steps)
  m.push({ t: "wait", s: 0.3 }, { t: "turn", yaw: seat.yaw });
  if (Math.abs(seat.stand.x - seat.aisle.x) > 0.05) m.push({ t: "side", to: seat.stand, yaw: seat.yaw });
  m.push({ t: "sit", seat });
  return m;
}

/** Up from the seat, out into the aisle, to the door and down the steps to the kerb (a bus). */
export function walkOut(cabin: Cabin, seat: Seat): Move[] {
  const m: Move[] = [{ t: "stand", seat }];
  if (Math.abs(seat.stand.x - seat.aisle.x) > 0.05) m.push({ t: "side", to: seat.aisle, yaw: seat.yaw });
  for (const p of [...(cabin.entry ?? [])].reverse()) m.push({ t: "walk", to: p });
  m.push({ t: "walk", to: cabin.doorIn! }, { t: "walk", to: cabin.doorOut });
  return m;
}

/** Into an auto's bench or a car's back seat from outside: back up to it, sit on its edge, swing the legs in. */
export function perchIn(seat: Seat): Move[] {
  const p = seat.perch!;
  return [{ t: "walk", to: p.out }, { t: "turn", yaw: p.yaw }, { t: "perchSit", seat }, { t: "swingIn", seat }];
}

/** Out again: swing the legs out, feet on the ground, stand up off the edge. */
export function perchOut(seat: Seat): Move[] {
  return [{ t: "swingOut", seat }, { t: "perchStand", seat }];
}

