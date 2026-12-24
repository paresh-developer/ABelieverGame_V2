import { type AbstractMesh, PhysicsEngineV2, PhysicsRaycastResult, Scene, type TransformNode, UniversalCamera, Vector3 } from "@babylonjs/core";
import { GROUP, angleDiff, clamp, lerp } from "../core/helpers";
import type { Input } from "../input/Input";
import { camBlockFraction } from "./camBlockers";

/**
 * Orbit camera that follows a target and keeps it in view: when a building, a wall, a stall or a tree's crown comes
 * between them it moves in front of it, close to Arjun (or the car), and eases back out once the view is clear. In
 * vehicles it drifts back behind the car when the mouse is idle.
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
  /** per collider: too thin to hide him (a lamp post, a sign's pole, a trunk under its crown), or the world's edge */
  private seeThrough = new WeakMap<TransformNode, boolean>();
  /** the distance actually used: in at once when something comes between, back out slowly once clear */
  private dNow = -1;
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
    const engine = this.scene.getPhysicsEngine() as PhysicsEngineV2 | null;
    if (engine) {
      // three lines from the target: the middle one and two at the camera's sides (a corner of a wall beside the
      // line still came into the picture with one), against buildings, walls, trunks and stalls
      const side = new Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw)).scale(0.35);
      for (const s of [0, 1, -1]) {
        const to = focus.subtract(dir.scale(this.distance)).add(side.scale(s));
        d = Math.min(d, this.clearTo(engine, focus, to) - 0.35);
      }
    }
    // and the trees' leafy crowns (no colliders): in front of the leaves
    const far = focus.subtract(dir.scale(this.distance));
    const f = camBlockFraction(focus.x, focus.y, focus.z, far.x, far.y, far.z);
    if (f < 1) d = Math.min(d, this.distance * f - 0.3);
    d = Math.max(0.7, d);
    if (this.dNow < 0) this.dNow = d;
    // in at once (eased in over ~8 frames, the wall stood between them all that time), out slowly
    const coming = d < this.dNow - 0.01;
    this.dNow = coming ? d : this.dNow + (d - this.dNow) * Math.min(1, dt * 2.5);
    const want = focus.subtract(dir.scale(this.dNow));
    if (want.y < 0.3) want.y = 0.3;
    const k = coming ? 1 : Math.min(1, dt * 14);
    if (this.current.lengthSquared() === 0) this.current.copyFrom(want);
    this.current.set(lerp(this.current.x, want.x, k), lerp(this.current.y, want.y, k), lerp(this.current.z, want.z, k));
    this.camera.position.copyFrom(this.current);
    this.camera.setTarget(focus);
  }

  /** How far the view goes from `from` toward `to` before something that hides him (thin posts and the world's
   *  invisible edge are looked past). */
  private clearTo(engine: PhysicsEngineV2, from: Vector3, to: Vector3) {
    const len = Vector3.Distance(from, to);
    const dir = to.subtract(from).scaleInPlace(1 / len);
    let start = 0;
    for (let n = 0; n < 4; n++) {
      engine.raycastToRef(from.add(dir.scale(start)), to, this.ray, { collideWith: GROUP.STATIC | GROUP.PROP });
      if (!this.ray.hasHit) return len;
      const at = Vector3.Distance(from, this.ray.hitPointWorld);
      const node = this.ray.body?.transformNode;
      if (!node || !this.passes(node)) return at;
      start = at + 0.3; // past it (a post is 0.1-0.3 m across)
      if (start >= len) return len;
    }
    return start;
  }

  private passes(node: TransformNode) {
    let v = this.seeThrough.get(node);
    if (v === undefined) {
      v = !!node.metadata?.bound;
      const m = node as AbstractMesh;
      if (!v && m.getBoundingInfo) {
        m.computeWorldMatrix(true);
        const b = m.getBoundingInfo().boundingBox;
        v = b.maximumWorld.x - b.minimumWorld.x < 0.45 && b.maximumWorld.z - b.minimumWorld.z < 0.45;
      }
      this.seeThrough.set(node, v);
    }
    return v;
  }

  /** Camera-relative forward on the ground plane. */
  forward() {
    return new Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
  }
  right() {
    return new Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
  }
}
