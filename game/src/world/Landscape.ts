import {
  Color3,
  Color4,
  DynamicTexture,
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

/**
 * What lies beyond Ratnapur:
 * - to the west, north and south, a ring of rocky hills and mountains (like the Girnar range),
 *   scrubby green below and bare rock above, hazy blue with distance;
 * - to the east, a beach of pale sand and the Arabian Sea, with swells rolling in, breaking
 *   in lines of foam, running up the wet sand and drawing back, and spray blown off the surf.
 */

/** Where the town's ground stops and the sand begins (the east edge). */
export const BEACH_X0 = 100;
/** Mean sea level. */
export const SEA_Y = -0.28;

/** The waterline wanders: the shore is a long gentle bay, not a ruler line. */
export function shoreX(z: number) {
  return 124 + 5 * Math.sin(z * 0.021 + 0.7) + 2.5 * Math.sin(z * 0.057 + 2.1);
}

/** Height of the sand (and sea bed) at x,z: flat at the town, a gentle beach, then shelving off. */
export function sandY(x: number, z: number) {
  const s = shoreX(z);
  if (x <= BEACH_X0) return 0;
  if (x < s) {
    const u = (x - BEACH_X0) / (s - BEACH_X0);
    // a low berm at the top of the beach, then the long gentle slope down to the water
    return 0.02 + 0.22 * Math.exp(-Math.pow((u - 0.18) / 0.12, 2)) - (0.02 - SEA_Y) * u;
  }
  const d = x - s;
  return Math.max(-14, SEA_Y - 0.05 * d - 0.0004 * d * d);
}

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

const SEA_VERT = `
precision highp float;
attribute vec3 position;
uniform mat4 world;
uniform mat4 viewProjection;
uniform float time;
uniform float gust;
varying vec3 vWorld;
varying float vD;
varying float vCrest;

float shoreX(float z) { return 124.0 + 5.0 * sin(z * 0.021 + 0.7) + 2.5 * sin(z * 0.057 + 2.1); }

void main() {
  vec4 w = world * vec4(position, 1.0);
  float d = w.x - shoreX(w.z);
  // long swells rolling in from the open sea, growing as they feel the bottom, gone at the shore
  float grow = smoothstep(-2.0, 25.0, d) * (1.0 - smoothstep(120.0, 400.0, d) * 0.6);
  float s1 = sin(d * 0.21 + time * 1.15 + w.z * 0.012);
  float s2 = sin(d * 0.37 - w.z * 0.05 + time * 1.7);
  float swell = (s1 * 0.16 + s2 * 0.05) * grow * (0.75 + gust * 0.5);
  // the run-up: water surges up the wet sand and drains back, once per breaking wave
  float surge = sin(time * 6.2831 / 6.5);
  float run = (0.07 + 0.06 * surge) * (1.0 - smoothstep(0.0, 30.0, d));
  w.y += swell + run;
  vWorld = w.xyz;
  vD = d;
  vCrest = s1 * grow;
  gl_Position = viewProjection * w;
}`;

const SEA_FRAG = `
precision highp float;
varying vec3 vWorld;
varying float vD;
varying float vCrest;
uniform float time;
uniform float gust;
uniform vec3 cameraPos;
uniform vec3 sunDir;
uniform vec3 sunColor;
uniform vec3 skyTop;
uniform vec3 skyHorizon;
uniform vec3 fogColor;
uniform float fogDensity;

float shoreX(float z) { return 124.0 + 5.0 * sin(z * 0.021 + 0.7) + 2.5 * sin(z * 0.057 + 2.1); }
float sandY(float x, float z) {
  float s = shoreX(z);
  if (x < s) {
    float u = (x - 100.0) / (s - 100.0);
    return 0.02 + 0.22 * exp(-pow((u - 0.18) / 0.12, 2.0)) - (0.02 + 0.28) * u;
  }
  float d = x - s;
  return max(-14.0, -0.28 - 0.05 * d - 0.0004 * d * d);
}
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < OCT; i++) { v += a * noise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
  return v;
}
// wind-driven chop: two layers moving with the breeze and across it
float chop(vec2 p) {
  vec2 wdir = vec2(-0.96, 0.28);
  float a = fbm(p * 0.45 + wdir * time * 0.55);
  float b = fbm(p * 1.1 - vec2(wdir.y, -wdir.x) * time * 0.4 + 7.3);
  return a * 0.65 + b * 0.35;
}

void main() {
  vec2 p = vWorld.xz;
  float dist = length(cameraPos - vWorld);
  // detail fades with distance so the far sea doesn't shimmer
  float detail = (0.55 + gust * 0.6) / (1.0 + dist * 0.012);
  float e = 0.08 + dist * 0.004;
  float h = chop(p);
  float hx = chop(p + vec2(e, 0.0));
  float hz = chop(p + vec2(0.0, e));
  vec3 N = normalize(vec3(-(hx - h) / e * detail - vCrest * 0.08, 1.0, -(hz - h) / e * detail));

  float bed = sandY(vWorld.x, vWorld.z);
  float depth = vWorld.y - bed;
  if (depth < 0.0) discard;

  vec3 V = normalize(cameraPos - vWorld);
  float ndv = max(dot(N, V), 0.0);
  float fres = clamp(0.02 + 0.98 * pow(1.0 - ndv, 5.0), 0.0, 1.0);
  vec3 R = reflect(-V, N);
  vec3 sky = mix(skyHorizon, skyTop, clamp(R.y * 1.6, 0.0, 1.0));

  // turquoise over sand, deepening to blue-green and then the dark open sea
  vec3 shallow = vec3(0.32, 0.66, 0.62);
  vec3 mid = vec3(0.07, 0.38, 0.44);
  vec3 deep = vec3(0.02, 0.13, 0.22);
  vec3 col = mix(shallow, mid, smoothstep(0.2, 2.5, depth));
  col = mix(col, deep, smoothstep(2.5, 10.0, depth));
  // light through the wave faces as they steepen
  col += vec3(0.05, 0.16, 0.14) * smoothstep(0.3, 1.0, vCrest) * smoothstep(60.0, 5.0, vD);
  // sand ripples and sunlight caustics seen through the shallows
  float c = noise(p * 1.8 + vec2(time * 0.3, -time * 0.2));
  col += pow(1.0 - abs(c * 2.0 - 1.0), 6.0) * 0.18 * (1.0 - smoothstep(0.1, 1.2, depth));

  col = mix(col, sky, fres * 0.9);
  float rs = max(dot(R, sunDir), 0.0);
  col += sunColor * (pow(rs, 300.0) * 3.0 + pow(rs, 30.0) * 0.12);

  // breaking waves: lines of white water rolling in towards the beach
  float lace = noise(p * vec2(0.9, 0.35) + vec2(0.0, time * 0.3));
  // sets of breakers, not ruled lines: the spacing and timing wander along the shore
  float lines = fract(vD / 9.0 + time / 6.5 + noise(vec2(vWorld.z * 0.035, 3.0)) * 0.45);
  float breaker = smoothstep(0.80, 0.93, lines) * (1.0 - smoothstep(0.93, 1.0, lines));
  breaker *= smoothstep(30.0, 10.0, vD) * smoothstep(-1.0, 3.0, vD) * (0.35 + 0.65 * lace);
  // the churned water behind each breaker
  float wash = smoothstep(0.55, 0.93, lines) * smoothstep(22.0, 2.0, vD) * smoothstep(0.5, 0.8, lace) * 0.5;
  // the frothy edge of the run-up on the sand
  float edge = (1.0 - smoothstep(0.0, 0.07, depth)) * (0.6 + 0.4 * noise(p * 3.0 + time));
  // scattered whitecaps further out when it gusts
  float caps = smoothstep(0.78, 0.9, h + gust * 0.08) * smoothstep(20.0, 60.0, vD) * gust * 0.6;
  float foam = clamp(breaker + wash + edge + caps, 0.0, 1.0);
  col = mix(col, vec3(0.93, 0.96, 0.95), foam * 0.85);

  float alpha = clamp(smoothstep(0.0, 0.05, depth) * (0.45 + depth * 0.4) + fres * 0.4 + foam * 0.6, 0.0, 0.97);
  float fog = exp(-pow(fogDensity * 0.5 * dist, 2.0));
  col = mix(fogColor, col, clamp(fog, 0.0, 1.0));
  gl_FragColor = vec4(col, alpha);
}`;

// ------------------------------------------------------------------ landscape

export class Landscape {
  private hillMat: ShaderMaterial;
  private seaMat: ShaderMaterial;
  private spray: ParticleSystem | null = null;
  private sprayAt = new Vector3(0, -50, 0);
  private t = 0;

  constructor(private scene: Scene, low: boolean) {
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
        const wet = smooth(-9, -1, d);
        const damp = smooth(-14, -6, d) * 0.35;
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
    m.material = mat;
    m.useVertexColors = true;
    m.receiveShadows = true;
    m.isPickable = false;
    m.freezeWorldMatrix();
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
        uniforms: ["world", "viewProjection", "time", "gust", "cameraPos", "sunDir", "sunColor", "skyTop", "skyHorizon", "fogColor", "fogDensity"],
        defines: [`#define OCT ${low ? 3 : 4}`],
        needAlphaBlending: true,
      },
    );
    sh.backFaceCulling = false;
    m.material = sh;
    m.isPickable = false;
    m.alphaIndex = 5;
    m.freezeWorldMatrix();
    m.alwaysSelectAsActiveMesh = true;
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
    return (this.t / 6.5) % 1;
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
