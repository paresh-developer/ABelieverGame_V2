import { PhysicsEngineV2, PhysicsRaycastResult, Scene, UniversalCamera, Vector3 } from "@babylonjs/core";
import { GROUP, angleDiff, clamp, lerp } from "../core/helpers";
import type { Input } from "../input/Input";

/**
 * Orbit camera that follows a target, never clips into buildings (physics raycast),
 * and in vehicles drifts back behind the car when the mouse is idle.
 */
export class ThirdPersonCamera {
  readonly camera: UniversalCamera;
  yaw = 0;
  pitch = 0.32;
  distance = 5;
  minDist = 2.2;
  maxDist = 9;
  height = 1.55;
  private current = new Vector3();
  private idle = 0;
  private ray = new PhysicsRaycastResult();
  sensitivity = 0.0025;
  /** Cinematic override (aarti scene). */
  override: { pos: Vector3; target: Vector3 } | null = null;

  constructor(private scene: Scene, private input: Input) {
    this.camera = new UniversalCamera("cam", new Vector3(0, 3, -6), scene);
    this.camera.minZ = 0.1;
    this.camera.maxZ = 1000;
    this.camera.fov = 0.95;
    this.camera.inputs.clear();
  }

  update(dt: number, target: Vector3, followYaw: number | null) {
    if (this.override) {
      Vector3.LerpToRef(this.camera.position, this.override.pos, Math.min(1, dt * 2), this.camera.position);
      this.camera.setTarget(this.override.target);
      return;
    }
    const mx = this.input.mouseDX;
    const my = this.input.mouseDY;
    if (mx || my) this.idle = 0;
    else this.idle += dt;
    this.yaw += mx * this.sensitivity;
    this.pitch = clamp(this.pitch + my * this.sensitivity, -0.25, 1.2);
    if (this.input.wheel || this.input.zoom)
      this.distance = clamp(this.distance + this.input.wheel * 0.6 + this.input.zoom, this.minDist, this.maxDist);

    if (followYaw !== null && this.idle > 1.2) {
      this.yaw += angleDiff(this.yaw, followYaw) * Math.min(1, dt * 2.2);
      this.pitch += (0.22 - this.pitch) * Math.min(1, dt * 1.5);
    }

    const focus = target.add(new Vector3(0, this.height, 0));
    // look direction (pitch > 0 looks down, so the camera sits above and behind)
    const dir = new Vector3(Math.sin(this.yaw) * Math.cos(this.pitch), -Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch));
    let d = this.distance;
    const desired = focus.subtract(dir.scale(d));
    const engine = this.scene.getPhysicsEngine() as PhysicsEngineV2 | null;
    if (engine) {
      engine.raycastToRef(focus, desired, this.ray, { collideWith: GROUP.STATIC });
      if (this.ray.hasHit) d = Math.max(0.6, Vector3.Distance(focus, this.ray.hitPointWorld) - 0.3);
    }
    const want = focus.subtract(dir.scale(d));
    if (want.y < 0.3) want.y = 0.3;
    const k = Math.min(1, dt * 14);
    if (this.current.lengthSquared() === 0) this.current.copyFrom(want);
    this.current.set(lerp(this.current.x, want.x, k), lerp(this.current.y, want.y, k), lerp(this.current.z, want.z, k));
    this.camera.position.copyFrom(this.current);
    this.camera.setTarget(focus);
  }

  /** Camera-relative forward on the ground plane. */
  forward() {
    return new Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
  }
  right() {
    return new Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
  }
}
