import {
  Matrix, Physics6DoFConstraint, PhysicsBody, PhysicsConstraintAxis, PhysicsMotionType, PhysicsShapeBox, PhysicsShapeCapsule,
  PhysicsShapeSphere, Quaternion, TransformNode, Vector3, type PhysicsShape, type Scene,
} from "@babylonjs/core";
import { GROUP } from "../core/helpers";

/** The joints a ragdoll moves: PersonModel's own rig (the skin follows it as always). */
export interface RagdollRig {
  root: TransformNode;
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
  anL: TransformNode;
  thR: TransformNode;
  knR: TransformNode;
  anR: TransformNode;
}

/** Ragdoll bodies hit the world and each other (the arms land on the chest, not through it), never people. */
const RAGDOLL = 64;
/** At most this many at once (each is eleven bodies); others fall the scripted way. */
const MAX = 3;

interface Part {
  node: TransformNode;
  parent: number; // index into parts, -1 for the pelvis
  tn: TransformNode;
  body: PhysicsBody;
  shape: PhysicsShape;
  con: Physics6DoFConstraint | null;
}

/**
 * A fall under physics (the user's physics list: "ragdoll"). Knocked down, a person becomes eleven Havok bodies (pelvis,
 * chest, head, upper and lower arms and legs) joined at their own joints, each joint held within a human range: a
 * knee and an elbow bend one way only, a neck and a waist turn a little. The bodies start where the pose has them,
 * moving with the blow; each frame they set the joints, and the skin follows as it always does. When they come to rest
 * (or after a few seconds) the bodies go and the pose they ended in stays: that is how the person lies until they
 * get up.
 */
export class Ragdoll {
  static active = 0;
  private parts: Part[] = [];
  private t = 0;
  done = false;

  static can(scene: Scene) {
    return Ragdoll.active < MAX && !!scene.getPhysicsEngine();
  }

  constructor(private scene: Scene, private rig: RagdollRig, s: number, push: Vector3) {
    Ragdoll.active++;
    const r = rig;
    for (const n of [r.root, r.hips, r.spine, r.head, r.shL, r.elL, r.palmL, r.shR, r.elR, r.palmR, r.thL, r.knL, r.anL, r.thR, r.knR, r.anR]) n.computeWorldMatrix(true);
    const cap = (a: Vector3, b: Vector3, rad: number) => new PhysicsShapeCapsule(a, b, rad, scene);
    const len = (child: TransformNode) => child.position.clone();
    // the shapes in each joint's own frame (the limbs hang along -y to the next joint)
    // (the trunk narrower than the shoulders and hips, so no two parts start inside each other: that would throw
    // them apart)
    const hipW = Math.abs(r.thL.position.x) * 2, shW = Math.abs(r.shL.position.x) * 2;
    const pelvis = this.add(r.hips, -1, new PhysicsShapeBox(new Vector3(0, 0.03 * s, 0), Quaternion.Identity(), new Vector3(Math.max(0.12, hipW - 0.06 * s), 0.16 * s, 0.18 * s), scene), 12 * s);
    const top = r.head.position.y;
    const chest = this.add(r.spine, pelvis, new PhysicsShapeBox(new Vector3(0, top * 0.5, 0), Quaternion.Identity(), new Vector3(Math.max(0.14, shW - 0.12 * s), top * 0.8, 0.19 * s), scene), 20 * s);
    this.add(r.head, chest, new PhysicsShapeSphere(new Vector3(0, 0.1 * s, 0.01 * s), 0.1 * s, scene), 5 * s);
    for (const [sh, el, palm] of [[r.shL, r.elL, r.palmL], [r.shR, r.elR, r.palmR]]) {
      const ua = this.add(sh, chest, cap(len(el).scale(0.15), len(el).scale(0.85), 0.042 * s), 2.5 * s);
      this.add(el, ua, cap(Vector3.Zero(), len(palm).scale(0.9), 0.04 * s), 1.8 * s);
    }
    for (const [th, kn, an] of [[r.thL, r.knL, r.anL], [r.thR, r.knR, r.anR]]) {
      const tg = this.add(th, pelvis, cap(len(kn).scale(0.18), len(kn).scale(0.88), 0.065 * s), 8 * s);
      this.add(kn, tg, cap(Vector3.Zero(), len(an).add(new Vector3(0, -0.03 * s, 0.04 * s)), 0.05 * s), 4 * s);
    }
    // the joints, each in the child's frame as it stands at rest (so the ranges read as the rig's own angles:
    // x is a bend, y a twist along the limb, z a swing out to the side)
    const lim: Record<string, [number, number][]> = {
      spine: [[-0.7, 0.45], [-0.45, 0.45], [-0.45, 0.45]],
      head: [[-0.7, 0.6], [-1.1, 1.1], [-0.5, 0.5]],
      sh: [[-2.6, 1.2], [-1.2, 1.2], [-1.6, 1.6]],
      el: [[-2.5, 0.05], [-0.8, 0.8], [-0.1, 0.1]],
      th: [[-2.0, 0.6], [-0.6, 0.6], [-0.8, 0.8]],
      kn: [[-0.05, 2.4], [-0.3, 0.3], [-0.1, 0.1]],
    };
    const kind = (n: TransformNode) =>
      n === r.spine ? "spine" : n === r.head ? "head" : n === r.shL || n === r.shR ? "sh" : n === r.elL || n === r.elR ? "el" : n === r.thL || n === r.thR ? "th" : "kn";
    const ANG = [PhysicsConstraintAxis.ANGULAR_X, PhysicsConstraintAxis.ANGULAR_Y, PhysicsConstraintAxis.ANGULAR_Z];
    for (const p of this.parts) {
      if (p.parent < 0) continue;
      const L = lim[kind(p.node)];
      const con = new Physics6DoFConstraint(
        { pivotA: p.node.position.clone(), pivotB: Vector3.Zero(), axisA: new Vector3(1, 0, 0), axisB: new Vector3(1, 0, 0), perpAxisA: new Vector3(0, 1, 0), perpAxisB: new Vector3(0, 1, 0), collision: false },
        [
          { axis: PhysicsConstraintAxis.LINEAR_DISTANCE, minLimit: 0, maxLimit: 0 },
          ...L.map(([lo, hi], i) => ({ axis: ANG[i], minLimit: lo, maxLimit: hi })),
        ],
        scene,
      );
      this.parts[p.parent].body.addConstraint(p.body, con);
      p.con = con;
    }
    // the blow: everyone moves with it, the legs (where a bumper strikes) a little more, and off the ground
    for (const p of this.parts) {
      const legs = p.node === r.thL || p.node === r.thR || p.node === r.knL || p.node === r.knR;
      p.body.setLinearVelocity(push.scale(legs ? 0.8 : 0.55).add(new Vector3(0, 0.8, 0)));
    }
  }

  private add(node: TransformNode, parent: number, shape: PhysicsShape, mass: number) {
    const tn = new TransformNode(`rag_${node.name}`, this.scene);
    const w = node.getWorldMatrix();
    const sc = new Vector3(), q = new Quaternion(), t = new Vector3();
    w.decompose(sc, q, t);
    tn.position.copyFrom(t);
    tn.rotationQuaternion = q;
    const body = new PhysicsBody(tn, PhysicsMotionType.DYNAMIC, false, this.scene);
    shape.filterMembershipMask = RAGDOLL;
    shape.filterCollideMask = GROUP.STATIC | GROUP.PROP | GROUP.CAR | GROUP.TRAFFIC | RAGDOLL;
    shape.material = { friction: 0.8, restitution: 0.05 };
    body.shape = shape;
    body.setMassProperties({ mass });
    body.setLinearDamping(0.15);
    body.setAngularDamping(0.6);
    this.parts.push({ node, parent, tn, body, shape, con: null });
    return this.parts.length - 1;
  }

  private q = new Quaternion();
  private inv = new Quaternion();
  private m = new Matrix();
  private v = new Vector3();

  /** The joints from the bodies; true once it has come to rest (the bodies are gone then). */
  step(dt: number) {
    if (this.done) return true;
    this.t += dt;
    const r = this.rig;
    r.root.computeWorldMatrix(true);
    let still = true;
    for (const p of this.parts) {
      const wq = p.tn.rotationQuaternion!;
      const parentNode = p.node.parent as TransformNode;
      // its rotation in the parent joint's frame (the parent was set just before: the parts are in rig order)
      parentNode.computeWorldMatrix(true);
      parentNode.getWorldMatrix().decompose(undefined, this.inv);
      this.inv.invertInPlace();
      this.inv.multiplyToRef(wq, this.q);
      if (p.node.rotationQuaternion) p.node.rotationQuaternion.copyFrom(this.q); // (the thighs are quaternions)
      else this.q.toEulerAnglesToRef(p.node.rotation);
      if (p.parent < 0) {
        parentNode.getWorldMatrix().invertToRef(this.m);
        Vector3.TransformCoordinatesToRef(p.tn.position, this.m, p.node.position);
      }
      p.node.computeWorldMatrix(true);
      p.body.getLinearVelocityToRef(this.v);
      if (this.v.lengthSquared() > 0.04) still = false;
    }
    if ((this.t > 1.2 && still) || this.t > 4) this.dispose();
    return this.done;
  }

  dispose() {
    if (this.done) return;
    this.done = true;
    Ragdoll.active--;
    for (const p of this.parts) p.con?.dispose();
    for (const p of this.parts) {
      p.body.dispose();
      p.shape.dispose();
      p.tn.dispose();
    }
    this.parts = [];
  }
}
