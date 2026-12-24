import {
  Color3,
  Color4,
  DirectionalLight,
  DynamicTexture,
  HemisphericLight,
  Mesh,
  ParticleSystem,
  PhysicsShapeType,
  Scene,
  ShaderMaterial,
  StandardMaterial,
  Texture,
  Vector3,
  VertexData,
} from "@babylonjs/core";
import { addStatic } from "../core/helpers";
import { HILL, HILL_GAP, TRAIL_HALF, hillsY, nearTrail, smooth, terrainY, vnoise } from "./Terrain";
import { Wind } from "./Wind";
import { BEACH_X0, ROCKS, SEA_Y, WAVE_PERIOD, sandY, shoreX } from "./coast/shoreline";
import { SEA_FRAG, SEA_VERT } from "./coast/seaShader";
import { WetSandPlugin } from "./coast/wetSand";

/**
 * What lies beyond Ratnapur:
 * - to the west, north and south, a ring of rocky hills and mountains (like the Girnar range),
 *   scrubby green below and bare rock above, hazy blue with distance;
 * - to the east, a beach of pale sand and the Arabian Sea, with swells rolling in, breaking
 *   in lines of foam, running up the wet sand and drawing back, and spray blown off the surf.
 */

export { BEACH_X0, SEA_Y, sandY, shoreX } from "./coast/shoreline";

// ------------------------------------------------------------------ shaders

const HILL_VERT = `
precision highp float;
attribute vec3 position;
attribute vec3 normal;
attribute vec4 color;
uniform mat4 world;
uniform mat4 viewProjection;
varying vec3 vWorld;
varying vec3 vN;
varying vec3 vCol;
void main() {
  vec4 w = world * vec4(position, 1.0);
  vWorld = w.xyz;
  vN = normal;
  vCol = color.rgb;
  gl_Position = viewProjection * w;
}`;

const HILL_FRAG = `
precision highp float;
varying vec3 vWorld;
varying vec3 vN;
varying vec3 vCol;
uniform vec3 cameraPos;
uniform vec3 sunDir;
uniform vec3 sunColor;
uniform vec3 skyTop;
uniform vec3 skyHorizon;
uniform vec3 fogColor;
uniform float fogDensity;
float hsh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hsh(i), hsh(i + vec2(1.0, 0.0)), f.x), mix(hsh(i + vec2(0.0, 1.0)), hsh(i + vec2(1.0, 1.0)), f.x), f.y);
}
void main() {
  vec3 N = normalize(vN);
  // steep faces are bare rock, gentle ones keep their scrub and soil
  float steep = smoothstep(0.82, 0.55, N.y);
  vec3 base = mix(vCol, vec3(0.47, 0.40, 0.33) * (0.9 + 0.2 * fract(sin(dot(floor(vWorld.xz * 0.15), vec2(12.9, 78.2))) * 43758.5)), steep * 0.75);
  float dist = length(cameraPos - vWorld);
  // the flat vertex colours broken up: big patches of scrub and scree on the far ridges, and
  // close by soil, tufts and stones (faded out with distance before it can shimmer)
  base *= 0.86 + 0.28 * vn(vWorld.xz * 0.035 + vWorld.y * 0.02);
  float near = 1.0 - smoothstep(30.0, 140.0, dist);
  float g = vn(vWorld.xz * 0.8) * 0.5 + vn(vWorld.xz * 3.1) * 0.32 + hsh(floor(vWorld.xz * 8.0)) * 0.18;
  base *= mix(1.0, 0.8 + 0.4 * g, near);
  // Ratna Tekri's top terrace: laid sandstone flags in staggered courses, earth in the joints
  float dc = length(vWorld.xz - vec2(${HILL.x.toFixed(1)}, ${HILL.z.toFixed(1)}));
  float terr = (1.0 - smoothstep(${(HILL.top - 1.4).toFixed(1)}, ${(HILL.top - 0.3).toFixed(1)}, dc)) * step(${(HILL.h - 1).toFixed(1)}, vWorld.y);
  vec2 q = vWorld.xz / vec2(1.3, 0.9);
  q.x += step(1.0, mod(floor(q.y), 2.0)) * 0.5;
  vec2 fq = fract(q);
  float joint = smoothstep(0.0, 0.04, fq.x) * smoothstep(1.0, 0.96, fq.x) * smoothstep(0.0, 0.06, fq.y) * smoothstep(1.0, 0.94, fq.y);
  float flag = 0.86 + 0.2 * hsh(floor(q));
  base = mix(base, base * mix(0.6, flag, joint), terr);
  // the low evening sun rakes across the ridges: warm lit faces, cool shaded ones
  float diff = max(dot(N, sunDir), 0.0);
  float wrap = max(dot(N, sunDir) * 0.5 + 0.5, 0.0);
  vec3 shade = skyTop * (0.28 + 0.14 * N.y);
  vec3 col = base * (shade + sunColor * (diff * 1.25 + wrap * 0.12));
  // aerial perspective: distant ridges go blue-grey, then dissolve into the evening haze
  float air = 1.0 - exp(-max(dist - 150.0, 0.0) * 0.0018);
  col = mix(col, mix(skyTop * 0.8, skyHorizon, 0.4) * 0.72, air * 0.6);
  float fog = exp(-pow(fogDensity * 0.24 * dist, 2.0));
  col = mix(fogColor, col, clamp(fog, 0.0, 1.0));
  gl_FragColor = vec4(col, 1.0);
}`;

// ------------------------------------------------------------------ landscape

export class Landscape {
  private hillMat: ShaderMaterial;
  private seaMat: ShaderMaterial;
  private sandMat!: StandardMaterial;
  private wetSand!: WetSandPlugin;
  /** boats (wakes) and lamps (glints) the sea shows: set by the coast each frame */
  readonly nBoats: number;
  readonly boatA: Float32Array;
  readonly boatB: Float32Array;
  readonly lamps: Float32Array;
  static readonly N_LAMPS = 8;
  private spray: ParticleSystem | null = null;
  private sprayAt = new Vector3(0, -50, 0);
  private t = 0;

  constructor(private scene: Scene, low: boolean) {
    this.nBoats = low ? 4 : 10;
    this.boatA = new Float32Array(this.nBoats * 4);
    this.boatB = new Float32Array(this.nBoats * 4);
    this.lamps = new Float32Array(Landscape.N_LAMPS * 4);
    this.hillMat = this.hills(low);
    this.tekri(low, this.hillMat);
    this.beach(low);
    this.seaMat = this.sea(low);
    if (!low) this.spray = this.makeSpray();
  }

  /** The ring of hills: everywhere but the sea side, rising from the town's edge to high ridges. */
  private hills(low: boolean) {
    const scene = this.scene;
    // open to the sea: the hills end in headlands either side of the bay
    const gap = HILL_GAP;
    const NA = low ? 120 : 190;
    const radii: number[] = [];
    for (let r = 105; r < 700; ) {
      radii.push(r);
      r += r < 340 ? 9 : r < 500 ? 18 : 30;
    }
    const pos: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i <= NA; i++) {
      const a = gap + (i / NA) * (Math.PI * 2 - 2 * gap); // angle from +x (east)
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      for (const r of radii) {
        const x = ca * r;
        const z = sa * r;
        let y = hillsY(x, z);
        // Ratna Tekri: its own finer, walkable mesh (see tekri) lies over this one, which keeps
        // well below it there and blends back to the ridges round its foot
        const dp = Math.hypot(x - HILL.x, z - HILL.z);
        if (dp < HILL.r + 16) y = terrainY(x, z) - 6 * (1 - smooth(HILL.wall - 2, HILL.wall + 10, dp));
        pos.push(x, y, z);
        // colour: dry scrub on the lower slopes, ochre rock, pale bare rock on the crests
        const hN = y / 180;
        const scrub = [0.3, 0.43, 0.21]; // green scrub and trees on the lower slopes
        const rock = [0.5, 0.42, 0.33];
        const bare = [0.64, 0.6, 0.54];
        const k1 = smooth(0.06, 0.35, hN + (vnoise(x * 0.05, z * 0.05) - 0.5) * 0.15);
        const k2 = smooth(0.45, 0.85, hN);
        const v = 0.88 + vnoise(x * 0.08, z * 0.08) * 0.24;
        for (let c = 0; c < 3; c++) col.push((scrub[c] * (1 - k1) + rock[c] * k1) * (1 - k2) * v + bare[c] * k2 * v);
        col.push(1);
      }
    }
    const NR = radii.length;
    for (let i = 0; i < NA; i++)
      for (let j = 0; j < NR - 1; j++) {
        const a = i * NR + j;
        const b = (i + 1) * NR + j;
        idx.push(a, a + 1, b, b, a + 1, b + 1);
      }
    const m = new Mesh("hills", scene);
    const vd = new VertexData();
    vd.positions = pos;
    vd.indices = idx;
    vd.colors = col;
    const nrm: number[] = [];
    VertexData.ComputeNormals(pos, idx, nrm);
    vd.normals = nrm;
    vd.applyToMesh(m);
    const sh = new ShaderMaterial(
      "hillMat",
      scene,
      { vertexSource: HILL_VERT, fragmentSource: HILL_FRAG },
      {
        attributes: ["position", "normal", "color"],
        uniforms: ["world", "viewProjection", "cameraPos", "sunDir", "sunColor", "skyTop", "skyHorizon", "fogColor", "fogDensity"],
      },
    );
    sh.backFaceCulling = false;
    m.material = sh;
    m.isPickable = false;
    m.freezeWorldMatrix();
    m.doNotSyncBoundingInfo = true;
    return sh;
  }

  /**
   * Ratna Tekri, the picnic hill: a fine square of ground over it (2 m apart; phones 2.8 m) you can
   * walk on, with the footpath trodden bare as it winds up and paving on the terrace at the top.
   * Same shader as the hills, so the two meet without a seam; its rim sinks under them, and at its
   * foot, where it is level with the town, it tucks just under the town's ground.
   */
  private tekri(low: boolean, hillMat: ShaderMaterial) {
    const step = low ? 2.8 : 2;
    const half = HILL.wall + 10;
    const n = Math.ceil((2 * half) / step) + 1;
    const pos: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const x = HILL.x - half + i * step;
        const z = HILL.z - half + j * step;
        const dp = Math.hypot(x - HILL.x, z - HILL.z);
        let y = terrainY(x, z);
        y -= 4 * smooth(HILL.wall + 2, HILL.wall + 9, dp);
        // the town's flat ground runs to x -130 (and |z| 130): stay under it where they meet
        if (x > -131 && Math.abs(z) < 131 && y < 0.08) y = -0.08;
        pos.push(x, y, z);
        // dry grass and green scrub, the path trodden to bare red earth, paving on the top terrace
        const g = vnoise(x * 0.09, z * 0.09);
        const v = 0.9 + vnoise(x * 0.5, z * 0.5) * 0.18;
        let c = [0.34 + g * 0.26, 0.44 + g * 0.1, 0.21 + g * 0.12];
        const t = dp < HILL.r + 6 ? nearTrail(x, z) : { d: 99 };
        const path = 1 - smooth(TRAIL_HALF - 0.4, TRAIL_HALF + 0.5, t.d);
        const earth = [0.58, 0.43, 0.3];
        c = c.map((q, k) => q + (earth[k] - q) * path);
        const top = 1 - smooth(HILL.top - 1, HILL.top + 0.2, dp);
        const paving = [0.58, 0.51, 0.41]; // sandstone flags (the shader lights them ~1.4x at noon: they were near white)
        c = c.map((q, k) => q + (paving[k] - q) * top);
        col.push(c[0] * v, c[1] * v, c[2] * v, 1);
      }
    for (let j = 0; j < n - 1; j++)
      for (let i = 0; i < n - 1; i++) {
        const a = j * n + i;
        idx.push(a, a + 1, a + n, a + 1, a + n + 1, a + n); // same winding as the beach: normals up
      }
    const m = new Mesh("tekri", this.scene);
    const vd = new VertexData();
    vd.positions = pos;
    vd.indices = idx;
    vd.colors = col;
    const nrm: number[] = [];
    VertexData.ComputeNormals(pos, idx, nrm);
    vd.normals = nrm;
    vd.applyToMesh(m);
    m.material = hillMat;
    m.isPickable = false;
    m.freezeWorldMatrix();
    m.metadata = { ...(m.metadata ?? {}), ground: true }; // (driven over, not crashed into: the car's hit check skips it)
    addStatic(m, PhysicsShapeType.MESH);
  }

  /** The beach: walkable sand from the town's edge down under the sea, wet and darker near the water. */
  private beach(low: boolean) {
    const scene = this.scene;
    const xs: number[] = [];
    for (let x = BEACH_X0 - 1; x < 160; x += low ? 2 : 1.5) xs.push(x);
    for (let x = 160; x <= 300; x += 20) xs.push(x);
    const zs: number[] = [];
    for (let z = -240; z <= 240; z += low ? 5 : 3.5) zs.push(z);
    const pos: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];
    for (const z of zs)
      for (const x of xs) {
        const y = sandY(x, z) + (x > BEACH_X0 + 1 && x < shoreX(z) - 2 ? (vnoise(x * 0.4, z * 0.4) - 0.5) * 0.05 : 0);
        pos.push(x, y, z);
        const d = x - shoreX(z);
        // dry pale sand, a damp band where the waves reach, dark wet sand at the water
        // (the wet band itself, following the run-up, is drawn by WetSandPlugin)
        const wet = smooth(-4, 0, d) * 0.3;
        const damp = smooth(-14, -6, d) * 0.25;
        const v = 0.92 + vnoise(x * 0.7, z * 0.7) * 0.12;
        const dry = [0.86, 0.77, 0.6];
        const wetc = [0.56, 0.48, 0.36];
        const k = Math.min(1, wet + damp);
        for (let c = 0; c < 3; c++) col.push((dry[c] * (1 - k) + wetc[c] * k) * v);
        col.push(1);
      }
    const NX = xs.length;
    for (let j = 0; j < zs.length - 1; j++)
      for (let i = 0; i < NX - 1; i++) {
        const a = j * NX + i;
        idx.push(a, a + 1, a + NX, a + 1, a + NX + 1, a + NX);
      }
    const m = new Mesh("beach", scene);
    const vd = new VertexData();
    vd.positions = pos;
    vd.indices = idx;
    vd.colors = col;
    const nrm: number[] = [];
    VertexData.ComputeNormals(pos, idx, nrm);
    vd.normals = nrm;
    vd.applyToMesh(m);
    const mat = new StandardMaterial("sandMat", scene);
    mat.diffuseColor = Color3.White();
    mat.specularColor = new Color3(0.04, 0.04, 0.04);
    this.wetSand = new WetSandPlugin(mat);
    this.sandMat = mat;
    m.material = mat;
    m.useVertexColors = true;
    m.receiveShadows = true;
    m.isPickable = false;
    m.freezeWorldMatrix();
    m.metadata = { ...(m.metadata ?? {}), ground: true }; // (driven over, not crashed into: the car's hit check skips it)
    addStatic(m, PhysicsShapeType.MESH);
  }

  private sea(low: boolean) {
    const scene = this.scene;
    // fine near the shore (for the run-up and the swells), coarse out to the horizon
    const xs: number[] = [];
    for (let x = BEACH_X0 + 2; x < 250; x += low ? 5 : 3.5) xs.push(x);
    for (let x = 250; x <= 1100; x += 85) xs.push(x);
    const zs: number[] = [];
    for (let z = -1000; z < -260; z += 150) zs.push(z);
    for (let z = -260; z < 260; z += low ? 9 : 6) zs.push(z);
    for (let z = 260; z <= 1000; z += 150) zs.push(z);
    const pos: number[] = [];
    const idx: number[] = [];
    for (const z of zs) for (const x of xs) pos.push(x, SEA_Y, z);
    const NX = xs.length;
    for (let j = 0; j < zs.length - 1; j++)
      for (let i = 0; i < NX - 1; i++) {
        const a = j * NX + i;
        idx.push(a, a + NX, a + 1, a + 1, a + NX, a + NX + 1);
      }
    const m = new Mesh("sea", scene);
    const vd = new VertexData();
    vd.positions = pos;
    vd.indices = idx;
    vd.applyToMesh(m);
    const sh = new ShaderMaterial(
      "seaMat",
      scene,
      { vertexSource: SEA_VERT, fragmentSource: SEA_FRAG },
      {
        attributes: ["position"],
        uniforms: [
          "world", "viewProjection", "time", "gust", "cameraPos", "sunDir", "sunColor", "sunI", "ambient", "skyTop", "skyHorizon", "fogColor", "fogDensity",
          "boatA", "boatB", "rocks", "lamps",
        ],
        defines: [`#define OCT ${low ? 3 : 4}`, `#define NB ${this.nBoats}`, `#define NR ${ROCKS.length}`, `#define NL ${Landscape.N_LAMPS}`],
        needAlphaBlending: true,
      },
    );
    sh.backFaceCulling = false;
    m.material = sh;
    m.isPickable = false;
    m.alphaIndex = 5;
    m.freezeWorldMatrix();
    m.alwaysSelectAsActiveMesh = true;
    sh.setArray4("rocks", ROCKS.flatMap(([x, z, r]) => [x, z, r, 0]));
    return sh;
  }

  /** Spray thrown up where the waves break, blown inland by the breeze. */
  private makeSpray() {
    const scene = this.scene;
    const dot = new DynamicTexture("sprayDot", { width: 32, height: 32 }, scene, false);
    const ctx = dot.getContext() as unknown as CanvasRenderingContext2D;
    const grad = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
    grad.addColorStop(0, "rgba(255,255,255,0.9)");
    grad.addColorStop(0.5, "rgba(240,250,255,0.45)");
    grad.addColorStop(1, "rgba(240,250,255,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 32, 32);
    dot.hasAlpha = true;
    dot.update();
    const ps = new ParticleSystem("seaSpray", 160, scene);
    ps.particleTexture = dot as unknown as Texture;
    ps.color1 = new Color4(0.95, 0.98, 1, 0.55);
    ps.color2 = new Color4(0.85, 0.93, 0.96, 0.35);
    ps.colorDead = new Color4(0.85, 0.93, 0.96, 0);
    ps.minSize = 0.25;
    ps.maxSize = 1.1;
    ps.minLifeTime = 0.8;
    ps.maxLifeTime = 1.8;
    ps.minEmitPower = 1;
    ps.maxEmitPower = 2.6;
    ps.gravity = new Vector3(Wind.dirX * 1.5, -2.2, Wind.dirZ * 1.5);
    ps.createBoxEmitter(new Vector3(-0.6, 1, -0.3), new Vector3(0.2, 1.8, 0.3), new Vector3(0, 0, -35), new Vector3(10, 0.2, 35));
    ps.emitter = this.sprayAt;
    ps.emitRate = 0;
    ps.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    ps.start();
    return ps;
  }

  /** How close the camera / player is to the surf (0 far … 1 on the beach), for sound and spray. */
  surfNear(p: Vector3) {
    const d = Math.abs(p.x - shoreX(p.z));
    return Math.max(0, 1 - d / 90);
  }

  /** Phase of the breaking-wave cycle (0..1), shared by the shader, the spray and the sound. */
  get wavePhase() {
    return (this.t / WAVE_PERIOD) % 1;
  }

  /** The sea's clock (the swell, the breakers), for the boats bobbing on it. */
  get time() {
    return this.t;
  }

  update(dt: number, cam: Vector3, focus: Vector3, sunDir: Vector3, sunColor: Color3, skyTop: Color3, skyHorizon: Color3) {
    this.t += dt;
    const s = this.scene;
    for (const m of [this.hillMat, this.seaMat]) {
      m.setVector3("cameraPos", cam);
      m.setVector3("sunDir", sunDir);
      m.setColor3("sunColor", sunColor);
      m.setColor3("skyTop", skyTop);
      m.setColor3("skyHorizon", skyHorizon);
      m.setColor3("fogColor", s.fogColor);
      m.setFloat("fogDensity", s.fogDensity);
    }
    this.seaMat.setFloat("time", this.t);
    this.seaMat.setFloat("gust", Wind.gust);
    // the hour's light on the water: the sky's fill, and the sun by how high it stands
    const hemi = s.getLightByName("hemi") as HemisphericLight | null;
    const sun = s.getLightByName("sun") as DirectionalLight | null;
    const amb = hemi ? hemi.diffuse.scale(hemi.intensity) : new Color3(0.6, 0.6, 0.6);
    this.seaMat.setColor3("ambient", amb);
    this.seaMat.setFloat("sunI", sun ? sun.intensity * Math.max(0, Math.min(1, sunDir.y * 2.5)) : 1);
    this.seaMat.setArray4("boatA", this.boatA as unknown as number[]);
    this.seaMat.setArray4("boatB", this.boatB as unknown as number[]);
    this.seaMat.setArray4("lamps", this.lamps as unknown as number[]);
    // the wet sand: the run-up's clock, the sky it mirrors, the sky's light on it
    this.wetSand.time = this.t;
    const mirror = Color3.Lerp(skyHorizon, skyTop, 0.35);
    this.wetSand.sky = [mirror.r, mirror.g, mirror.b];
    const low = 1 - Math.max(0, Math.min(1, sunDir.y * 3));
    const lk = 0.28 * low;
    this.wetSand.lift = [skyHorizon.r * lk, skyHorizon.g * lk, skyHorizon.b * lk];
    void this.sandMat;
    if (this.spray) {
      // spray along the stretch of surf nearest the player, mostly as a wave breaks
      const near = this.surfNear(focus);
      this.sprayAt.set(shoreX(focus.z) + 4, SEA_Y, focus.z);
      const ph = this.wavePhase;
      const breaking = Math.pow(Math.max(0, Math.sin(ph * Math.PI * 2)), 3);
      this.spray.emitRate = near > 0 ? (15 + 90 * breaking) * (0.6 + Wind.gust) * Math.min(1, near * 1.6) : 0;
    }
  }
}
