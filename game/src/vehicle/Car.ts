import {
  IPhysicsCollisionEvent,
  Mesh,
  MeshBuilder,
  PhysicsBody,
  PhysicsMotionType,
  PhysicsShapeBox,
  Quaternion,
  Scene,
  Vector3,
} from "@babylonjs/core";
import { GROUP, clamp } from "../core/helpers";
import type { Input } from "../input/Input";
import { car, type VehicleModel } from "./VehicleModels";
import { groundY } from "../world/StreetLife";
import { shoreX } from "../world/coast/shoreline";

export interface CarHit {
  kind: "prop" | "person" | "static" | "traffic";
  mesh: Mesh | null;
  speed: number;
}

/** The player's arcade car. Rotation is driven directly; Havok handles collisions. */
export class Car {
  readonly chassis: Mesh;
  readonly body: PhysicsBody;
  readonly model: VehicleModel;
  speed = 0;
  yaw: number;
  driven = false;
  onHit: (hit: CarHit) => void = () => {};
  onHorn: () => void = () => {};
  readonly maxSpeed = 17;
  /** Last frame's accelerator (-1..1) and handbrake, for the engine sound. */
  throttle = 0;
  braking = false;
  private hitCooldown = new Map<unknown, number>();
  private t = 0;
  private rideY = 0;

  constructor(private scene: Scene, private input: Input, pos: Vector3, yaw: number) {
    this.yaw = yaw;
    this.chassis = MeshBuilder.CreateBox("carChassis", { width: 1.75, height: 1.3, depth: 3.8 }, scene);
    this.chassis.isVisible = false;
    this.chassis.position.set(pos.x, 0.7, pos.z);
    this.chassis.rotationQuaternion = Quaternion.RotationAxis(Vector3.Up(), yaw);
    this.body = new PhysicsBody(this.chassis, PhysicsMotionType.DYNAMIC, false, scene);
    const shape = new PhysicsShapeBox(Vector3.Zero(), Quaternion.Identity(), new Vector3(1.75, 1.3, 3.8), scene);
    shape.material = { friction: 0.1, restitution: 0.05 };
    shape.filterMembershipMask = GROUP.CAR;
    this.body.shape = shape;
    this.body.setMassProperties({ mass: 900, inertia: Vector3.Zero(), centerOfMass: new Vector3(0, -0.4, 0) });
    this.body.setCollisionCallbackEnabled(true);
    this.body.getCollisionObservable().add((ev) => this.collision(ev));

    this.model = car(scene, "hatchback", "#b3121b", "playerCar");
    this.sync();
  }

  get position() {
    return this.chassis.position;
  }

  forward() {
    return new Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
  }

  /** Where the driver steps out (left side). */
  exitPoint() {
    const left = new Vector3(-Math.cos(this.yaw), 0, Math.sin(this.yaw));
    return this.chassis.position.add(left.scale(1.7)).add(new Vector3(0, -0.6, 0));
  }

  private collision(ev: IPhysicsCollisionEvent) {
    const other = ev.collidedAgainst === this.body ? ev.collider : ev.collidedAgainst;
    const node = other?.transformNode as Mesh | undefined;
    const sp = Math.abs(this.speed);
    if (!node || sp < 1.5) return;
    // driving over the ground, kerbs and footpaths is not a crash: the old check counted a bump on
    // the ground collider at speed as hitting a wall and took health for it
    if (node.name === "groundCol" || node.metadata?.ground) return;
    // the world's invisible edge (out in the surf, and round the town): it stops the car, but there is nothing there
    // to crash into (driving into the sea took 40 health off a wall no one can see)
    if (node.metadata?.bound) return;
    const nrm = (ev as { normal?: Vector3 }).normal;
    if (nrm && Math.abs(nrm.y) > 0.7) return; // a contact from below (or above), not a side-on hit
    // how hard it is hit: the speed into the surface (a glancing scrape along a wall or a kerb's edge is no crash;
    // it used to take health many times over driving along one)
    let impact = sp;
    if (nrm) {
      const f = this.forward();
      const h = Math.hypot(nrm.x, nrm.z) || 1;
      impact = sp * Math.abs((f.x * nrm.x + f.z * nrm.z) / h);
    }
    const last = this.hitCooldown.get(node) ?? -99;
    if (this.t - last < 1.5) return;
    this.hitCooldown.set(node, this.t);
    const md = node.metadata ?? {};
    let kind: CarHit["kind"] = "static";
    if (md.breakable) kind = "prop";
    else if (md.npc) kind = "person";
    else if (md.traffic) kind = "traffic";
    if ((kind === "static" || kind === "traffic") && impact < 2.5) return; // a scrape: physics slows it, nothing more
    this.onHit({ kind, mesh: node, speed: kind === "static" || kind === "traffic" ? impact : sp });
    if (kind === "static" || kind === "traffic") this.speed *= 0.3;
  }

  update(dt: number) {
    this.t += dt;
    const vel = new Vector3();
    this.body.getLinearVelocityToRef(vel);
    const fwd = this.forward();
    // follow what physics actually did (walls stop us)
    const actual = Vector3.Dot(vel, fwd);
    if (Math.abs(actual) < Math.abs(this.speed)) this.speed = actual;

    let throttle = 0;
    let steer = 0;
    let brake = false;
    if (this.driven) {
      const a = this.input.axis();
      throttle = a.y;
      steer = a.x;
      brake = this.input.held("handbrake");
      if (this.input.pressed("horn")) this.onHorn();
    }

    this.throttle = throttle;
    this.braking = brake;
    if (throttle > 0) this.speed += (this.speed < 0 ? 14 : 6.5) * dt;
    else if (throttle < 0) this.speed -= (this.speed > 0 ? 14 : 4) * dt;
    else this.speed -= Math.sign(this.speed) * Math.min(Math.abs(this.speed), 3 * dt);
    if (brake) this.speed -= Math.sign(this.speed) * Math.min(Math.abs(this.speed), 18 * dt);
    this.speed = clamp(this.speed, -5, this.maxSpeed);
    // the wet sand and the sea: the car bogs down over the last 8 m to the water and crawls in it (it rolled on down
    // the sea bed at full speed till the world's invisible edge in the surf stopped it dead)
    const wet = this.chassis.position.x - (shoreX(this.chassis.position.z) - 8);
    if (wet > 0) {
      const cap = Math.max(1.5, 17 - wet * 2.2);
      if (Math.abs(this.speed) > cap) this.speed -= Math.sign(this.speed) * Math.min(Math.abs(this.speed) - cap, 24 * dt);
    }

    const steerAmt = steer * clamp(Math.abs(this.speed) / 5, 0, 1) * (1.5 - Math.abs(this.speed) / this.maxSpeed * 0.6);
    const yawRate = steerAmt * Math.sign(this.speed || 1) * (brake ? 1.5 : 1);
    this.yaw += yawRate * dt;

    const nf = this.forward();
    this.body.setLinearVelocity(new Vector3(nf.x * this.speed, Math.min(vel.y, 0), nf.z * this.speed));
    this.body.setAngularVelocity(Vector3.Zero());
    // impose our yaw (keep upright)
    const q = Quaternion.RotationAxis(Vector3.Up(), this.yaw);
    this.body.disablePreStep = false;
    this.chassis.rotationQuaternion = q;
    this.scene.onAfterPhysicsObservable.addOnce(() => (this.body.disablePreStep = true));
    this.sync(dt);
  }

  private sync(dt = 0) {
    const p = this.chassis.position;
    // the physics box rests with its centre 0.65 m up; the drawn road, kerbs and footpaths sit a few
    // cm above the flat collider, so the tyres ride on the visible surface (eased over a kerb)
    const want = Math.max(p.y - 0.65, groundY(p.x, p.z));
    this.rideY = dt > 0 && Math.abs(want - this.rideY) < 0.5 ? this.rideY + (want - this.rideY) * Math.min(1, dt * 14) : want;
    this.model.root.position.set(p.x, this.rideY, p.z);
    this.model.root.rotation.y = this.yaw;
    for (const w of this.model.wheels) w.rotation.x += (this.speed * dt) / 0.32;
  }
}
