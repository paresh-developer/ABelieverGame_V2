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
    this.yaw = yaw;
    cam.yaw = yaw;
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

  /** Disable collisions and hide while driving. */
  setInVehicle(v: boolean) {
    this.inVehicle = v;
    this.shape.filterCollideMask = v ? 0 : ON_FOOT;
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
    if (!wasGrounded && this.grounded && this.airTime > 0.25) {
      const impact = -this.lastVy;
      if (impact > 9) this.onHardLanding(impact);
    }
    this.airTime = this.grounded ? 0 : this.airTime + dt;
    this.lastVy = vel.y;

    if (this.inVehicle) return;
    if (this.seat) {
      // sitting: stay put; any move (or jump) gets him up again
      this.body.setLinearVelocity(Vector3.Zero());
      const { x, y } = this.input.axis();
      if (this.enabled && (x * x + y * y > 0.2 || this.input.pressed("jump"))) this.standUp();
      this.syncModel();
      this.model.update(dt, 0);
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
          this.shape.filterCollideMask = ON_FOOT;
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
    const desired = move.scale(Math.min(target * this.speedScale, this.speedCap));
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

  /** On a bench: where, and which way he faces. */
  private seat: { pos: Vector3; yaw: number; up: Vector3 } | null = null;

  get seated() {
    return !!this.seat;
  }

  /** Sit on the bench at (x, z), facing yaw; y: the ground it stands on (0 in town). */
  sitAt(x: number, z: number, yaw: number, y = 0) {
    const fwd = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const pos = new Vector3(x, y, z).add(fwd.scale(0.06));
    this.seat = { pos, yaw, up: new Vector3(x, y + 0.1, z).add(fwd.scale(0.85)) };
    this.shape.filterCollideMask = 0;
    this.body.setGravityFactor(0);
    this.teleport(new Vector3(pos.x, y + 0.05, pos.z), yaw);
    this.model.setPose("bench");
  }

  standUp() {
    const s = this.seat;
    if (!s) return;
    this.seat = null;
    this.model.setPose("none");
    this.shape.filterCollideMask = ON_FOOT;
    this.body.setGravityFactor(1);
    this.teleport(s.up, s.yaw);
  }

  /** Walk a path at a walking pace by itself (parikrama). Walls still stop him; people don't. */
  walkPath(pts: Vector3[]): Promise<void> {
    this.shape.filterCollideMask = GROUP.STATIC;
    return new Promise((done) => (this.auto = { pts: pts.map((p) => p.clone()), done, best: Infinity, stuck: 0 }));
  }

  get walkingPath() {
    return !!this.auto;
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
