import {
  Color3, Color4, Constants, DynamicTexture, Mesh, MeshBuilder, ParticleSystem, Scene, ShaderMaterial, StandardMaterial, TransformNode, Vector3, VertexData,
} from "@babylonjs/core";
import { buildShivaMurti } from "../world/ShivaMurti";
import { ridged, vnoise } from "../world/Terrain";
import { smooth } from "./PujaKit";
import { FLOOR, LINGA, MURTI, SEAT } from "./place";

/** Render layers: the world (0), the lok drawn over it (1), and the puja itself on top (2). */
export const LAYER_LOK = 1;
export const LAYER_PUJA = 2;
/** A camera layer bit of its own: once Kailash covers everything, only these are drawn (the town is not). */
export const LOK_BIT = 0x10000000;

const MOON_DIR = new Vector3(-0.42, 0.5, 0.76).normalize();

// ------------------------------------------------------------------ shaders
const BASE_VERT = `
precision highp float;
attribute vec3 position;
attribute vec4 color;
uniform mat4 world;
uniform mat4 viewProjection;
varying vec3 vW;
varying vec4 vC;
void main() {
  vec4 w = world * vec4(position, 1.0);
  vW = w.xyz;
  vC = color;
  gl_Position = viewProjection * w;
}`;

/** Moonlit snow and rock (colours baked per vertex), fading into the night haze with distance. */
const TERRAIN_FRAG = `
precision highp float;
varying vec3 vW;
varying vec4 vC;
uniform vec3 cameraPos;
uniform vec3 haze;
uniform float alpha;
uniform float time;
void main() {
  float d = length(vW - cameraPos);
  float h = 1.0 - exp(-d * 0.0065);
  vec3 c = mix(vC.rgb, haze, h * 0.85);
  // a faint shimmer on the snow under the moon
  float sp = fract(sin(dot(floor(vW.xz * 6.0), vec2(12.9898, 78.233))) * 43758.5453);
  c += vec3(0.6, 0.7, 0.9) * step(0.996, sp) * (0.5 + 0.5 * sin(time * 3.0 + sp * 40.0)) * vC.a;
  gl_FragColor = vec4(c, alpha);
}`;

const SKY_VERT = `
precision highp float;
attribute vec3 position;
uniform mat4 world;
uniform mat4 viewProjection;
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = viewProjection * world * vec4(position, 1.0);
}`;

/** Night over Kailash: deep indigo, a violet horizon, stars that twinkle, the Milky Way, the moon's glow. */
const SKY_FRAG = `
precision highp float;
varying vec3 vDir;
uniform float alpha;
uniform float time;
uniform vec3 moonDir;
float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 zen = vec3(0.015, 0.025, 0.09);
  vec3 mid = vec3(0.06, 0.07, 0.2);
  vec3 hor = vec3(0.22, 0.17, 0.33);
  vec3 c = mix(hor, mid, smoothstep(-0.05, 0.25, h));
  c = mix(c, zen, smoothstep(0.25, 0.9, h));
  // stars
  vec3 q = d * 260.0;
  vec3 cell = floor(q);
  float r = hash(cell);
  float s = step(0.988, r) * smoothstep(0.5, 0.0, length(fract(q) - 0.5));
  s *= 0.6 + 0.4 * sin(time * (1.5 + r * 3.0) + r * 60.0);
  c += vec3(0.9, 0.92, 1.0) * s * smoothstep(-0.02, 0.15, h) * 1.6;
  // the Milky Way: a soft band of dust and stars across the sky
  float band = exp(-pow(dot(d, normalize(vec3(0.35, 0.25, -0.9))) * 4.0, 2.0));
  float dust = hash(floor(d * 90.0)) * 0.5 + 0.5;
  c += vec3(0.22, 0.2, 0.32) * band * dust * smoothstep(0.0, 0.3, h) * 0.55;
  // the moon's glow
  float m = max(dot(d, moonDir), 0.0);
  c += vec3(0.5, 0.55, 0.7) * pow(m, 40.0) * 0.6 + vec3(0.18, 0.2, 0.3) * pow(m, 6.0) * 0.35;
  gl_FragColor = vec4(c, alpha);
}`;

/** Mansarovar: dark still water reflecting the sky, a path of moonlight broken by slow ripples. */
const LAKE_FRAG = `
precision highp float;
varying vec3 vW;
varying vec4 vC;
uniform vec3 cameraPos;
uniform vec3 moonDir;
uniform float alpha;
uniform float time;
void main() {
  vec3 v = normalize(vW - cameraPos);
  float rip = sin(vW.x * 0.9 + time * 0.6) * 0.5 + sin(vW.z * 1.3 - time * 0.45) * 0.5 + sin((vW.x + vW.z) * 2.7 + time) * 0.25;
  vec3 n = normalize(vec3(rip * 0.035, 1.0, rip * 0.025));
  vec3 r = reflect(v, n);
  vec3 sky = mix(vec3(0.2, 0.16, 0.3), vec3(0.03, 0.05, 0.14), smoothstep(0.0, 0.5, r.y));
  float m = pow(max(dot(r, moonDir), 0.0), 220.0) * 4.0 + pow(max(dot(r, moonDir), 0.0), 18.0) * 0.25;
  vec3 c = sky * 0.85 + vec3(0.85, 0.9, 1.0) * m;
  float fres = pow(1.0 - max(-v.y, 0.0), 3.0);
  c = mix(vec3(0.02, 0.05, 0.1), c, 0.35 + 0.65 * fres);
  gl_FragColor = vec4(c, alpha);
}`;

/** The Ganga coming down: bright ribbons of light flowing along the band, soft at the edges. */
const GANGA_FRAG = `
precision highp float;
varying vec3 vW;
varying vec4 vC;
uniform float alpha;
uniform float time;
void main() {
  float u = vC.r;   // across the ribbon 0..1
  float v = vC.g;   // along it 0..1 (sky to the jata)
  float edge = smoothstep(0.0, 0.3, u) * smoothstep(1.0, 0.7, u);
  float f = sin(v * 70.0 - time * 5.0 + u * 6.0) * 0.5 + 0.5;
  float g = sin(v * 23.0 - time * 3.1 - u * 9.0) * 0.5 + 0.5;
  vec3 c = mix(vec3(0.45, 0.75, 1.0), vec3(1.0), f * g) * (1.2 + 0.8 * f);
  float a = edge * (0.45 + 0.55 * f) * smoothstep(0.0, 0.08, v) * alpha;
  gl_FragColor = vec4(c * a, a);
}`;

/** The radiant form: made of light — a silver-blue body, a golden rim, breathing slowly. */
const RADIANT_VERT = `
precision highp float;
attribute vec3 position;
attribute vec3 normal;
uniform mat4 world;
uniform mat4 viewProjection;
varying vec3 vW;
varying vec3 vN;
void main() {
  vec4 w = world * vec4(position, 1.0);
  vW = w.xyz;
  vN = normalize(mat3(world) * normal);
  gl_Position = viewProjection * w;
}`;
const RADIANT_FRAG = `
precision highp float;
varying vec3 vW;
varying vec3 vN;
uniform vec3 cameraPos;
uniform float alpha;
uniform float time;
void main() {
  vec3 v = normalize(cameraPos - vW);
  float fres = pow(1.0 - abs(dot(normalize(vN), v)), 2.2);
  float breathe = 0.85 + 0.15 * sin(time * 1.3);
  float rise = 0.5 + 0.5 * sin(vW.y * 1.6 - time * 1.8);
  vec3 body = vec3(0.32, 0.55, 1.0) * (0.55 + 0.3 * rise);
  vec3 rim = vec3(1.0, 0.8, 0.4) * fres * 2.2;
  vec3 c = (body + rim) * breathe;
  float a = alpha * (0.38 + 0.62 * fres);
  gl_FragColor = vec4(c * a, a);
}`;

/**
 * Lok darshan for Mahadev: Kailash. As the puja deepens the sanctum opens into a moonlit night on
 * the holy mountain: snow peaks all round and Kailash itself ahead, Mansarovar far below, the Ganga
 * falling from the sky as a ribbon of light, a great snow-white Nandi, bilva trees on the ledges,
 * bhasma drifting like soft snow, clouds moving in the valley. At the aarti a radiant form of
 * Mahadev in meditation rises behind the murti, made of light, and softens back into it.
 *
 * Built only the first time it is needed and switched off when not shown. One merged mesh for all
 * the moonlit solids (colours baked), a sky dome and the lake on light shaders, a few particles.
 */
export class LokDarshan {
  readonly root: TransformNode;
  private mats: ShaderMaterial[] = [];
  private radiantMat: ShaderMaterial;
  private meshes: Mesh[] = [];
  private motes: ParticleSystem;
  private clouds: Mesh[] = [];
  private moon: Mesh;
  private platMat!: StandardMaterial;
  private k = 0;
  private radiance = 0;
  private t = 0;
  private shown = false;

  constructor(private scene: Scene, low: boolean) {
    this.root = new TransformNode("lokKailash", scene);
    const c = SEAT;

    // ---- sky
    const sky = MeshBuilder.CreateSphere("lokSky", { diameter: 340, segments: 24, sideOrientation: Mesh.BACKSIDE }, scene);
    sky.position.set(c.x, FLOOR, c.z);
    sky.material = this.shader("lokSkyMat", SKY_VERT, SKY_FRAG, ["position"]);
    sky.infiniteDistance = false;
    sky.alphaIndex = 0;
    this.add(sky);

    // ---- every moonlit solid in one mesh
    const parts: { pos: number[]; col: number[]; idx: number[] } = { pos: [], col: [], idx: [] };
    this.mountains(parts, low);
    this.kailashPeak(parts);
    this.ledges(parts);
    this.nandi(parts);
    this.trees(parts);
    const solid = new Mesh("lokSolid", scene);
    const vd = new VertexData();
    vd.positions = parts.pos;
    vd.colors = parts.col;
    vd.indices = parts.idx;
    vd.applyToMesh(solid);
    const tm = this.shader("lokTerrainMat", BASE_VERT, TERRAIN_FRAG, ["position", "color"], ["cameraPos", "haze"]);
    tm.setColor3("haze", new Color3(0.12, 0.12, 0.26));
    solid.material = tm;
    solid.alphaIndex = 2;
    this.add(solid);

    // ---- the lake far below
    const lake = MeshBuilder.CreateDisc("lokLake", { radius: 95, tessellation: 48 }, scene);
    lake.rotation.x = Math.PI / 2;
    lake.position.set(c.x, FLOOR - 27, c.z + 30);
    const lm = this.shader("lokLakeMat", BASE_VERT, LAKE_FRAG, ["position", "color"], ["cameraPos", "moonDir"]);
    lm.setVector3("moonDir", MOON_DIR);
    lake.material = lm;
    lake.alphaIndex = 1;
    this.add(lake);

    // ---- the moon: a crescent that glows (bloom)
    this.moon = MeshBuilder.CreatePlane("lokMoon", { size: 9 }, scene);
    this.moon.position.copyFrom(new Vector3(c.x, FLOOR, c.z).add(MOON_DIR.scale(150)));
    this.moon.billboardMode = Mesh.BILLBOARDMODE_ALL;
    const mt = new StandardMaterial("lokMoonMat", scene);
    const tex = new DynamicTexture("lokMoonTex", 128, scene, true);
    const g = tex.getContext() as unknown as CanvasRenderingContext2D;
    g.clearRect(0, 0, 128, 128);
    const halo = g.createRadialGradient(64, 64, 10, 64, 64, 64);
    halo.addColorStop(0, "rgba(255,255,240,0.5)");
    halo.addColorStop(1, "rgba(255,255,240,0)");
    g.fillStyle = halo;
    g.fillRect(0, 0, 128, 128);
    g.fillStyle = "rgba(255,252,235,1)";
    g.beginPath();
    g.arc(64, 64, 22, 0, Math.PI * 2);
    g.fill();
    g.globalCompositeOperation = "destination-out";
    g.beginPath();
    g.arc(74, 58, 21, 0, Math.PI * 2);
    g.fill();
    tex.update();
    tex.hasAlpha = true;
    mt.emissiveTexture = tex;
    mt.opacityTexture = tex;
    mt.emissiveColor = new Color3(2.2, 2.2, 2.0);
    mt.disableLighting = true;
    mt.fogEnabled = false;
    mt.alphaMode = Constants.ALPHA_ADD;
    this.moon.material = mt;
    this.moon.alphaIndex = 1;
    this.add(this.moon);

    // ---- clouds drifting in the valley
    const cloudTex = new DynamicTexture("lokCloudTex", 256, scene, true);
    {
      const cg = cloudTex.getContext() as unknown as CanvasRenderingContext2D;
      cg.clearRect(0, 0, 256, 256);
      for (let i = 0; i < 90; i++) {
        const x = Math.random() * 256, y = Math.random() * 256, r = 14 + Math.random() * 40;
        const gr = cg.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, "rgba(200,205,235,0.22)");
        gr.addColorStop(1, "rgba(200,205,235,0)");
        cg.fillStyle = gr;
        cg.fillRect(x - r, y - r, r * 2, r * 2);
      }
      cloudTex.update();
      cloudTex.hasAlpha = true;
    }
    for (const [y, s] of [[-9, 120], [-16, 170]] as const) {
      const cl = MeshBuilder.CreateGround("lokCloud", { width: s, height: s }, scene);
      cl.position.set(c.x, FLOOR + y, c.z + 20);
      const cm = new StandardMaterial("lokCloudMat", scene);
      cm.diffuseTexture = cloudTex;
      cm.opacityTexture = cloudTex;
      cm.emissiveColor = new Color3(0.55, 0.58, 0.75);
      cm.disableLighting = true;
      cm.fogEnabled = false;
      cm.backFaceCulling = false;
      cl.material = cm;
      this.clouds.push(cl);
      cl.alphaIndex = 3;
      this.add(cl);
    }

    // ---- the radiant form behind the murti
    const form = buildShivaMurti(scene, Vector3.Zero(), 0);
    const parts2 = form.root.getChildMeshes(false) as Mesh[];
    // the form only: not the lingam, the jaladhara or the drop in front of it
    const usable = parts2.filter((m) => m.getTotalVertices() > 0 && m.name !== "murtiDrop" && m.name !== "murtiHalo" && m.position.z < 1.0);
    for (const m of parts2) if (!usable.includes(m)) m.dispose();
    // (their materials are the town's shared ones: leave them be)
    for (const m of usable) m.computeWorldMatrix(true);
    const merged = Mesh.MergeMeshes(usable, true, true)!;
    form.root.dispose();
    this.radiantMat = this.shader("lokRadiantMat", RADIANT_VERT, RADIANT_FRAG, ["position", "normal"], ["cameraPos"]);
    this.radiantMat.alphaMode = Constants.ALPHA_ADD;
    this.radiantMat.backFaceCulling = false;
    merged.material = this.radiantMat;
    merged.scaling.setAll(5.5);
    merged.rotation.y = Math.PI;
    merged.position.set(MURTI.x, FLOOR - 2.0, MURTI.z + 12);
    merged.alphaIndex = 5;
    this.add(merged);
    merged.computeWorldMatrix(true);
    merged.refreshBoundingInfo();
    const crown = merged.getBoundingInfo().boundingBox.maximumWorld.y;

    // ---- the Ganga, from the sky into Mahadev's jata
    this.ganga(new Vector3(MURTI.x + 0.4, crown - 0.6, MURTI.z + 12.4));

    // ---- a round platform of white stone under the puja, with a ring of gold and lotus petals
    const plat = MeshBuilder.CreateCylinder("lokPlatform", { height: 0.5, diameter: 5.6, tessellation: 48 }, scene);
    plat.position.set(SEAT.x, FLOOR - 0.26, LINGA.pos.z - 0.45);
    const pt = new DynamicTexture("lokPlatTex", 512, scene, true);
    {
      const g = pt.getContext() as unknown as CanvasRenderingContext2D;
      g.fillStyle = "#d9dbe6";
      g.fillRect(0, 0, 512, 512);
      g.translate(256, 256);
      g.strokeStyle = "rgba(201,151,31,0.9)";
      g.lineWidth = 6;
      for (const r of [236, 200]) {
        g.beginPath();
        g.arc(0, 0, r, 0, Math.PI * 2);
        g.stroke();
      }
      g.fillStyle = "rgba(214,170,60,0.55)";
      for (let i = 0; i < 24; i++) {
        g.save();
        g.rotate((i / 24) * Math.PI * 2);
        g.beginPath();
        g.moveTo(0, -200);
        g.quadraticCurveTo(14, -218, 0, -234);
        g.quadraticCurveTo(-14, -218, 0, -200);
        g.fill();
        g.restore();
      }
      pt.update();
    }
    const pm = new StandardMaterial("lokPlatMat", scene);
    pm.diffuseTexture = pt;
    pm.emissiveColor = new Color3(0.2, 0.21, 0.3);
    pm.diffuseColor = new Color3(0.55, 0.56, 0.66);
    pm.specularColor = new Color3(0.2, 0.2, 0.25);
    plat.material = pm;
    this.platMat = pm;
    plat.alphaIndex = 6;
    this.add(plat);

    // ---- bhasma drifting like soft snow round the platform
    this.motes = new ParticleSystem("lokMotes", low ? 120 : 260, scene);
    const dot = new DynamicTexture("lokMoteTex", 32, scene, true);
    {
      const dg = dot.getContext() as unknown as CanvasRenderingContext2D;
      const gr = dg.createRadialGradient(16, 16, 0, 16, 16, 16);
      gr.addColorStop(0, "rgba(255,255,255,1)");
      gr.addColorStop(1, "rgba(255,255,255,0)");
      dg.fillStyle = gr;
      dg.fillRect(0, 0, 32, 32);
      dot.update();
      dot.hasAlpha = true;
    }
    this.motes.particleTexture = dot;
    this.motes.emitter = new Vector3(c.x, FLOOR + 5, c.z + 2);
    this.motes.minEmitBox = new Vector3(-7, -1, -6);
    this.motes.maxEmitBox = new Vector3(7, 2, 8);
    this.motes.minSize = 0.02;
    this.motes.maxSize = 0.06;
    this.motes.minLifeTime = 7;
    this.motes.maxLifeTime = 12;
    this.motes.emitRate = 0;
    this.motes.color1 = new Color4(0.95, 0.95, 1, 0.8);
    this.motes.color2 = new Color4(0.85, 0.88, 1, 0.6);
    this.motes.colorDead = new Color4(0.9, 0.9, 1, 0);
    this.motes.gravity = new Vector3(0, -0.12, 0);
    this.motes.direction1 = new Vector3(-0.2, -0.1, -0.1);
    this.motes.direction2 = new Vector3(0.2, 0.0, 0.1);
    this.motes.minEmitPower = 0.2;
    this.motes.maxEmitPower = 0.4;
    this.motes.blendMode = ParticleSystem.BLENDMODE_ADD;
    this.motes.renderingGroupId = LAYER_LOK;
    this.motes.start();

    for (const m of this.meshes) {
      m.renderingGroupId = LAYER_LOK;
      m.isPickable = false;
      m.layerMask = 0x0fffffff | LOK_BIT;
    }
    this.motes.layerMask = 0x0fffffff | LOK_BIT;
    this.root.setEnabled(false);
  }

  private add(m: Mesh) {
    m.parent = this.root;
    this.meshes.push(m);
  }

  private shader(name: string, vert: string, frag: string, attributes: string[], extra: string[] = []) {
    const m = new ShaderMaterial(name, this.scene, { vertexSource: vert, fragmentSource: frag }, {
      attributes,
      uniforms: ["world", "viewProjection", "alpha", "time", "moonDir", ...extra],
      needAlphaBlending: true,
    });
    m.setVector3("moonDir", MOON_DIR);
    m.setFloat("alpha", 0);
    m.backFaceCulling = false;
    m.fogEnabled = false;
    this.mats.push(m);
    return m;
  }

  // ------------------------------------------------------------------ building the land
  /** Shade a point by the moon (baked): snow above the line, dark rock below or on steep faces. */
  private shade(p: Vector3, n: Vector3, snowLine: number) {
    const lit = 0.28 + 0.85 * Math.max(0, Vector3.Dot(n, MOON_DIR));
    const steep = 1 - n.y;
    const snow = smooth((p.y - snowLine) / 6) * (1 - smooth((steep - 0.45) / 0.25));
    const rock = new Color3(0.2, 0.21, 0.27);
    const white = new Color3(0.6, 0.66, 0.86);
    const c = Color3.Lerp(rock, white, snow).scale(lit);
    return [c.r, c.g, c.b, snow];
  }

  /** Push a grid surface (rows × cols of points from fn) into the merged mesh, shaded. */
  private grid(parts: { pos: number[]; col: number[]; idx: number[] }, rows: number, cols: number, fn: (i: number, j: number) => Vector3, snowLine: number, wrap = false) {
    const base = parts.pos.length / 3;
    const pts: Vector3[] = [];
    for (let i = 0; i <= rows; i++) for (let j = 0; j <= cols; j++) pts.push(fn(i, j));
    const at = (i: number, j: number) => pts[i * (cols + 1) + j];
    for (let i = 0; i <= rows; i++) {
      for (let j = 0; j <= cols; j++) {
        const p = at(i, j);
        const a = at(Math.min(rows, i + 1), j).subtract(at(Math.max(0, i - 1), j));
        const b = at(i, wrap ? (j + 1) % (cols + 1) : Math.min(cols, j + 1)).subtract(at(i, wrap ? (j + cols) % (cols + 1) : Math.max(0, j - 1)));
        let n = Vector3.Cross(b, a).normalize();
        if (n.y < 0) n = n.scale(-1);
        parts.pos.push(p.x, p.y, p.z);
        parts.col.push(...this.shade(p, n, snowLine));
      }
    }
    for (let i = 0; i < rows; i++)
      for (let j = 0; j < cols; j++) {
        const a = base + i * (cols + 1) + j;
        const b = a + cols + 1;
        parts.idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
  }

  /** A ring of snow peaks round the valley. */
  private mountains(parts: { pos: number[]; col: number[]; idx: number[] }, low: boolean) {
    const c = SEAT;
    const rows = low ? 12 : 20;
    const cols = low ? 64 : 110;
    this.grid(parts, rows, cols, (i, j) => {
      const u = i / rows;
      const a = (j / cols) * Math.PI * 2;
      const r = 55 + u * 110;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const rise = smooth((u - 0.05) / 0.55);
      const peaks = ridged(x * 0.012 + 40, z * 0.012 - 13) * 52 + vnoise(x * 0.04, z * 0.04) * 8;
      const y = FLOOR - 28 + rise * (14 + peaks) - (1 - rise) * 2;
      return new Vector3(c.x + x, y, c.z + 30 + z);
    }, FLOOR + 6, true);
  }

  /** Kailash itself, ahead beyond the murti: the great snow dome with its banded south face and the cleft down the middle. */
  private kailashPeak(parts: { pos: number[]; col: number[]; idx: number[] }) {
    const cx = SEAT.x, cz = SEAT.z + 175;
    const H = 84, R = 50;
    const rows = 26, cols = 48;
    const base = parts.pos.length / 3;
    this.grid(parts, rows, cols, (i, j) => {
      const u = i / rows; // 0 base .. 1 top
      const a = (j / cols) * Math.PI * 2;
      // a dome with steep sides: squarish in plan (four faces), rounded top
      const sq = 1 / Math.pow(Math.pow(Math.abs(Math.cos(a)), 4) + Math.pow(Math.abs(Math.sin(a)), 4), 0.25);
      const prof = Math.sqrt(Math.max(0, 1 - Math.pow(u, 2.2)));
      // rough rock and snow cornices, not a smooth dome
      let r = R * prof * (0.75 + 0.25 * sq) * (0.94 + vnoise(a * 5 + 3, u * 9) * 0.12 + ridged(a * 3, u * 4) * 0.04);
      // the cleft down the face toward us
      const face = Math.cos(a + Math.PI / 2);
      if (face > 0.9) r -= (face - 0.9) * 40 * (1 - u);
      const y = FLOOR - 26 + Math.pow(u, 0.8) * H;
      return new Vector3(cx + Math.cos(a) * r, y, cz + Math.sin(a) * r);
    }, FLOOR + 18, true);
    // horizontal bands of rock on the south face (the layered strata)
    const n = (parts.pos.length / 3) - base;
    for (let v = 0; v < n; v++) {
      const k = base + v;
      const y = parts.pos[k * 3 + 1];
      const z = parts.pos[k * 3 + 2];
      if (z < cz && Math.sin((y - FLOOR) * 0.9) > 0.72 && y < FLOOR + 50) {
        for (let q = 0; q < 3; q++) parts.col[k * 4 + q] *= 0.55;
      }
    }
  }

  /** Snowy rocks under and round the platform, so it stands on the mountain's shoulder. */
  private ledges(parts: { pos: number[]; col: number[]; idx: number[] }) {
    const c = new Vector3(SEAT.x, FLOOR, LINGA.pos.z - 0.4);
    const rows = 14, cols = 40;
    this.grid(parts, rows, cols, (i, j) => {
      const u = i / rows;
      const a = (j / cols) * Math.PI * 2;
      const r = 2.7 + u * u * 26 + vnoise(Math.cos(a) * 3 + 7, Math.sin(a) * 3) * 1.2;
      const y = -0.08 - u * u * 30 + vnoise(Math.cos(a) * r * 0.2, Math.sin(a) * r * 0.2) * 2.5 * u;
      return new Vector3(c.x + Math.cos(a) * r, c.y + y, c.z + Math.sin(a) * r);
    }, FLOOR - 14, true);
  }

  /** A great white Nandi lying on a ledge to the left, gazing at Mahadev. */
  private nandi(parts: { pos: number[]; col: number[]; idx: number[] }) {
    const at = new Vector3(-8.5, FLOOR - 1.4, LINGA.pos.z + 6);
    const yaw = Math.atan2(MURTI.x - at.x, MURTI.z + 15 - at.z);
    const s = 2.4;
    const blob = (lx: number, ly: number, lz: number, sx: number, sy: number, sz: number) => {
      const m = MeshBuilder.CreateSphere("n", { diameter: 1, segments: 10 }, this.scene);
      m.scaling.set(sx * s, sy * s, sz * s);
      const cs = Math.cos(yaw), sn = Math.sin(yaw);
      m.position.set(at.x + (lx * cs + lz * sn) * s, at.y + ly * s, at.z + (-lx * sn + lz * cs) * s);
      m.rotation.y = yaw;
      this.absorb(parts, m, FLOOR - 100);
    };
    blob(0, 0.45, 0, 0.9, 0.7, 1.6); // body lying down
    blob(0, 0.85, 0.35, 0.55, 0.5, 0.55); // hump
    blob(0, 0.95, 0.95, 0.42, 0.45, 0.6); // head
    blob(0.18, 1.2, 0.85, 0.08, 0.28, 0.08); // horns
    blob(-0.18, 1.2, 0.85, 0.08, 0.28, 0.08);
    blob(0.4, 0.15, 0.6, 0.28, 0.2, 0.6); // folded legs
    blob(-0.4, 0.15, 0.6, 0.28, 0.2, 0.6);
    blob(0, 0.6, 0.3, 0.7, 0.2, 0.35); // garland (shaded with the body)
  }

  /** Bilva trees on the ledges below. */
  private trees(parts: { pos: number[]; col: number[]; idx: number[] }) {
    const spots = [[-5.5, -3.2, 2], [6.5, -4.5, 4], [-9, -6, -3], [9.5, -7, -2], [4, -2.8, -4.5], [-3.8, -3.5, 10]];
    for (const [x, y, z] of spots) {
      const base = new Vector3(SEAT.x + x, FLOOR + y, LINGA.pos.z + z);
      const trunk = MeshBuilder.CreateCylinder("t", { height: 2.2, diameterTop: 0.15, diameterBottom: 0.3, tessellation: 7 }, this.scene);
      trunk.position.copyFrom(base).addInPlaceFromFloats(0, 1.1, 0);
      this.absorb(parts, trunk, FLOOR + 100, new Color3(0.18, 0.13, 0.1));
      for (let k = 0; k < 7; k++) {
        const cnp = MeshBuilder.CreateIcoSphere("c", { radius: 0.55 + (k % 3) * 0.18, subdivisions: 2, flat: false }, this.scene);
        cnp.position.copyFrom(base).addInPlaceFromFloats(Math.cos(k * 2.3) * 0.75, 2.2 + (k % 3) * 0.4, Math.sin(k * 2.3) * 0.75);
        cnp.scaling.y = 0.8;
        this.absorb(parts, cnp, FLOOR + 100, new Color3(0.13, 0.27, 0.15), true);
      }
    }
  }

  /** Bake a temporary mesh into the merged one (white unless a colour is given), then dispose it. */
  private absorb(parts: { pos: number[]; col: number[]; idx: number[] }, m: Mesh, snowLine: number, tint?: Color3, leafy = false) {
    m.computeWorldMatrix(true);
    const p = m.getVerticesData("position")!;
    const nr = m.getVerticesData("normal")!;
    const ix = m.getIndices()!;
    const W = m.getWorldMatrix();
    const base = parts.pos.length / 3;
    for (let i = 0; i < p.length; i += 3) {
      const wp = Vector3.TransformCoordinates(new Vector3(p[i], p[i + 1], p[i + 2]), W);
      const wn = Vector3.TransformNormal(new Vector3(nr[i], nr[i + 1], nr[i + 2]), W).normalize();
      parts.pos.push(wp.x, wp.y, wp.z);
      // soft moonlight (wrapped), and leaves each a little different
      const lit = 0.42 + 0.5 * (0.5 + 0.5 * Vector3.Dot(wn, MOON_DIR)) + (leafy ? (Math.sin(wp.x * 31 + wp.y * 17 + wp.z * 13) * 0.5) * 0.18 : 0);
      const c = tint ? tint.scale(lit) : new Color3(0.8, 0.82, 0.9).scale(lit);
      parts.col.push(c.r, c.g, c.b, tint ? 0 : 0.3);
      void snowLine;
    }
    for (const i of ix) parts.idx.push(base + i);
    m.dispose();
  }

  /** The Ganga: a ribbon of light from high in the sky down into the radiant form's jata. */
  private ganga(end: Vector3) {
    const top = new Vector3(SEAT.x - 30, FLOOR + 80, SEAT.z + 150);
    const ctrl = new Vector3(SEAT.x + 25, FLOOR + 55, SEAT.z + 70);
    const N = 60;
    const pos: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const a = top.scale((1 - t) * (1 - t)).add(ctrl.scale(2 * t * (1 - t))).add(end.scale(t * t));
      const w = 3.2 * (1 - t) + 0.35;
      // the ribbon faces the viewer roughly (across in x, twisting a little as it falls)
      const tw = Math.sin(t * 5) * 0.6;
      const side = new Vector3(Math.cos(tw), 0, Math.sin(tw)).scale(w / 2);
      const l = a.subtract(side);
      const r = a.add(side);
      pos.push(l.x, l.y, l.z, r.x, r.y, r.z);
      col.push(0, t, 0, 1, 1, t, 0, 1);
      if (i < N) {
        const k = i * 2;
        idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
      }
    }
    const m = new Mesh("lokGanga", this.scene);
    const vd = new VertexData();
    vd.positions = pos;
    vd.colors = col;
    vd.indices = idx;
    vd.applyToMesh(m);
    const gm = this.shader("lokGangaMat", BASE_VERT, GANGA_FRAG, ["position", "color"]);
    gm.alphaMode = Constants.ALPHA_ADD;
    m.material = gm;
    m.alphaIndex = 4;
    this.add(m);
  }

  // ------------------------------------------------------------------ showing it
  /** How far the sanctum has opened into Kailash (0 = the real sanctum .. 1 = fully there). */
  set progress(k: number) {
    this.k = k;
  }
  get progress() {
    return this.k;
  }
  /** The radiant form (0..1), at the aarti. */
  set glow(r: number) {
    this.radiance = r;
  }

  /** Everything behind is hidden: the sky and the land are fully drawn. */
  get covers() {
    return this.k > 0.74;
  }

  update(dt: number, camPos: Vector3) {
    this.t += dt;
    const on = this.k > 0.002 || this.radiance > 0.002;
    if (on !== this.shown) {
      this.shown = on;
      this.root.setEnabled(on);
      this.motes.emitRate = 0;
    }
    if (!on) return;
    // the land comes first as a translucent veil over the walls, then solid
    const land = smooth((this.k - 0.15) / 0.55);
    const sky = smooth((this.k - 0.1) / 0.5);
    for (const m of this.mats) {
      m.setFloat("time", this.t);
      m.setVector3("cameraPos", camPos);
    }
    this.mats.forEach((m) => {
      if (m === this.radiantMat) m.setFloat("alpha", smooth(this.radiance) * 0.95);
      else if (m.name === "lokSkyMat") m.setFloat("alpha", sky);
      else if (m.name === "lokGangaMat") m.setFloat("alpha", smooth((this.k - 0.4) / 0.4));
      else m.setFloat("alpha", land);
    });
    (this.moon.material as StandardMaterial).alpha = sky;
    this.platMat.alpha = land;
    for (const [i, cl] of this.clouds.entries()) {
      cl.rotation.y += dt * (i ? -0.004 : 0.006);
      (cl.material as StandardMaterial).alpha = land * 0.9;
    }
    this.motes.emitRate = land * 26;
  }

  dispose() {
    this.motes.dispose();
    this.root.dispose(false, true);
  }
}
