import { Mesh, MeshBuilder, PhysicsBody, PhysicsMotionType, PhysicsShapeBox, Quaternion, Scene, Vector3 } from "@babylonjs/core";
import { GROUP, angleDiff, dist2D } from "../core/helpers";
import { Driver } from "./Driver";
import { LoopSampler, RING, loopPath } from "../world/layout";
import { autoRickshaw, car, schoolBus, type CarBody, type VehicleModel } from "./VehicleModels";
import { groundY } from "../world/StreetLife";

interface TrafficCar {
  model: VehicleModel;
  collider: Mesh;
  body: PhysicsBody;
  lane: LoopSampler;
  d: number;
  speed: number;
  maxSpeed: number;
  kind: "car" | "auto" | "bus";
  driver: Driver | null;
  yaw: number;
  /** An auto with the FM radio on, loud. */
  radio: boolean;
}

/**
 * Kinematic traffic on the ring road: two lanes (Indian left-hand driving:
 * clockwise traffic keeps to the outer lane). Cars brake for anything in front.
 */
export class Traffic {
  cars: TrafficCar[] = [];
  private lanes: LoopSampler[];
  /** Positions the traffic must not hit (player, pedestrians, Dadi, player car). */
  obstacles: () => Vector3[] = () => [];
  honk: (pos: Vector3) => void = () => {};
  private honkTimer = 0;

  constructor(scene: Scene) {
    // clockwise (seen from above) on the outer lane = driving on the left, Indian style
    const outer = new LoopSampler(loopPath(RING + 2.2, 10, 8));
    const inner = new LoopSampler(loopPath(RING - 2.2, 8, 8), true);
    this.lanes = [outer, inner];
    // Indian roads: mostly white and silver, some grey, black, maroon, blue
    const colours = ["#f2f2ee", "#b8bcc0", "#f2f2ee", "#4a4f55", "#6e1423", "#1f3f7a", "#e9e9e4", "#8a9096"];
    const bodies: CarBody[] = ["hatchback", "sedan", "suv", "hatchback"];
    let carN = 0;
    let n = 0;
    for (const [li, lane] of this.lanes.entries()) {
      const count = 5;
      for (let i = 0; i < count; i++) {
        // one school bus in each lane, taking the children home
        const isBus = i === 4;
        const isAuto = !isBus && (i + li) % 2 === 0;
        const model = isBus
          ? schoolBus(scene, `schoolBus${li}`)
          : isAuto
            ? autoRickshaw(scene, `auto${n}`)
            : car(scene, bodies[carN++ % bodies.length], colours[n % colours.length], `traffic${n}`);
        const collider = MeshBuilder.CreateBox("trafficCol", { width: model.width, height: 1.4, depth: model.length }, scene);
        collider.isVisible = false;
        collider.metadata = { traffic: true };
        collider.rotationQuaternion = Quaternion.Identity();
        const body = new PhysicsBody(collider, PhysicsMotionType.ANIMATED, false, scene);
        const shape = new PhysicsShapeBox(Vector3.Zero(), Quaternion.Identity(), new Vector3(model.width, 1.4, model.length), scene);
        shape.filterMembershipMask = GROUP.TRAFFIC;
        body.shape = shape;
        body.disablePreStep = false;
        const kind = isBus ? "bus" : isAuto ? "auto" : "car";
        const driver = model.seat ? new Driver(scene, model, kind, n) : null;
        this.cars.push({ model, collider, body, lane, d: (lane.length / count) * i + li * 13, speed: 0, maxSpeed: isBus ? 6 : isAuto ? 7 : 9, kind, driver, yaw: 0, radio: false });
        n++;
      }
    }
    // the radio is on, loud, in a couple of the autos (which ones changes every visit)
    const autos = this.cars.filter((c) => c.kind === "auto").sort(() => Math.random() - 0.5);
    for (const c of autos.slice(0, Math.max(1, Math.round(autos.length / 2)))) {
      c.radio = true;
      c.driver?.setMusic(true);
    }
    this.update(0);
  }

  /** The radio auto nearest to p (and how far it is), if any. */
  nearestRadio(p: Vector3): { car: TrafficCar; d: number } | null {
    let best: { car: TrafficCar; d: number } | null = null;
    for (const c of this.cars) {
      if (!c.radio) continue;
      const d = dist2D(c.model.root.position, p);
      if (!best || d < best.d) best = { car: c, d };
    }
    return best;
  }

  meshes() {
    return this.cars.flatMap((c) => c.model.root.getChildMeshes());
  }

  update(dt: number) {
    const obs = this.obstacles();
    this.honkTimer -= dt;
    for (const c of this.cars) {
      const { pos, yaw } = c.lane.sample(c.d);
      const fwd = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
      // look ahead for obstacles
      let blocked = false;
      const ahead = pos.add(fwd.scale(4.5));
      for (const o of obs) {
        const rel = o.subtract(pos);
        const along = Vector3.Dot(rel, fwd);
        const side = Math.abs(rel.x * fwd.z - rel.z * fwd.x);
        if (along > 0 && along < 7 + c.model.length / 2 && side < 2.2) {
          blocked = true;
          if (along < 6 && this.honkTimer <= 0 && c.speed < 1) {
            this.honk(pos);
            this.honkTimer = 4 + Math.random() * 3;
          }
          break;
        }
      }
      if (!blocked) {
        for (const other of this.cars) {
          if (other === c || other.lane !== c.lane) continue;
          const gap = (other.d - c.d + c.lane.length) % c.lane.length;
          if (gap > 0 && gap < 4 + (other.model.length + c.model.length) / 2) {
            blocked = true;
            break;
          }
        }
      }
      void ahead;
      const target = blocked ? 0 : c.maxSpeed;
      c.speed += Math.sign(target - c.speed) * Math.min(Math.abs(target - c.speed), (blocked ? 14 : 3) * dt);
      c.d += c.speed * dt;
      c.model.root.position.set(pos.x, groundY(pos.x, pos.z), pos.z); // on the drawn road, not 3 cm into it
      c.model.root.rotation.y = yaw;
      if (c.driver && dt > 0) c.driver.update(dt, c.speed, angleDiff(c.yaw, yaw) / dt);
      c.yaw = yaw;
      for (const w of c.model.wheels) w.rotation.x += (c.speed * dt) / 0.3;
      c.collider.position.set(pos.x, 0.7, pos.z);
      c.collider.rotationQuaternion = Quaternion.RotationAxis(Vector3.Up(), yaw);
    }
  }

  nearestDistance(p: Vector3) {
    let best = Infinity;
    for (const c of this.cars) best = Math.min(best, dist2D(c.model.root.position, p));
    return best;
  }
}
