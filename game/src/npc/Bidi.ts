import { Color3, Color4, DynamicTexture, MeshBuilder, ParticleSystem, type Scene, StandardMaterial, TransformNode, Vector3, type Mesh } from "@babylonjs/core";
import type { PersonModel } from "./PersonModel";

/**
 * An old villager's bidi: a thin leaf-rolled stick between the index and middle fingers of his right hand, its tip
 * glowing (brighter as he draws on it), a thread of smoke curling up from it, and a puff from his mouth after each
 * drag. Follows the "smoker" habits of a squatting PersonModel (sitIdle "smoker"). Cheap: two tiny meshes and two
 * small particle systems that only run while the camera is within ~25 m.
 */
export class Bidi {
  private holder: TransformNode;
  private stick: Mesh;
  private ember: Mesh;
  private emberMat: StandardMaterial;
  private wisp: ParticleSystem;
  private puff: ParticleSystem;
  private mouth = new Vector3();
  private wasSmoking = false;
  private puffT = -1;
  private t = Math.random() * 10;
  private dispose: () => void;

  constructor(
    private scene: Scene,
    private model: PersonModel,
  ) {
    this.holder = new TransformNode(`${model.root.name}_bidi`, scene);
    this.stick = MeshBuilder.CreateCylinder("bidiStick", { height: 0.078, diameterTop: 0.009, diameterBottom: 0.0065, tessellation: 6 }, scene);
    const sm = new StandardMaterial("bidiMat", scene);
    sm.diffuseColor = Color3.FromHexString("#7a5a36"); // tendu leaf
    sm.specularColor = Color3.Black();
    this.stick.material = sm;
    this.stick.parent = this.holder;
    this.stick.rotation.z = -Math.PI / 2; // lies along the holder's x (across the fingers)
    this.stick.position.x = 0.03; // most of it sticks out on the thumb side
    this.ember = MeshBuilder.CreateSphere("bidiEmber", { diameter: 0.011, segments: 4 }, scene);
    this.emberMat = new StandardMaterial("bidiEmberMat", scene);
    this.emberMat.disableLighting = true;
    this.emberMat.emissiveColor = new Color3(1, 0.35, 0.08);
    this.ember.material = this.emberMat;
    this.ember.parent = this.holder;
    this.ember.position.x = 0.069;
    for (const m of [this.stick, this.ember]) {
      m.isPickable = false;
      m.doNotSyncBoundingInfo = true;
    }

    const tex = new DynamicTexture("bidiSmokeTex", 32, scene, true);
    const c = tex.getContext() as unknown as CanvasRenderingContext2D;
    const g = c.createRadialGradient(16, 16, 0, 16, 16, 16);
    g.addColorStop(0, "rgba(225,222,218,0.8)");
    g.addColorStop(0.4, "rgba(225,222,218,0.35)");
    g.addColorStop(1, "rgba(225,222,218,0)");
    c.fillStyle = g;
    c.fillRect(0, 0, 32, 32);
    tex.update();
    tex.hasAlpha = true;

    const smoke = (name: string, cap: number) => {
      const p = new ParticleSystem(name, cap, scene);
      p.particleTexture = tex;
      p.blendMode = ParticleSystem.BLENDMODE_STANDARD;
      p.gravity = new Vector3(0, 0.05, 0);
      p.minAngularSpeed = -0.8;
      p.maxAngularSpeed = 0.8;
      const col = new Color4(0.85, 0.84, 0.82, 0.45);
      p.color1 = col;
      p.color2 = new Color4(0.78, 0.78, 0.78, 0.35);
      p.colorDead = new Color4(0.8, 0.8, 0.8, 0);
      return p;
    };
    // the thread from the tip: thin, slow, curling up
    this.wisp = smoke("bidiWisp", 24);
    this.wisp.emitter = new Vector3(0, -50, 0);
    this.wisp.minSize = 0.01;
    this.wisp.maxSize = 0.018;
    this.wisp.addSizeGradient(0, 0.01);
    this.wisp.addSizeGradient(1, 0.07);
    this.wisp.minLifeTime = 1.6;
    this.wisp.maxLifeTime = 2.6;
    this.wisp.emitRate = 8;
    this.wisp.direction1 = new Vector3(-0.02, 0.1, -0.02);
    this.wisp.direction2 = new Vector3(0.02, 0.16, 0.02);
    this.wisp.minEmitPower = 0.4;
    this.wisp.maxEmitPower = 0.6;
    // the puff he blows out after a drag: forward and up from the lips, spreading
    this.puff = smoke("bidiPuff", 40);
    this.puff.emitter = new Vector3(0, -50, 0);
    this.puff.minSize = 0.03;
    this.puff.maxSize = 0.05;
    this.puff.addSizeGradient(0, 0.03);
    this.puff.addSizeGradient(1, 0.22);
    this.puff.minLifeTime = 1.4;
    this.puff.maxLifeTime = 2.4;
    this.puff.emitRate = 0;
    this.puff.minEmitPower = 0.25;
    this.puff.maxEmitPower = 0.45;
    this.wisp.start();
    this.puff.start();

    const obs = scene.onBeforeRenderObservable.add(() => this.step(scene.getEngine().getDeltaTime() / 1000));
    this.dispose = () => {
      scene.onBeforeRenderObservable.remove(obs);
      this.wisp.dispose();
      this.puff.dispose();
      tex.dispose();
      this.holder.dispose(false, true);
    };
  }

  private step(dt: number) {
    dt = Math.min(0.1, dt);
    this.t += dt;
    const m = this.model;
    if (m.root.isDisposed()) return this.dispose();
    const near = (() => {
      const cam = this.scene.activeCamera;
      return !cam || Vector3.DistanceSquared(cam.globalPosition, m.root.getAbsolutePosition()) < 625;
    })();
    const holding = m.pose === "squat";
    this.holder.setEnabled(holding);
    if (!holding) {
      this.wisp.emitRate = 0;
      this.puff.emitRate = 0;
      return;
    }
    // in the fingers: the worn body's own finger bones, else the stand-in's palm
    const at = m.skin?.between(1);
    if (at) {
      this.holder.position.copyFrom(at.pos);
      // the stick's x across the fingers (toward the thumb), tipped up a little
      const x = at.axis;
      const up = Vector3.Up();
      const z = Vector3.Cross(x, up).normalize();
      const y = Vector3.Cross(z, x).normalize();
      this.holder.rotationQuaternion = null;
      this.holder.rotation = Vector3.RotationFromAxis(x, y, z);
    } else {
      m.palmR.computeWorldMatrix(true);
      this.holder.position.copyFrom(m.palmR.getAbsolutePosition());
      this.holder.rotation.set(0, m.root.rotation.y, 0);
    }
    const move = m.sitMoveNow;
    const smoking = move?.kind === "smoke";
    // the tip glows brighter during a drag, and flickers a little
    const glow = smoking ? 1 : 0.55 + 0.1 * Math.sin(this.t * 7) * Math.sin(this.t * 2.3);
    this.emberMat.emissiveColor.set(glow, 0.22 + 0.2 * glow, 0.05);
    this.holder.computeWorldMatrix(true);
    const tip = Vector3.TransformCoordinatesFromFloatsToRef(0.07, 0, 0, this.holder.getWorldMatrix(), this.mouth);
    (this.wisp.emitter as Vector3).copyFrom(tip);
    this.wisp.emitRate = near ? (smoking ? 3 : 8) : 0;
    // the drag ends: he lowers the bidi and lets the smoke out
    if (this.wasSmoking && !smoking) this.puffT = 0;
    this.wasSmoking = smoking;
    if (this.puffT >= 0) {
      this.puffT += dt;
      m.mouthPoint(this.puff.emitter as Vector3);
      const fwd = new Vector3(Math.sin(m.root.rotation.y), 0, Math.cos(m.root.rotation.y));
      this.puff.direction1 = fwd.scale(0.5).addInPlaceFromFloats(-0.08, 0.15, -0.08);
      this.puff.direction2 = fwd.scale(0.9).addInPlaceFromFloats(0.08, 0.35, 0.08);
      this.puff.emitRate = near && this.puffT < 1.3 ? 22 * (1 - this.puffT / 1.3) : 0;
      if (this.puffT > 1.3) this.puffT = -1;
    } else this.puff.emitRate = 0;
  }
}
