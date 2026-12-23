import {
  Color4,
  DynamicTexture,
  Mesh,
  ParticleSystem,
  Scene,
  StandardMaterial,
  Color3,
  Texture,
  Vector3,
  VertexData,
} from "@babylonjs/core";

/**
 * The evening sea breeze. It blows in off the sea (east) towards the hills, never steady:
 * a slow swell in strength, with gusts that arrive, peak and die away over a few seconds.
 * Everything that moves in the wind reads `Wind.gust` (0 calm … 1 strong gust):
 * tree and grass sway, falling leaves, the temple dhvaja, dust on the roads, the sea's
 * ripples and the sound of it in your ears.
 */
export class Wind {
  /** Direction the air moves (unit, XZ): from the sea in the east towards the west. */
  static readonly dirX = -0.96;
  static readonly dirZ = 0.28;
  static t = 0;
  static gust = 0.4;
  /** Added to the breeze by the weather (a shower's squall). */
  static extra = 0;
  private static burst = 0;
  private static burstT = 6;
  private static burstLen = 4;
  private static burstAmp = 0;

  static update(dt: number) {
    const t = (Wind.t += dt);
    // the slow breathing of the breeze
    let g = 0.34 + 0.12 * Math.sin(t * 0.17) + 0.08 * Math.sin(t * 0.41 + 1.3) + 0.05 * Math.sin(t * 1.13 + 0.4);
    // gusts: now and then a stronger push that builds for a second and fades over a few
    Wind.burstT -= dt;
    if (Wind.burstT <= 0) {
      Wind.burstT = 7 + Math.random() * 12;
      Wind.burstLen = 3 + Math.random() * 3;
      Wind.burstAmp = 0.25 + Math.random() * 0.4;
      Wind.burst = 0;
    }
    if (Wind.burst < Wind.burstLen) {
      Wind.burst += dt;
      const u = Math.min(1, Wind.burst / Wind.burstLen);
      const env = u < 0.25 ? Math.sin((u / 0.25) * Math.PI * 0.5) : Math.pow(1 - (u - 0.25) / 0.75, 1.6);
      // a gust is never smooth: it flutters
      g += Wind.burstAmp * env * (0.85 + 0.15 * Math.sin(t * 7.3));
    }
    g += Wind.extra;
    Wind.gust = Number.isFinite(g) ? Math.max(0.05, Math.min(1, g)) : 0.4;
  }
}

/**
 * The saffron dhvaja on the shikhara, flapping in the breeze: a small cloth grid whose
 * vertices are moved on the CPU each frame (40 vertices, nothing on a phone).
 */
export class Dhvaja {
  private mesh: Mesh;
  private pos: Float32Array;
  private readonly NU = 10;
  private readonly NV = 4;
  private hoist: Vector3;

  constructor(scene: Scene, old: Mesh) {
    // the old rigid triangle flag sat with its centre 0.9 m out from the pole
    const p = old.computeWorldMatrix(true).getTranslation();
    this.hoist = new Vector3(p.x - 0.9, p.y, p.z);
    const m = old.material;
    old.dispose();
    const pos: number[] = [];
    const idx: number[] = [];
    const uv: number[] = [];
    for (let i = 0; i < this.NU; i++)
      for (let j = 0; j < this.NV; j++) {
        pos.push(0, 0, 0);
        uv.push(i / (this.NU - 1), j / (this.NV - 1));
      }
    for (let i = 0; i < this.NU - 1; i++)
      for (let j = 0; j < this.NV - 1; j++) {
        const a = i * this.NV + j;
        idx.push(a, a + this.NV, a + 1, a + 1, a + this.NV, a + this.NV + 1);
      }
    this.mesh = new Mesh("dhvaja", scene);
    const vd = new VertexData();
    vd.positions = pos;
    vd.indices = idx;
    vd.uvs = uv;
    vd.normals = pos.slice();
    vd.applyToMesh(this.mesh, true);
    let mat = m as StandardMaterial | null;
    if (!mat) {
      mat = new StandardMaterial("dhvajaMat", scene);
      mat.diffuseColor = new Color3(1, 0.55, 0.1);
    }
    mat.backFaceCulling = false;
    mat.twoSidedLighting = true;
    this.mesh.material = mat;
    this.mesh.alwaysSelectAsActiveMesh = true;
    this.pos = new Float32Array(pos);
    this.update(0);
  }

  update(t: number) {
    const g = Wind.gust;
    const L = 2.0;
    const H = 1.15;
    const dx = Wind.dirX;
    const dz = Wind.dirZ;
    // horizontal perpendicular to the wind
    const px = -dz;
    const pz = dx;
    const P = this.pos;
    for (let i = 0; i < this.NU; i++) {
      const u = i / (this.NU - 1);
      // travelling waves down the cloth, bigger and faster in a gust; the tip whips
      const wave = Math.sin(u * 7.5 - t * (6 + g * 7)) * (0.06 + 0.22 * g) * u + Math.sin(u * 13 - t * 11) * 0.04 * u * g;
      // when the breeze drops the cloth sags against the pole
      const droop = (1 - g) * u * u * 0.9;
      const reach = L * u * (0.75 + 0.25 * g);
      for (let j = 0; j < this.NV; j++) {
        const v = j / (this.NV - 1) - 0.5;
        const h = H * v * (1 - u * 0.92); // a pennant: tapers to a point
        const k = (i * this.NV + j) * 3;
        P[k] = this.hoist.x + dx * reach + px * wave;
        P[k + 1] = this.hoist.y + h - droop + Math.sin(u * 5 - t * 8) * 0.03 * g;
        P[k + 2] = this.hoist.z + dz * reach + pz * wave;
      }
    }
    this.mesh.updateVerticesData("position", P, false, false);
    const nrm = new Float32Array(P.length);
    VertexData.ComputeNormals(P, this.mesh.getIndices()!, nrm);
    this.mesh.updateVerticesData("normal", nrm, false, false);
  }
}

/**
 * Dust lifted off the roads and open ground in the stronger gusts, around wherever the
 * player is. Low and soft, drifting downwind, gone in a couple of seconds.
 */
export class WindDust {
  private ps: ParticleSystem;
  private emitter = new Vector3(0, -50, 0);

  constructor(scene: Scene, low: boolean) {
    const dot = new DynamicTexture("dustDot", { width: 32, height: 32 }, scene, false);
    const ctx = dot.getContext() as unknown as CanvasRenderingContext2D;
    const grad = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
    grad.addColorStop(0, "rgba(255,255,255,0.8)");
    grad.addColorStop(0.6, "rgba(255,255,255,0.25)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 32, 32);
    dot.hasAlpha = true;
    dot.update();
    const ps = new ParticleSystem("windDust", low ? 24 : 70, scene);
    ps.particleTexture = dot as unknown as Texture;
    ps.color1 = new Color4(0.78, 0.66, 0.5, 0.22);
    ps.color2 = new Color4(0.7, 0.6, 0.46, 0.14);
    ps.colorDead = new Color4(0.7, 0.6, 0.46, 0);
    ps.minSize = 0.5;
    ps.maxSize = 1.6;
    ps.minLifeTime = 1.2;
    ps.maxLifeTime = 2.6;
    ps.minEmitPower = 1;
    ps.maxEmitPower = 2.5;
    ps.minAngularSpeed = -1.5;
    ps.maxAngularSpeed = 1.5;
    ps.direction1 = new Vector3(Wind.dirX * 1.6, 0.15, Wind.dirZ * 1.6 - 0.3);
    ps.direction2 = new Vector3(Wind.dirX * 2.4, 0.6, Wind.dirZ * 2.4 + 0.3);
    ps.gravity = new Vector3(0, -0.15, 0);
    ps.createBoxEmitter(ps.direction1, ps.direction2, new Vector3(-9, 0.05, -9), new Vector3(9, 0.4, 9));
    ps.emitter = this.emitter;
    ps.emitRate = 0;
    ps.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    ps.start();
    this.ps = ps;
  }

  update(focus: Vector3, sheltered: boolean) {
    // upwind of the player, so the dust blows past
    this.emitter.set(focus.x - Wind.dirX * 6, Math.max(0, focus.y - 0.9), focus.z - Wind.dirZ * 6);
    const g = Wind.gust;
    this.ps.emitRate = sheltered ? 0 : Math.max(0, g - 0.55) * 90;
  }
}
