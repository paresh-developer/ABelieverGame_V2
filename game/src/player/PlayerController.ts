import {
  Mesh,
  MeshBuilder,
  PhysicsBody,
  PhysicsEngineV2,
  PhysicsMotionType,
  PhysicsRaycastResult,
  PhysicsShapeCapsule,
  Quaternion,
  Scene,
  Vector3,
} from "@babylonjs/core";
import { GROUP, angleDiff, clamp } from "../core/helpers";
import type { Input } from "../input/Input";
import { CAST, PersonModel } from "../npc/PersonModel";
import { Npc } from "../npc/Npc";
import type { ThirdPersonCamera } from "./ThirdPersonCamera";
import { Stairs } from "../world/Stairs";
import { groundY } from "../world/StreetLife";
import { BENCH_TOP } from "../world/layout";
import { seatDropOf } from "../vehicle/Ride";

export const SPEED = { walk: 1.6, run: 4.5, prana: 7.2 };

/**
 * Arjun on foot: Havok capsule with locked rotation; velocity is set from camera-relative WASD.
 */
/** On foot the capsule collides with the world but not with people and animals: their animated
 *  bodies would shove him about (someone walking beside him pushed him sideways). Instead they
 *  block him softly in update(): he cannot walk into them, and they never push him. */
const ON_FOOT = 0xffffffff & ~GROUP.NPC;

export class PlayerController {
  readonly capsule: Mesh;
  readonly body: PhysicsBody;
  readonly model: PersonModel;
  private shape: PhysicsShapeCapsule;
  yaw = 0;
  grounded = false;
  speed = 0;
  enabled = true;
  inVehicle = false;
  pranaUnlocked = false;
  stamina = 1;
  pranaActive = false;
  /** Movement speed multiplier (wading through the river). */
  speedScale = 1;
  /** Max walking speed (m/s): e.g. walking at Dadi's pace while she holds your arm. */
  speedCap = Infinity;
  /** 0..1: how far into a run Shift has taken Arjun. */
  private runRamp = 0;
  /** Set by game: fall damage callback. */
  onHardLanding: (impact: number) => void = () => {};
  private ray = new PhysicsRaycastResult();
  private airTime = 0;
  private lastVy = 0;
  private jumpCooldown = 0;

  constructor(private scene: Scene, private input: Input, private cam: ThirdPersonCamera, spawn: Vector3, yaw: number) {
    this.capsule = MeshBuilder.CreateCapsule("playerCapsule", { height: 1.8, radius: 0.35 }, scene);
    this.capsule.isVisible = false;
    this.capsule.position.copyFrom(spawn).addInPlaceFromFloats(0, 0.9, 0);
    this.capsule.rotationQuaternion = Quaternion.Identity();

    this.body = new PhysicsBody(this.capsule, PhysicsMotionType.DYNAMIC, false, scene);
    this.shape = new PhysicsShapeCapsule(new Vector3(0, -0.55, 0), new Vector3(0, 0.55, 0), 0.35, scene);
    this.shape.material = { friction: 0, restitution: 0 };
    this.shape.filterMembershipMask = GROUP.PLAYER;
    this.shape.filterCollideMask = ON_FOOT;
    this.body.shape = this.shape;
    this.body.setMassProperties({ mass: 70, inertia: Vector3.Zero(), centerOfMass: Vector3.Zero() });
    this.body.setLinearDamping(0);

    this.model = new PersonModel(scene, CAST.arjun);
    // standing up off a floor, his place goes over his feet (ahead of where he sat)
    this.model.onShift = (v) => this.shiftBy(v);
    this.yaw = yaw;
    cam.yaw = yaw;
  }

  /** Move him by v as he is (no lift, no fall): his place, not his body, moves. */
  private shiftBy(v: Vector3) {
    this.capsule.position.addInPlace(v);
    this.body.disablePreStep = false;
    this.body.setLinearVelocity(Vector3.Zero());
    this.scene.onAfterPhysicsObservable.addOnce(() => (this.body.disablePreStep = true));
    this.syncModel();
  }

  get position() {
    return this.model.root.position;
  }

  /** Feet position. */
  feet() {
    return this.capsule.position.subtract(new Vector3(0, 0.9, 0));
  }

  teleport(p: Vector3, yaw?: number) {
    this.capsule.position.set(p.x, p.y + 0.95, p.z);
    this.body.disablePreStep = false;
    this.body.setLinearVelocity(Vector3.Zero());
    this.scene.onAfterPhysicsObservable.addOnce(() => (this.body.disablePreStep = true));
    if (yaw !== undefined) this.yaw = yaw;
    this.syncModel();
  }

  /**
   * What his body collides with. Havok keeps each pair of overlapping bodies it has already sorted out: a pair met
   * while a kind was switched off stays off after it is switched back on, until the two drift apart. Seated in the
   * car (collisions off) he was carried onto the beach, and getting out he fell straight through the sand, about one
   * time in two. So his body is taken out of the world and put back, which sorts every pair afresh.
   */
  private setCollide(mask: number) {
    const was = this.shape.filterCollideMask;
    this.shape.filterCollideMask = mask;
    if ((mask & ~was) === 0) return; // (only switching things off: nothing stale can be left on)
    const plugin = (this.scene.getPhysicsEngine() as PhysicsEngineV2 | null)?.getPhysicsPlugin() as unknown as {
      _hknp?: { HP_World_RemoveBody(w: unknown, b: unknown): void; HP_World_AddBody(w: unknown, b: unknown, asleep: boolean): void };
    };
    const pd = (this.body as unknown as { _pluginData?: { hpBodyId: unknown; worldRegion?: { world: unknown } } })._pluginData;
    const hk = plugin?._hknp;
    if (!hk || !pd?.worldRegion) return;
    hk.HP_World_RemoveBody(pd.worldRegion.world, pd.hpBodyId);
    hk.HP_World_AddBody(pd.worldRegion.world, pd.hpBodyId, false);
  }

  /** Disable collisions and hide while driving. */
  setInVehicle(v: boolean) {
    this.inVehicle = v;
    this.setCollide(v ? 0 : ON_FOOT);
    this.model.setVisible(!v);
    if (v) this.body.setLinearVelocity(Vector3.Zero());
  }

  update(dt: number) {
    const engine = this.scene.getPhysicsEngine() as PhysicsEngineV2;
    // ground check
    const from = this.capsule.position.clone();
    const to = from.add(new Vector3(0, -1.08, 0));
    engine.raycastToRef(from, to, this.ray, { collideWith: GROUP.STATIC | GROUP.PROP | GROUP.CAR | GROUP.TRAFFIC, ignoreBody: this.body });
    const wasGrounded = this.grounded;
    this.grounded = this.ray.hasHit;

    const vel = new Vector3();
    this.body.getLinearVelocityToRef(vel);
    // (seated in a car his body rides along hidden: no falls, and no "landing" when it bumps over a kerb)
    if (this.inVehicle) this.airTime = 0;
    if (!wasGrounded && this.grounded && this.airTime > 0.25 && !this.inVehicle) {
      const impact = -this.lastVy;
      if (impact > 9) this.onHardLanding(impact);
    }
    this.airTime = this.grounded ? 0 : this.airTime + dt;
    this.lastVy = vel.y;

    if (this.inVehicle) return;
    if (this.align) {
      // the last little step onto his spot before sitting down (and up onto a vedi's few cm), turning to face the way
      const a = this.align;
      a.t += dt;
      const u = Math.min(1, a.t / a.secs);
      const k = u * u * (3 - 2 * u);
      const at = Vector3.Lerp(a.from, a.to, k);
      this.capsule.position.set(at.x, at.y + 0.9, at.z);
      this.body.setLinearVelocity(Vector3.Zero());
      this.yaw = a.yaw0 + angleDiff(a.yaw0, a.yaw) * k;
      this.syncModel();
      // a short step or two (the stride's own speed, slowing as he arrives)
      this.model.update(dt, u < 1 ? Math.max(0.45, a.step) * (1 - u * 0.6) : 0);
      if (u >= 1) {
        this.align = null;
        a.done();
      }
      return;
    }
    if (this.floorSit) {
      // sitting on the floor: stay put; any move (or jump) gets him up again, once he has sat down
      this.body.setLinearVelocity(Vector3.Zero());
      const { x, y } = this.input.axis();
      if (this.enabled && !this.model.busy && (x * x + y * y > 0.2 || this.input.pressed("jump"))) this.standUp();
      this.syncModel();
      this.model.update(dt, 0);
      return;
    }
    if (this.seat) {
      // sitting: stay put; any move (or jump) gets him up again, once he has sat down
      this.body.setLinearVelocity(Vector3.Zero());
      const { x, y } = this.input.axis();
      if (this.enabled && !this.model.busy && (x * x + y * y > 0.2 || this.input.pressed("jump"))) this.standUp();
      this.syncModel();
      this.model.update(dt, 0);
      return;
    }
    if (this.benchUp) {
      // getting up off a bench; then a step forward clear of it before his body meets the world again (stood in front
      // of the seat's edge, his body overlaps the bench a little: put back in the world there, it was pushed out
      // with a jolt)
      this.body.setLinearVelocity(Vector3.Zero());
      this.syncModel();
      this.model.update(dt, 0);
      if (!this.model.settling) {
        this.benchUp = false;
        this.model.seat = null;
        const from = this.feet();
        const to = from.add(new Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)).scale(0.32));
        this.align = { from, to, yaw0: this.yaw, yaw: this.yaw, t: 0, secs: 0.5, step: 0.64, done: () => this.backInWorld() };
      }
      return;
    }

    // idle antics only while he is his own (not in a cutscene or a scripted walk)
    this.model.antics = this.enabled && !this.auto;
    // no walking while a full-body pose (dandavat pranam) is playing
    const active = this.enabled && !this.model.busy;
    const { x, y } = active ? this.input.axis() : { x: 0, y: 0 };
    let move = this.cam.forward().scale(y).add(this.cam.right().scale(x));
    if (move.lengthSquared() > 1) move.normalize();
    // a scripted walk (parikrama) steers instead of the stick
    if (this.auto) {
      const a = this.auto;
      const p = this.capsule.position;
      const t = a.pts[0];
      const dx = t.x - p.x;
      const dz = t.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.3) {
        a.pts.shift();
        a.best = Infinity;
        a.stuck = 0;
        if (!a.pts.length) {
          this.auto = null;
          this.setCollide(ON_FOOT);
          a.done();
        }
        move = Vector3.Zero();
      } else {
        move = new Vector3(dx / d, 0, dz / d);
        if (d < a.best - 0.02) {
          a.best = d;
          a.stuck = 0;
        } else if ((a.stuck += dt) > 1.5) {
          // snagged on something: step past it
          this.teleport(new Vector3(t.x, p.y - 0.95, t.z));
          a.stuck = 0;
        }
      }
    }

    // prana sprint
    this.pranaActive = active && this.pranaUnlocked && this.input.held("prana") && this.stamina > 0.02 && move.lengthSquared() > 0.01;
    if (this.pranaActive) this.stamina = Math.max(0, this.stamina - dt / 4);
    else this.stamina = Math.min(1, this.stamina + dt / 6);

    // Shift builds up: a brisk walk first, then breaking into a run (about a second)
    const wantRun = active && this.input.held("run") && move.lengthSquared() > 0.01;
    this.runRamp = wantRun ? Math.min(1, this.runRamp + dt / 1.1) : Math.max(0, this.runRamp - dt / 0.35);
    const rr = this.runRamp * this.runRamp * (3 - 2 * this.runRamp);
    const target = this.pranaActive ? SPEED.prana : SPEED.walk + (SPEED.run - SPEED.walk) * rr;
    // up and down steps a walk slows to one tread a step (about two steps a second); a run takes them as it comes
    const pp = this.capsule.position;
    const stairK = target < 3 && Stairs.on(pp.x, pp.z) ? 0.62 : 1;
    const desired = move.scale(Math.min(target * this.speedScale * stairK, this.speedCap));
    if (!this.auto) this.giveWay(desired);
    const accel = this.grounded ? 14 : 3;
    const k = Math.min(1, dt * accel);
    const nvx = vel.x + (desired.x - vel.x) * k;
    const nvz = vel.z + (desired.z - vel.z) * k;
    let nvy = vel.y;

    this.jumpCooldown -= dt;
    if (active && this.grounded && this.jumpCooldown <= 0 && this.input.pressed("jump")) {
      nvy = 5.2;
      this.jumpCooldown = 0.4;
    }
    // keep glued to slopes/steps a little
    if (this.grounded && nvy > 0 && this.jumpCooldown <= 0) nvy = Math.min(nvy, 2.5);
    this.body.setLinearVelocity(new Vector3(nvx, nvy, nvz));

    this.speed = Math.hypot(nvx, nvz);
    if (move.lengthSquared() > 0.01) {
      const want = Math.atan2(move.x, move.z);
      this.yaw += angleDiff(this.yaw, want) * Math.min(1, dt * 12);
    }
    this.syncModel();
    this.model.update(dt, this.grounded ? this.speed : clamp(this.speed, 0, 1));
  }

  /** People and animals block him without pushing: drop the part of his move that goes into
   *  anyone he is touching. Whoever holds his hand walks with him and never blocks. */
  private giveWay(v: Vector3) {
    const p = this.capsule.position;
    const block = (q: Vector3, r: number) => {
      const dx = q.x - p.x;
      const dz = q.z - p.z;
      const d = Math.hypot(dx, dz);
      const reach = r + 0.32;
      if (d > reach + 0.05 || d < 1e-4 || Math.abs(q.y - p.y) > 1.6) return;
      const nx = dx / d;
      const nz = dz / d;
      const into = v.x * nx + v.z * nz;
      if (into > 0) {
        v.x -= nx * into;
        v.z -= nz * into;
      }
      // already overlapping (they walked into him): ease himself out, gently
      if (d < reach - 0.04) {
        const out = Math.min(0.8, (reach - d) * 4);
        v.x -= nx * out;
        v.z -= nz * out;
      }
    };
    for (const n of Npc.all) {
      if (n.model.holdHand !== 0 || !n.collider.isEnabled()) continue;
      block(n.collider.position, 0.3);
    }
    for (const o of Npc.obstacles) block(o.p, o.r);
  }

  private auto: { pts: Vector3[]; done: () => void; best: number; stuck: number } | null = null;

  /** On a bench: where (his place on the seat), which way he faces. */
  private seat: { pos: Vector3; yaw: number } | null = null;
  /** getting up off a bench (PersonModel.upFromBench), then a step clear of it */
  private benchUp = false;

  /** Sitting on a floor (an asana, a durrie, the havan's vedi), or stepping onto the spot to: which way he faces. */
  private floorSit: { yaw: number } | null = null;
  /** The last little step onto the spot before sitting down: from, to (feet), turning from yaw0 to yaw. */
  private align: { from: Vector3; to: Vector3; yaw0: number; yaw: number; t: number; secs: number; step: number; done: () => void } | null = null;

  /** walking over to sit down on a floor (sitOnFloor) */
  private goingToSit = false;
  /** The place on a bench he is walking to, to sit on (sitAt), till he is on it: the crowd leaves it to him. */
  private seatAim: Vector3 | null = null;

  /** The place he sits on (a bench, the hichko, the bed), or is walking to, to sit on; null otherwise. */
  get benchAim(): Vector3 | null {
    return this.seat?.pos ?? this.seatAim;
  }

  get seated() {
    return !!this.seat || !!this.floorSit || !!this.align || this.goingToSit || this.benchUp;
  }

  /** On the floor, sitting down or sat (not a bench). */
  get onFloor() {
    return !!this.floorSit;
  }

  /**
   * Sit down on a floor at `seat` (the point on its surface the seat goes), facing `yaw`, as people do: he walks to
   * where he stands to sit (a step in front of the seat), steps onto the spot turning to face the way, and sits down
   * (cross-legged; PersonModel's keys bring his seat down exactly on `seat`, the feet staying where they stood).
   * Resolves true once he is sitting (false if he got up or was taken away on the way). walk false: he starts on
   * the spot; via: points to walk through first (round a fire). Afterwards any move gets him up again (standUp), the
   * same way back up.
   */
  async sitOnFloor(seat: Vector3, yaw: number, walk = true, via: Vector3[] = []): Promise<boolean> {
    if (this.seat) this.standUp();
    if (this.floorSit || this.goingToSit) return !!this.floorSit;
    const spot = this.model.standSpot(seat, yaw);
    const here = this.feet();
    this.goingToSit = true;
    try {
      if (walk && Math.hypot(spot.x - here.x, spot.z - here.z) > 0.6) await this.walkPath([...via, new Vector3(spot.x, here.y, spot.z)]);
      else if (!walk) this.teleport(new Vector3(spot.x, seat.y - 0.05, spot.z), yaw);
    } finally {
      this.goingToSit = false;
    }
    if (this.inVehicle) return false;
    // nothing bumps him off his place while he sits (and the seat's few cm over the floor are his to step onto)
    this.setCollide(0);
    this.body.setGravityFactor(0);
    const from = this.feet();
    const to = new Vector3(spot.x, seat.y, spot.z);
    const dist = Math.hypot(to.x - from.x, to.z - from.z);
    const turn = Math.abs(angleDiff(this.yaw, yaw));
    const secs = Math.min(1.1, 0.35 + dist * 0.9 + turn * 0.18);
    this.floorSit = { yaw };
    await new Promise<void>((done) => (this.align = { from, to, yaw0: this.yaw, yaw, t: 0, secs, step: dist / secs, done }));
    if (!this.floorSit) return false;
    this.model.setPose("sit");
    await new Promise<void>((done) => {
      const obs = this.scene.onBeforeRenderObservable.add(() => {
        if (this.model.settling && this.floorSit) return;
        this.scene.onBeforeRenderObservable.remove(obs);
        done();
      });
    });
    return !!this.floorSit;
  }

  /**
   * Sit on the bench at (x, z), facing yaw; y: the floor it is built on. Sat 6 cm back from its middle, the legs fitted
   * to the seat's height over the floor under the feet (measured on his body: tests/benchSit.test.ts). As people do:
   * he walks up to where he stands in front of it (round its end if he comes from behind), turns round onto the spot
   * and sits back onto the seat, the feet staying where they stand (PersonModel.sitOnBench; he used to be put on the
   * seat already folded, in one frame). Afterwards any move gets him up again the same way (standUp).
   * top: the seat's top over y (a town bench's BENCH_TOP; the home's hichko and bed their own); walk false: put there
   * already sitting (waking on the edge of his bed). Resolves true once he is sitting.
   */
  async sitAt(x: number, z: number, yaw: number, y = 0, opt: { top?: number; walk?: boolean } = {}): Promise<boolean> {
    const fwd = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const side = new Vector3(fwd.z, 0, -fwd.x);
    const pos = new Vector3(x, y, z).add(fwd.scale(-0.06));
    const floor = Math.max(y, groundY(x + fwd.x * 0.45, z + fwd.z * 0.45));
    const seat = { h: y + (opt.top ?? BENCH_TOP) - floor + seatDropOf(this.model), full: true };
    if (opt.walk === false) {
      // (whatever he was doing gives way: the screen is dark)
      this.auto = null;
      this.align = null;
      this.floorSit = null;
      this.benchUp = false;
      this.goingToSit = false;
      this.seat = { pos, yaw };
      this.setCollide(0);
      this.body.setGravityFactor(0);
      // (teleport puts his feet 5 cm over the point given)
      this.teleport(new Vector3(pos.x, floor - 0.05, pos.z), yaw);
      this.model.seat = seat;
      this.model.setPose("bench", true);
      return true;
    }
    if (this.seat || this.floorSit || this.goingToSit || this.benchUp) return !!this.seat;
    this.model.seat = seat;
    const spot = this.model.benchSpot(new Vector3(pos.x, floor, pos.z), yaw);
    const here = this.feet();
    this.goingToSit = true;
    this.seatAim = pos;
    try {
      if (Math.hypot(spot.x - here.x, spot.z - here.z) > 0.45) {
        // round the bench's end if he is behind it or beside it, then to a step in front of the spot
        const rel = here.subtract(pos);
        const u = Vector3.Dot(rel, side), v = Vector3.Dot(rel, fwd);
        const pts: Vector3[] = [];
        if (v < 0.45) pts.push(pos.add(side.scale((u >= 0 ? 1 : -1) * 1.45)).add(fwd.scale(0.85)));
        pts.push(new Vector3(spot.x + fwd.x * 0.25, here.y, spot.z + fwd.z * 0.25));
        await this.walkPath(pts);
      }
    } finally {
      this.goingToSit = false;
      // (from here on `seat` holds it, set in this same tick, or he is not sitting after all)
      this.seatAim = null;
    }
    if (this.inVehicle || this.model.seat !== seat) return false;
    // nothing bumps him off his place while he sits (the bench's own body is under him)
    this.setCollide(0);
    this.body.setGravityFactor(0);
    const from = this.feet();
    const to = new Vector3(spot.x, floor, spot.z);
    const dist = Math.hypot(to.x - from.x, to.z - from.z);
    const turn = Math.abs(angleDiff(this.yaw, yaw));
    const secs = Math.min(1.25, 0.35 + dist * 0.9 + turn * 0.22);
    this.seat = { pos, yaw };
    await new Promise<void>((done) => (this.align = { from, to, yaw0: this.yaw, yaw, t: 0, secs, step: dist / secs, done }));
    if (!this.seat) return false;
    this.model.sitOnBench();
    await new Promise<void>((done) => {
      const obs = this.scene.onBeforeRenderObservable.add(() => {
        if (this.model.settling && this.seat) return;
        this.scene.onBeforeRenderObservable.remove(obs);
        done();
      });
    });
    return !!this.seat;
  }

  /** His body back among the world's after sitting: it collides again and falls. */
  private backInWorld() {
    this.setCollide(ON_FOOT);
    this.body.setGravityFactor(1);
  }

  standUp() {
    if (this.floorSit || this.align) {
      // up off the floor the way he sat down (his place goes over his feet: PersonModel.onShift); or not sat down yet
      this.floorSit = null;
      const a = this.align;
      this.align = null;
      if (this.seat) {
        this.seat = null;
        this.model.seat = null;
      }
      this.model.setPose("none");
      a?.done();
      this.backInWorld();
      return;
    }
    const s = this.seat;
    if (!s) return;
    this.seat = null;
    if (this.model.pose === "bench") {
      // up off the bench the way he sat down (his place goes over his feet: PersonModel.onShift), then a step clear
      this.model.upFromBench();
      this.benchUp = true;
      return;
    }
    this.model.seat = null;
    this.backInWorld();
  }

  /** Walk a path at a walking pace by itself (parikrama). Walls still stop him; people don't. */
  walkPath(pts: Vector3[]): Promise<void> {
    this.setCollide(GROUP.STATIC);
    return new Promise((done) => (this.auto = { pts: pts.map((p) => p.clone()), done, best: Infinity, stuck: 0 }));
  }

  get walkingPath() {
    return !!this.auto;
  }

  /**
   * Room for a full sashtang dandavat towards `target`: the body lying flat covers ~1.1 m behind the feet (legs)
   * to ~1.07 m in front (hands in the bow), ~0.5 m across (measured in the model studio). That strip must be
   * level ground (no step or drop), free of walls, stalls and vehicles, and nobody (`others`: people, animals,
   * including the one he bows to) may be inside it, so he never lies against or pushes anyone. Tries where he
   * stands, then a few spots a little back or to the side; returns the spot to lie down from, or null.
   */
  prostrateSpot(target: Vector3, others: Vector3[]): Vector3 | null {
    const here = this.feet();
    const dir = target.subtract(here);
    dir.y = 0;
    if (dir.lengthSquared() < 1e-4) dir.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    dir.normalize();
    const side = new Vector3(dir.z, 0, -dir.x);
    for (const back of [0, 0.6, 1.2, 1.8]) {
      for (const lat of [0, 0.8, -0.8]) {
        const spot = here.subtract(dir.scale(back)).add(side.scale(lat));
        const d = target.subtract(spot);
        d.y = 0;
        if (d.lengthSquared() < 1e-4) continue;
        d.normalize();
        if (this.roomAt(spot, d, others)) return spot;
      }
    }
    return null;
  }

  private roomAt(feet: Vector3, dir: Vector3, others: Vector3[]): boolean {
    const BACK = 1.35, FRONT = 1.2, HALF = 0.3; // the lying body, with a little margin
    const CLEAR = 0.35; // how close another body may come
    const side = new Vector3(dir.z, 0, -dir.x);
    for (const o of others) {
      const rel = o.subtract(feet);
      const along = Vector3.Dot(rel, dir), across = Math.abs(Vector3.Dot(rel, side));
      if (Math.abs(rel.y) < 1.5 && along > -BACK - CLEAR && along < FRONT + CLEAR && across < HALF + CLEAR) return false;
    }
    const engine = this.scene.getPhysicsEngine() as PhysicsEngineV2;
    const solid = GROUP.STATIC | GROUP.PROP | GROUP.CAR | GROUP.TRAFFIC;
    // level ground under the whole body: no step up, no step down, no gap
    for (let a = -BACK; a <= FRONT + 1e-3; a += 0.4) {
      for (const l of [-HALF, 0, HALF]) {
        const p = feet.add(dir.scale(a)).add(side.scale(l));
        engine.raycastToRef(p.add(new Vector3(0, 0.9, 0)), p.add(new Vector3(0, -0.4, 0)), this.ray, { collideWith: solid, ignoreBody: this.body });
        if (!this.ray.hasHit || Math.abs(this.ray.hitPointWorld.y - feet.y) > 0.1) return false;
      }
    }
    // nothing in the way at lying and kneeling height (walls, stalls, pots, vehicles, people's bodies)
    for (const h of [0.15, 0.55]) {
      for (const l of [-HALF, 0, HALF]) {
        const a0 = feet.add(side.scale(l)).add(new Vector3(0, h, 0));
        engine.raycastToRef(a0.subtract(dir.scale(BACK)), a0.add(dir.scale(FRONT)), this.ray, { collideWith: solid | GROUP.NPC, ignoreBody: this.body });
        if (this.ray.hasHit) return false;
      }
    }
    return true;
  }

  /** A standing pranam (palms together, head bowed) towards a point, held a few seconds. */
  async standingPranamTo(target: Vector3, seconds = 2.6): Promise<void> {
    this.yaw = Math.atan2(target.x - this.capsule.position.x, target.z - this.capsule.position.z);
    this.body.setLinearVelocity(Vector3.Zero());
    this.syncModel();
    const was = this.enabled;
    this.enabled = false;
    this.model.setPose("pranam");
    await new Promise((r) => setTimeout(r, seconds * 1000));
    this.model.setPose("none");
    this.enabled = was;
  }

  /** Turn towards a point and perform the full sashtang dandavat pranam. */
  pranamTo(target: Vector3): Promise<void> {
    this.yaw = Math.atan2(target.x - this.capsule.position.x, target.z - this.capsule.position.z);
    this.body.setLinearVelocity(Vector3.Zero());
    this.syncModel();
    return this.model.prostrate();
  }

  syncModel() {
    const p = this.capsule.position;
    this.model.root.position.set(p.x, p.y - 0.9, p.z);
    this.model.root.rotation.y = this.yaw;
  }
}
