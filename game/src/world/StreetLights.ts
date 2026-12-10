import { Color3, Constants, DynamicTexture, Matrix, Mesh, MeshBuilder, PointLight, Scene, StandardMaterial, Vector3 } from "@babylonjs/core";

/** Where each lamp's head hangs (the light comes from here). */
export interface LampSpot {
  head: Vector3;
}

const WARM = new Color3(1, 0.78, 0.5);

/** The one material all lamp bulbs share (made before the town's meshes are merged). */
export function streetBulbMaterial(scene: Scene) {
  const m = new StandardMaterial("streetBulbMat", scene);
  m.diffuseColor = new Color3(0.85, 0.84, 0.8);
  m.specularColor = new Color3(0.3, 0.3, 0.3);
  return m;
}

/**
 * The street lamps' night light, kept cheap enough for phones:
 * - every bulb shares one material, so switching them on is one colour change (bright enough to
 *   bloom on medium and high graphics);
 * - each lamp throws a soft pool of light on the ground: one thin-instanced, additive disc mesh
 *   (one draw call for the whole town);
 * - one real point light follows the lamp nearest the player, so Arjun, cars and walls near him
 *   are lit by it. It fades out half-way between two lamps before it moves, so it never pops.
 * By day the pools and the light are off (no cost).
 */
export class StreetLights {
  private pools: Mesh;
  private poolMat: StandardMaterial;
  private light: PointLight;
  private level = -1;

  constructor(
    scene: Scene,
    readonly spots: LampSpot[],
    /** Shared by every bulb (see {@link streetBulbMaterial}). */
    readonly bulbMat: StandardMaterial,
  ) {

    // soft round pool: bright under the lamp, gone by the edge
    const tex = new DynamicTexture("lampPoolTex", { width: 128, height: 128 }, scene, true);
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, "rgb(255,214,150)");
    g.addColorStop(0.35, "rgb(150,112,70)");
    g.addColorStop(0.7, "rgb(40,28,16)");
    g.addColorStop(1, "rgb(0,0,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    tex.update();
    this.poolMat = new StandardMaterial("lampPoolMat", scene);
    this.poolMat.diffuseColor = Color3.Black();
    this.poolMat.specularColor = Color3.Black();
    this.poolMat.emissiveTexture = tex;
    this.poolMat.disableLighting = true;
    this.poolMat.alphaMode = Constants.ALPHA_ADD;
    this.poolMat.alpha = 0;
    this.poolMat.backFaceCulling = false;
    this.poolMat.zOffset = -2;

    this.pools = MeshBuilder.CreateGround("lampPool", { width: 1, height: 1 }, scene);
    this.pools.material = this.poolMat;
    this.pools.isPickable = false;
    const R = 11; // pool diameter (m)
    const ms = spots.map((s) => Matrix.Scaling(R, 1, R).multiply(Matrix.Translation(s.head.x, 0.075, s.head.z)));
    const buf = new Float32Array(ms.length * 16);
    ms.forEach((m, i) => m.copyToArray(buf, i * 16));
    this.pools.thinInstanceSetBuffer("matrix", buf, 16, true);
    this.pools.setEnabled(false);

    this.light = new PointLight("streetLampLight", Vector3.Zero(), scene);
    this.light.diffuse = WARM;
    this.light.specular = WARM.scale(0.25);
    this.light.range = 11;
    this.light.intensity = 0;
    this.light.setEnabled(false);
    this.setLevel(0);
  }

  /** 0 = off (day) .. 1 = fully on (night). */
  setLevel(v: number) {
    const lv = Math.max(0, Math.min(1, v));
    if (Math.abs(lv - this.level) < 0.002) return;
    this.level = lv;
    const on = lv > 0.01;
    // off: plain lit glass; on: a warm glow strong enough to bloom
    this.bulbMat.emissiveColor = on ? WARM.scale(0.4 + lv * 2.6) : new Color3(0.1, 0.1, 0.09);
    this.bulbMat.disableLighting = lv > 0.5;
    this.pools.setEnabled(on);
    this.poolMat.alpha = lv * 0.85;
    if (this.light.isEnabled() !== on) this.light.setEnabled(on);
  }

  /** Put the one real light on the lamp nearest the player. */
  update(focus: Vector3) {
    if (this.level <= 0.01 || this.spots.length === 0) return;
    let d1 = Infinity, d2 = Infinity, best: LampSpot | null = null;
    for (const s of this.spots) {
      const dx = s.head.x - focus.x, dz = s.head.z - focus.z;
      const d = Math.sqrt(dx * dx + dz * dz);
      if (d < d1) {
        d2 = d1;
        d1 = d;
        best = s;
      } else if (d < d2) d2 = d;
    }
    if (!best) return;
    this.light.position.set(best.head.x, best.head.y - 0.35, best.head.z);
    // fades as the next lamp gets as near as this one (and with distance), so the hand-over is dark
    const handOver = Math.min(1, (d2 - d1) / 4);
    const near = Math.max(0, 1 - d1 / 14);
    this.light.intensity = this.level * 1.1 * handOver * near;
  }
}
