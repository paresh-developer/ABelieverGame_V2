import {
  Color3,
  Color4,
  DynamicTexture,
  Effect,
  Mesh,
  MeshBuilder,
  ParticleSystem,
  Scene,
  ShaderMaterial,
  StandardMaterial,
  Texture,
  TransformNode,
  Vector3,
  VertexData,
} from "@babylonjs/core";
import { collider, mat, rng } from "../core/helpers";

/**
 * "Ratna" stream: a small river in the park west of the temple.
 * Water is a custom shader (flow-mapped waves, sky reflection with Fresnel, sun glints,
 * foam at the banks, caustic shimmer, ripples where things touch it), drawn over a pebble bed.
 * Fish swim upstream, lotus pads float, diyas offered at the ghat drift downstream.
 */

// ------------------------------------------------------------------ path

/** Centre line from the gaumukh spring (north) to the culvert (south). */
const CONTROL: [number, number][] = [
  [-34, 40.5],
  [-31.5, 31],
  [-36, 21],
  [-33, 12],
  [-33, 0],
  [-36, -11],
  [-31, -22],
  [-35, -32],
  [-34, -40.5],
];
export const WATER_Y = 0.13;
const HALF_W = 2.3;

interface Sample {
  p: Vector3; // centre (y = 0)
  t: Vector3; // unit tangent (downstream)
  n: Vector3; // unit normal (to the east bank)
  w: number; // half width
  s: number; // distance along the river
}

function catmull(p0: number, p1: number, p2: number, p3: number, u: number) {
  const u2 = u * u;
  const u3 = u2 * u;
  return 0.5 * (2 * p1 + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 + (-p0 + 3 * p1 - 3 * p2 + p3) * u3);
}

export function buildSamples(step = 0.5): Sample[] {
  const pts: Vector3[] = [];
  const P = CONTROL;
  for (let i = 0; i < P.length - 1; i++) {
    const p0 = P[Math.max(0, i - 1)];
    const p1 = P[i];
    const p2 = P[i + 1];
    const p3 = P[Math.min(P.length - 1, i + 2)];
    for (let k = 0; k < 40; k++) {
      const u = k / 40;
      pts.push(new Vector3(catmull(p0[0], p1[0], p2[0], p3[0], u), 0, catmull(p0[1], p1[1], p2[1], p3[1], u)));
    }
  }
  pts.push(new Vector3(P[P.length - 1][0], 0, P[P.length - 1][1]));
  // resample at even spacing
  const out: Sample[] = [];
  let s = 0;
  let acc = 0;
  let prev = pts[0];
  out.push({ p: prev.clone(), t: Vector3.Zero(), n: Vector3.Zero(), w: HALF_W, s: 0 });
  for (let i = 1; i < pts.length; i++) {
    const d = Vector3.Distance(prev, pts[i]);
    acc += d;
    s += d;
    prev = pts[i];
    if (acc >= step) {
      acc = 0;
      out.push({ p: pts[i].clone(), t: Vector3.Zero(), n: Vector3.Zero(), w: HALF_W, s });
    }
  }
  for (let i = 0; i < out.length; i++) {
    const a = out[Math.max(0, i - 1)].p;
    const b = out[Math.min(out.length - 1, i + 1)].p;
    const t = b.subtract(a).normalize();
    out[i].t = t;
    out[i].n = new Vector3(-t.z, 0, t.x); // left of downstream (south-flowing => east)
    // gentle width variation, narrower at the spring and the culvert
    const u = out[i].s;
    const ends = Math.min(1, u / 4, (s - u) / 4);
    out[i].w = (HALF_W + Math.sin(u * 0.21) * 0.35 + Math.sin(u * 0.53 + 1) * 0.15) * (0.55 + 0.45 * ends);
  }
  return out;
}

// ------------------------------------------------------------------ shader

const VERT = `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
attribute vec2 flow;
uniform mat4 world;
uniform mat4 viewProjection;
uniform float time;
varying vec3 vWorld;
varying vec2 vUv;
varying vec2 vFlow;
void main() {
  vec4 w = world * vec4(position, 1.0);
  w.y += sin(w.x * 1.7 + time * 1.3) * 0.006 + sin(w.z * 2.3 - time * 1.9) * 0.005;
  vWorld = w.xyz;
  vUv = uv;
  vFlow = flow;
  gl_Position = viewProjection * w;
}`;

const FRAG = `
precision highp float;
varying vec3 vWorld;
varying vec2 vUv;
varying vec2 vFlow;
uniform float time;
uniform vec3 cameraPos;
uniform vec3 sunDir;
uniform vec3 sunColor;
uniform vec3 skyTop;
uniform vec3 skyHorizon;
uniform vec3 fogColor;
uniform float fogDensity;
uniform vec4 ripples[8];

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
  return v;
}

// flow-mapped surface height: two phases blended so the texture never stretches
float surface(vec2 p) {
  float T = 3.0;
  float ph0 = fract(time / T);
  float ph1 = fract(time / T + 0.5);
  float w0 = 1.0 - abs(1.0 - 2.0 * ph0);
  vec2 f = vFlow * 1.1;
  float h0 = fbm(p * 1.4 - f * ph0 * T);
  float h1 = fbm(p * 1.4 - f * ph1 * T + 23.17);
  float h = mix(h1, h0, w0);
  // fine cross-ripples riding the current
  vec2 perp = vec2(-vFlow.y, vFlow.x);
  h += 0.06 * sin(dot(p, perp) * 9.0 + dot(p, vFlow) * 3.0 - time * 5.0);
  // rings where something touched the water
  for (int i = 0; i < 8; i++) {
    vec4 r = ripples[i];
    float age = time - r.z;
    if (r.w > 0.0 && age > 0.0 && age < 3.0) {
      float d = distance(p, r.xy);
      float front = age * 1.6;
      h += r.w * 0.35 * sin((d - front) * 18.0) * exp(-age * 1.4) * exp(-abs(d - front) * 3.5);
    }
  }
  return h;
}

void main() {
  vec2 p = vWorld.xz;
  float e = 0.04;
  float h = surface(p);
  float hx = surface(p + vec2(e, 0.0));
  float hz = surface(p + vec2(0.0, e));
  vec3 N = normalize(vec3(-(hx - h) / e * 0.22, 1.0, -(hz - h) / e * 0.22));

  vec3 V = normalize(cameraPos - vWorld);
  float ndv = max(dot(N, V), 0.0);
  float fres = clamp(0.03 + 0.97 * pow(1.0 - ndv, 5.0), 0.0, 1.0);
  fres = clamp(fres * 1.25 + 0.08, 0.0, 1.0);
  vec3 R = reflect(-V, N);
  vec3 sky = mix(skyHorizon, skyTop, clamp(R.y * 1.3, 0.0, 1.0));

  float across = abs(vUv.x * 2.0 - 1.0);
  float depth = 1.0 - across * across;
  vec3 shallow = vec3(0.36, 0.62, 0.55);
  vec3 deep = vec3(0.07, 0.30, 0.33);
  vec3 col = mix(shallow, deep, depth);
  // caustic shimmer in the shallows
  float c = noise(p * 2.6 + vec2(time * 0.35, -time * 0.22));
  float caus = pow(1.0 - abs(c * 2.0 - 1.0), 7.0) * (1.0 - depth * 0.6);
  col += caus * 0.22;

  col = mix(col, sky, fres);
  float rs = max(dot(R, sunDir), 0.0);
  col += sunColor * (pow(rs, 260.0) * 3.2 + pow(rs, 40.0) * 0.1);

  // foam: along the banks and where the surface churns
  float churn = smoothstep(0.62, 0.78, h);
  float bankFoam = smoothstep(0.78, 1.0, across) * (0.45 + 0.55 * noise(p * 5.0 - vFlow * time * 2.0));
  float foam = clamp(bankFoam + churn * 0.35, 0.0, 1.0);
  col = mix(col, vec3(0.95, 0.97, 0.96), foam * 0.75);

  float alpha = clamp(mix(0.42, 0.74, depth) + fres * 0.3 + foam * 0.5, 0.0, 0.97);

  float dist = length(cameraPos - vWorld);
  float fog = exp(-pow(fogDensity * dist, 2.0));
  col = mix(fogColor, col, clamp(fog, 0.0, 1.0));
  gl_FragColor = vec4(col, alpha);
}`;

// ------------------------------------------------------------------ river

interface Fish {
  mesh: Mesh;
  s: number;
  off: number;
  speed: number;
  phase: number;
  target: Vector3 | null;
}

interface FloatingDiya {
  node: TransformNode;
  s: number;
  off: number;
  t: number;
}

export class River {
  readonly samples: Sample[];
  readonly length: number;
  readonly water: Mesh;
  private shader: ShaderMaterial;
  private ripples: number[] = new Array(32).fill(0);
  private rippleIdx = 0;
  private time = 0;
  private fish: Fish[] = [];
  private diyas: FloatingDiya[] = [];
  private splash: ParticleSystem;
  private stream: ParticleSystem;
  private spring: ParticleSystem;
  private feedT = 0;
  /** Where Arjun stands on the ghat to offer water or a diya (on the lowest step). */
  readonly ghatPoint: Vector3;
  readonly ghatWater: Vector3;
  private ghatS = 0;

  constructor(private scene: Scene) {
    this.samples = buildSamples();
    this.length = this.samples[this.samples.length - 1].s;
    const S = this.samples;

    // ---------------------------------------------------------------- bed (pebbles), banks
    this.buildBed();
    this.water = this.buildWater();
    this.shader = this.water.material as ShaderMaterial;
    this.buildBanks();
    this.buildSpringAndCulvert();

    // ghat on the east bank where the river runs straight (z ≈ 0..10)
    const gi = S.reduce((best, x, i) => (Math.abs(x.p.z - 5) < Math.abs(S[best].p.z - 5) ? i : best), 0);
    this.ghatS = S[gi].s;
    const edgeX = S[gi].p.x + S[gi].w;
    this.buildGhat(edgeX, S[gi].p.z);
    this.ghatPoint = new Vector3(edgeX + 0.45, 0.3, S[gi].p.z);
    this.ghatWater = new Vector3(S[gi].p.x + 0.6, WATER_Y, S[gi].p.z);

    this.buildLotus();
    this.buildFish();

    // ---------------------------------------------------------------- particles (texture drawn locally)
    const dot = new DynamicTexture("waterDot", { width: 32, height: 32 }, scene, false);
    const ctx = dot.getContext() as unknown as CanvasRenderingContext2D;
    const grad = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
    grad.addColorStop(0, "rgba(255,255,255,1)");
    grad.addColorStop(0.5, "rgba(230,245,255,0.7)");
    grad.addColorStop(1, "rgba(230,245,255,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 32, 32);
    dot.hasAlpha = true;
    dot.update();
    const mk = (name: string, cap: number) => {
      const ps = new ParticleSystem(name, cap, scene);
      ps.particleTexture = dot as unknown as Texture;
      ps.color1 = new Color4(0.85, 0.95, 1, 0.9);
      ps.color2 = new Color4(0.7, 0.88, 0.95, 0.7);
      ps.colorDead = new Color4(0.7, 0.85, 0.95, 0);
      ps.minSize = 0.04;
      ps.maxSize = 0.11;
      ps.gravity = new Vector3(0, -9.8, 0);
      ps.blendMode = ParticleSystem.BLENDMODE_STANDARD;
      return ps;
    };
    this.splash = mk("splash", 300);
    this.splash.minLifeTime = 0.25;
    this.splash.maxLifeTime = 0.6;
    this.splash.minEmitPower = 1.2;
    this.splash.maxEmitPower = 2.6;
    this.splash.direction1 = new Vector3(-0.6, 1, -0.6);
    this.splash.direction2 = new Vector3(0.6, 1.6, 0.6);
    this.splash.emitter = new Vector3(0, -50, 0);
    this.splash.manualEmitCount = 0;
    this.splash.start();

    this.stream = mk("jalStream", 400);
    this.stream.minLifeTime = 0.5;
    this.stream.maxLifeTime = 0.7;
    this.stream.minEmitPower = 1.6;
    this.stream.maxEmitPower = 2.0;
    this.stream.emitRate = 0;
    this.stream.emitter = new Vector3(0, -50, 0);
    this.stream.start();

    // droplets kicked up where the pour hits the kund (the pour itself is a mesh)
    this.spring = mk("spring", 120);
    this.spring.emitter = this.springImpact;
    this.spring.direction1 = new Vector3(-0.5, 1.2, -0.5);
    this.spring.direction2 = new Vector3(0.5, 1.9, 0.5);
    this.spring.minEmitPower = 0.5;
    this.spring.maxEmitPower = 1.1;
    this.spring.minLifeTime = 0.2;
    this.spring.maxLifeTime = 0.38;
    this.spring.minSize = 0.02;
    this.spring.maxSize = 0.06;
    this.spring.emitRate = 70;
    this.spring.start();
  }

  private springImpact = new Vector3(0, -50, 0);
  private pourTex: DynamicTexture | null = null;
  private foam: Mesh[] = [];

  // ---------------------------------------------------------------- geometry

  /** A strip along the river: across = -1..1 of the half width, at height y. */
  private ribbon(name: string, y: number, widen: number, withFlow: boolean) {
    const S = this.samples;
    const pos: number[] = [];
    const uv: number[] = [];
    const flow: number[] = [];
    const idx: number[] = [];
    const cols = 6;
    for (let i = 0; i < S.length; i++) {
      const sm = S[i];
      const speedHere = 0.6 + 0.5 * (1 - Math.abs(Math.sin(sm.s * 0.21)));
      for (let c = 0; c <= cols; c++) {
        const a = (c / cols) * 2 - 1;
        const p = sm.p.add(sm.n.scale(a * (sm.w + widen)));
        pos.push(p.x, y, p.z);
        uv.push(c / cols, sm.s);
        // faster in the middle, slower at the banks
        const k = speedHere * (1 - a * a * 0.7);
        flow.push(sm.t.x * k, sm.t.z * k);
      }
    }
    for (let i = 0; i < S.length - 1; i++) {
      for (let c = 0; c < cols; c++) {
        const a = i * (cols + 1) + c;
        const b = a + cols + 1;
        idx.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
    const m = new Mesh(name, this.scene);
    const vd = new VertexData();
    vd.positions = pos;
    vd.indices = idx;
    vd.uvs = uv;
    const normals: number[] = [];
    VertexData.ComputeNormals(pos, idx, normals);
    // make normals point up regardless of winding
    for (let i = 1; i < normals.length; i += 3) if (normals[i] < 0) normals[i] *= -1;
    vd.normals = normals;
    vd.applyToMesh(m);
    if (withFlow) m.setVerticesData("flow", flow, false, 2);
    return m;
  }

  private buildBed() {
    const tex = new DynamicTexture("pebbles", { width: 256, height: 256 }, this.scene, true);
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
    ctx.fillStyle = "#6e6a55";
    ctx.fillRect(0, 0, 256, 256);
    const R = rng(77);
    for (let i = 0; i < 420; i++) {
      const x = R() * 256;
      const y = R() * 256;
      const r = 2 + R() * 9;
      const g = 70 + Math.floor(R() * 70);
      ctx.fillStyle = `rgb(${g + 18},${g + 12},${g - 6})`;
      ctx.beginPath();
      ctx.ellipse(x, y, r, r * (0.6 + R() * 0.4), R() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
    tex.update();
    tex.uScale = 1;
    tex.vScale = 0.25;
    const m = new StandardMaterial("riverBedMat", this.scene);
    m.diffuseTexture = tex;
    m.specularColor = new Color3(0.05, 0.05, 0.05);
    m.backFaceCulling = false;
    const bed = this.ribbon("riverBed", 0.035, 0.35, false);
    bed.material = m;
    bed.receiveShadows = true;
  }

  private buildWater() {
    Effect.ShadersStore["riverVertexShader"] = VERT;
    Effect.ShadersStore["riverFragmentShader"] = FRAG;
    const sh = new ShaderMaterial(
      "riverWater",
      this.scene,
      { vertex: "river", fragment: "river" },
      {
        attributes: ["position", "uv", "flow"],
        uniforms: ["world", "viewProjection", "time", "cameraPos", "sunDir", "sunColor", "skyTop", "skyHorizon", "fogColor", "fogDensity", "ripples"],
        needAlphaBlending: true,
      },
    );
    sh.backFaceCulling = false;
    const w = this.ribbon("riverWater", WATER_Y, 0.05, true);
    w.material = sh;
    w.isPickable = false;
    w.alphaIndex = 10;
    return w;
  }

  private buildBanks() {
    const S = this.samples;
    const R = rng(311);
    const stones: Mesh[] = [];
    const grass: Mesh[] = [];
    for (let i = 0; i < S.length; i += 1) {
      for (const side of [-1, 1]) {
        if (R() < 0.35) continue;
        const sm = S[i];
        const d = sm.w + 0.15 + R() * 0.35;
        const p = sm.p.add(sm.n.scale(side * d));
        const st = MeshBuilder.CreateIcoSphere("bankStone", { radius: 0.18 + R() * 0.28, subdivisions: 1, flat: true }, this.scene);
        st.position.set(p.x, 0.05, p.z);
        st.scaling.set(1.2, 0.55 + R() * 0.35, 1);
        st.rotation.y = R() * 6;
        stones.push(st);
        if (R() < 0.18) {
          // reeds / tall grass tufts
          for (let k = 0; k < 4; k++) {
            const r = MeshBuilder.CreateCylinder("reed", { height: 0.6 + R() * 0.6, diameterTop: 0, diameterBottom: 0.06, tessellation: 3 }, this.scene);
            const q = p.add(sm.n.scale(side * (0.3 + R() * 0.3))).add(new Vector3((R() - 0.5) * 0.3, 0, (R() - 0.5) * 0.3));
            r.position.set(q.x, 0.3, q.z);
            r.rotation.set((R() - 0.5) * 0.4, 0, (R() - 0.5) * 0.4);
            grass.push(r);
          }
        }
      }
    }
    const st = Mesh.MergeMeshes(stones, true, true);
    if (st) {
      st.name = "riverStones";
      st.material = mat(this.scene, "#8d8577");
      st.receiveShadows = true;
    }
    const gr = Mesh.MergeMeshes(grass, true, true);
    if (gr) {
      gr.name = "riverReeds";
      gr.material = mat(this.scene, "#5f8a32");
    }
  }

  private buildSpringAndCulvert() {
    const S = this.samples;
    const head = S[0];
    // gaumukh: an old ashlar stone wall, moss at its foot and wet streaks below a carved cow head
    // that pours the spring into a small kund where the stream begins
    const wallC = head.p.subtract(head.t.scale(0.9));
    const yaw = Math.atan2(head.t.x, head.t.z);
    const node = new TransformNode("gaumukh", this.scene);
    node.position.set(wallC.x, 0, wallC.z);
    node.rotation.y = yaw;
    const stoneTex = (name: string, w: number, h: number, rows: number, wet: boolean) => {
      const tx = new DynamicTexture(name, { width: w, height: h }, this.scene, true);
      const c = tx.getContext() as unknown as CanvasRenderingContext2D;
      const r = rng(name.length * 977 + w);
      c.fillStyle = "#6f6455";
      c.fillRect(0, 0, w, h);
      const bh = h / rows;
      for (let y = 0; y < rows; y++) {
        let x = -((y % 2) * bh * 0.8);
        while (x < w) {
          const bw = bh * (1.3 + r() * 1.2);
          const v = 150 + r() * 40;
          c.fillStyle = `rgb(${v + 12},${v + 2},${v - 18})`;
          c.fillRect(x + 2, y * bh + 2, bw - 4, bh - 4);
          // weathering: speckles and darker chipped corners
          for (let k = 0; k < 40; k++) {
            const d = r() * 40 - 20;
            c.fillStyle = `rgba(${d > 0 ? 255 : 40},${d > 0 ? 245 : 35},${d > 0 ? 225 : 25},${Math.abs(d) / 160})`;
            c.fillRect(x + 2 + r() * (bw - 6), y * bh + 2 + r() * (bh - 6), 1 + r() * 3, 1 + r() * 2);
          }
          c.fillStyle = "rgba(40,32,24,0.25)";
          c.fillRect(x + 2, y * bh + bh - 6, bw - 4, 4);
          x += bw;
        }
      }
      // grime runs down from the top edge; moss and damp creep up from the ground
      for (let k = 0; k < 26; k++) {
        const x = r() * w;
        const g = c.createLinearGradient(0, 0, 0, h * (0.3 + r() * 0.5));
        g.addColorStop(0, "rgba(45,38,30,0.35)");
        g.addColorStop(1, "rgba(45,38,30,0)");
        c.fillStyle = g;
        c.fillRect(x, 0, 3 + r() * 10, h);
      }
      const moss = c.createLinearGradient(0, h, 0, h * 0.55);
      moss.addColorStop(0, "rgba(58,84,34,0.85)");
      moss.addColorStop(0.5, "rgba(70,96,40,0.35)");
      moss.addColorStop(1, "rgba(70,96,40,0)");
      c.fillStyle = moss;
      c.fillRect(0, h * 0.55, w, h * 0.45);
      for (let k = 0; k < 90; k++) {
        c.fillStyle = `rgba(${50 + r() * 30},${80 + r() * 40},${28 + r() * 20},${0.4 + r() * 0.4})`;
        const y = h - Math.pow(r(), 2) * h * 0.4;
        c.beginPath();
        c.arc(r() * w, y, 2 + r() * 6, 0, Math.PI * 2);
        c.fill();
      }
      if (wet) {
        // the wet, dark, algae-green fan under the spout (the middle of the face)
        const wg = c.createRadialGradient(w / 2, h * 0.62, 4, w / 2, h * 0.8, h * 0.45);
        wg.addColorStop(0, "rgba(25,35,22,0.75)");
        wg.addColorStop(0.6, "rgba(35,48,26,0.4)");
        wg.addColorStop(1, "rgba(35,48,26,0)");
        c.fillStyle = wg;
        c.fillRect(0, 0, w, h);
      }
      tx.update();
      const m = new StandardMaterial(name, this.scene);
      m.diffuseTexture = tx;
      m.specularColor = new Color3(0.06, 0.06, 0.05);
      return m;
    };
    const wallMat = stoneTex("gmWall", 512, 256, 7, true);
    const capMat = stoneTex("gmCap", 256, 64, 1, false);
    const carved = mat(this.scene, "#9b8c74");
    const part = (m: Mesh, x: number, y: number, z: number, mt: StandardMaterial = carved) => {
      m.parent = node;
      m.position.set(x, y, z);
      m.material = mt;
      return m;
    };
    part(MeshBuilder.CreateBox("gm", { width: 4.2, height: 1.9, depth: 0.8 }, this.scene), 0, 0.95, -0.2, wallMat);
    part(MeshBuilder.CreateBox("gm", { width: 4.6, height: 0.22, depth: 1.0 }, this.scene), 0, 1.96, -0.2, capMat);
    // pilasters either side frame the spout, a little niche above it
    for (const sx of [-1, 1]) part(MeshBuilder.CreateBox("gm", { width: 0.32, height: 1.85, depth: 0.16 }, this.scene), sx * 0.85, 0.93, 0.24);
    part(MeshBuilder.CreateBox("gm", { width: 1.4, height: 0.14, depth: 0.22 }, this.scene), 0, 1.78, 0.24, capMat);
    // the cow head: a tapering muzzle with the spout in its mouth, ears, horns, eyes
    const skull = part(MeshBuilder.CreateCylinder("gm", { diameterTop: 0.34, diameterBottom: 0.44, height: 0.38, tessellation: 8 }, this.scene), 0, 1.22, 0.33);
    skull.scaling.set(1.15, 1, 0.8);
    const muzzle = part(MeshBuilder.CreateCylinder("gm", { diameterTop: 0.3, diameterBottom: 0.22, height: 0.38, tessellation: 8 }, this.scene), 0, 1.0, 0.52);
    muzzle.rotation.x = 1.05;
    muzzle.scaling.set(1.15, 1, 0.85);
    part(MeshBuilder.CreateCylinder("gm", { diameter: 0.13, height: 0.16, tessellation: 10 }, this.scene), 0, 0.92, 0.7).rotation.x = Math.PI / 2 - 0.25;
    for (const sx of [-1, 1]) {
      const horn = part(MeshBuilder.CreateCylinder("gm", { diameterTop: 0.02, diameterBottom: 0.09, height: 0.34, tessellation: 6 }, this.scene), sx * 0.22, 1.47, 0.28);
      horn.rotation.z = -sx * 0.7;
      const ear = part(MeshBuilder.CreateSphere("gm", { diameter: 0.16, segments: 4 }, this.scene), sx * 0.3, 1.27, 0.3);
      ear.scaling.set(1.2, 0.45, 0.7);
      part(MeshBuilder.CreateSphere("gm", { diameter: 0.05, segments: 4 }, this.scene), sx * 0.12, 1.22, 0.5, mat(this.scene, "#2a241d"));
    }
    const tilak = MeshBuilder.CreateBox("gm", { width: 0.05, height: 0.13, depth: 0.02 }, this.scene);
    tilak.parent = node;
    tilak.position.set(0, 1.3, 0.47);
    tilak.rotation.x = -0.3;
    tilak.material = mat(this.scene, "#b0281c");
    // a fresh marigold garland round the neck and two diyas on the cap (people do worship here)
    const beads: Mesh[] = [];
    for (let k = 0; k <= 12; k++) {
      // hangs in a U under the chin, from behind one ear to the other
      const u = (k / 12) * 2 - 1;
      const bead = MeshBuilder.CreateSphere("gmBead", { diameter: 0.075, segments: 4 }, this.scene);
      bead.parent = node;
      bead.position.set(u * 0.27, 1.12 - (1 - u * u) * 0.3, 0.36 + (1 - u * u) * 0.12);
      beads.push(bead);
    }
    const garland = Mesh.MergeMeshes(beads, true, true);
    if (garland) {
      garland.name = "gmGarland";
      garland.material = mat(this.scene, "#e8890c");
    }
    for (const sx of [-0.5, 0.5]) {
      const diya = part(MeshBuilder.CreateCylinder("gm", { diameterTop: 0.11, diameterBottom: 0.06, height: 0.05, tessellation: 8 }, this.scene), sx, 2.1, 0.15, mat(this.scene, "#8a4a26"));
      diya.isPickable = false;
    }
    // ferns sprouting from the cracks near the ground
    const fernMat = mat(this.scene, "#466e2a");
    const fern = [] as Mesh[];
    const fr = rng(4242);
    for (let k = 0; k < 9; k++) {
      const f = MeshBuilder.CreateCylinder("gmFern", { diameterTop: 0, diameterBottom: 0.07, height: 0.25 + fr() * 0.25, tessellation: 3 }, this.scene);
      f.parent = node;
      const sx = (fr() - 0.5) * 3.8;
      f.position.set(sx, 0.1 + fr() * 0.35, 0.22);
      f.rotation.set(0.5 + fr() * 0.6, fr() * 3, (fr() - 0.5) * 1.2);
      fern.push(f);
    }
    const ferns = Mesh.MergeMeshes(fern, true, true);
    if (ferns) {
      ferns.name = "gmFerns";
      ferns.material = fernMat;
    }
    collider(this.scene, 4.4, 2, 1, wallC.x, 0, wallC.z, 0, yaw);
    const spout = new Vector3(0, 0.92, 0.78);

    // the pour: a continuous glassy rope of water on a ballistic arc (dots alone read as sparks),
    // its surface streaks scrolling down it, thickening a little as it falls
    const v0 = 1.5;
    const drop = spout.y - WATER_Y;
    const tf = Math.sqrt((2 * drop) / 9.8);
    const path: Vector3[] = [];
    for (let i = 0; i <= 10; i++) {
      const t = (tf * i) / 10;
      path.push(new Vector3(0, spout.y - 0.5 * 9.8 * t * t, spout.z + v0 * t));
    }
    const pour = MeshBuilder.CreateTube("gmPour", { path, radiusFunction: (i) => 0.045 + 0.003 * i, tessellation: 10, cap: Mesh.NO_CAP }, this.scene);
    pour.parent = node;
    const streak = new DynamicTexture("gmStreak", { width: 32, height: 128 }, this.scene, true);
    const sc = streak.getContext() as unknown as CanvasRenderingContext2D;
    sc.fillStyle = "rgba(170,205,215,0.55)";
    sc.fillRect(0, 0, 32, 128);
    const sr = rng(99);
    for (let k = 0; k < 26; k++) {
      sc.fillStyle = `rgba(255,255,255,${0.3 + sr() * 0.5})`;
      sc.fillRect(sr() * 32, sr() * 128, 1 + sr() * 2, 10 + sr() * 40);
    }
    streak.hasAlpha = true;
    streak.update();
    streak.wrapU = streak.wrapV = Texture.WRAP_ADDRESSMODE;
    const pm = new StandardMaterial("gmPour", this.scene);
    pm.diffuseTexture = streak;
    pm.useAlphaFromDiffuseTexture = true;
    pm.emissiveColor = new Color3(0.35, 0.42, 0.45);
    pm.specularColor = new Color3(0.9, 0.95, 1);
    pm.specularPower = 48;
    pm.backFaceCulling = false;
    pour.material = pm;
    this.pourTex = streak;
    // foam where it lands: a churning white patch, rings spreading out from it
    const impact = path[path.length - 1];
    const foamTex = new DynamicTexture("gmFoam", { width: 64, height: 64 }, this.scene, true);
    const fc = foamTex.getContext() as unknown as CanvasRenderingContext2D;
    const fg = fc.createRadialGradient(32, 32, 2, 32, 32, 32);
    fg.addColorStop(0, "rgba(255,255,255,0.95)");
    fg.addColorStop(0.45, "rgba(240,248,250,0.55)");
    fg.addColorStop(1, "rgba(240,248,250,0)");
    fc.fillStyle = fg;
    fc.fillRect(0, 0, 64, 64);
    for (let k = 0; k < 70; k++) {
      fc.fillStyle = `rgba(255,255,255,${0.3 + sr() * 0.5})`;
      const a = sr() * Math.PI * 2;
      const rr = Math.sqrt(sr()) * 26;
      fc.beginPath();
      fc.arc(32 + Math.cos(a) * rr, 32 + Math.sin(a) * rr, 1 + sr() * 2.5, 0, Math.PI * 2);
      fc.fill();
    }
    foamTex.hasAlpha = true;
    foamTex.update();
    const foamMat = new StandardMaterial("gmFoam", this.scene);
    foamMat.diffuseTexture = foamTex;
    foamMat.useAlphaFromDiffuseTexture = true;
    foamMat.emissiveColor = new Color3(0.55, 0.58, 0.6);
    foamMat.disableLighting = false;
    this.foam = [];
    for (let k = 0; k < 2; k++) {
      const d = MeshBuilder.CreateDisc("gmFoam", { radius: 0.4, tessellation: 18 }, this.scene);
      d.parent = node;
      d.position.set(0, WATER_Y + 0.012 + k * 0.004, impact.z + 0.05);
      d.rotation.x = Math.PI / 2;
      d.material = foamMat;
      d.isPickable = false;
      this.foam.push(d);
    }
    this.springImpact = Vector3.TransformCoordinates(new Vector3(0, WATER_Y + 0.02, impact.z), node.computeWorldMatrix(true));
    // damp, darker ground at the foot of the wall
    const damp = MeshBuilder.CreateGround("gmDamp", { width: 4.4, height: 0.9 }, this.scene);
    damp.parent = node;
    damp.position.set(0, 0.012, 0.6);
    const dm = new StandardMaterial("gmDamp", this.scene);
    dm.diffuseColor = new Color3(0.2, 0.22, 0.16);
    dm.alpha = 0.45;
    dm.specularColor = new Color3(0.25, 0.25, 0.25);
    damp.material = dm;
    damp.isPickable = false;

    // culvert at the south end
    const tail = S[S.length - 1];
    const cC = tail.p.add(tail.t.scale(0.4));
    const cyaw = Math.atan2(tail.t.x, tail.t.z);
    const cn = new TransformNode("culvert", this.scene);
    cn.position.set(cC.x, 0, cC.z);
    cn.rotation.y = cyaw;
    const cpart = (m: Mesh, x: number, y: number, z: number, hex: string) => {
      m.parent = cn;
      m.position.set(x, y, z);
      m.material = mat(this.scene, hex);
      return m;
    };
    cpart(MeshBuilder.CreateBox("cv", { width: 5.6, height: 1.4, depth: 0.7 }, this.scene), 0, 0.7, 0.35, "#9a8f7c");
    cpart(MeshBuilder.CreateBox("cv", { width: 3.2, height: 0.7, depth: 0.1 }, this.scene), 0, 0.4, -0.02, "#1d1a17");
    for (let k = -3; k <= 3; k++) cpart(MeshBuilder.CreateBox("cv", { width: 0.05, height: 0.7, depth: 0.06 }, this.scene), k * 0.42, 0.4, -0.06, "#3b3530");
    collider(this.scene, 5.6, 1.4, 0.7, cC.x, 0, cC.z, 0, cyaw);
  }

  private buildGhat(edgeX: number, z: number) {
    const sc = this.scene;
    const stone = "#c9b08a";
    const W = 6;
    const H = 0.6;
    const n = 4;
    const stepD = 0.35;
    // raised platform east of the steps
    const x0 = edgeX - 0.6; // lowest step sits just inside the water
    const platX0 = x0 + n * stepD;
    const platD = 2.6;
    const plat = MeshBuilder.CreateBox("ghat", { width: platD, height: H, depth: W }, sc);
    plat.position.set(platX0 + platD / 2, H / 2, z);
    plat.material = mat(sc, stone);
    for (let i = 0; i < n; i++) {
      const h = (H / n) * (i + 1);
      const st = MeshBuilder.CreateBox("ghat", { width: stepD, height: h, depth: W }, sc);
      st.position.set(x0 + i * stepD + stepD / 2, h / 2, z);
      st.material = mat(sc, i % 2 ? stone : "#bea47e");
    }
    // ramps for walking (hidden): down to the water and up from the park
    const ang = Math.atan2(H, n * stepD);
    const rampW = Math.hypot(n * stepD, H);
    const rw = collider(sc, rampW, 0.15, W, x0 + (n * stepD) / 2, H / 2 - 0.12, z, 0, 0);
    rw.rotation.z = ang;
    const ramp2 = collider(sc, 1.6, 0.15, W, platX0 + platD + 0.75, H / 2 - 0.12, z, 0, 0);
    ramp2.rotation.z = -Math.atan2(H, 1.5);
    const back = MeshBuilder.CreateBox("ghat", { width: 1.5, height: 0.3, depth: W }, sc);
    back.position.set(platX0 + platD + 0.75, 0.15, z);
    back.material = mat(sc, "#bea47e");
    collider(sc, platD, H, W, platX0 + platD / 2, 0, z);
    // little shrine of Ganga Mata with a diya, and a brass bell on a post
    const shrine = MeshBuilder.CreateBox("ghat", { width: 0.9, height: 1.1, depth: 0.9 }, sc);
    shrine.position.set(platX0 + platD - 0.6, H + 0.55, z + W / 2 - 0.7);
    shrine.material = mat(sc, "#e6cfa7");
    const roof = MeshBuilder.CreateCylinder("ghat", { diameterTop: 0, diameterBottom: 1.2, height: 0.7, tessellation: 4 }, sc);
    roof.position.set(shrine.position.x, H + 1.45, shrine.position.z);
    roof.rotation.y = Math.PI / 4;
    roof.material = mat(sc, "#e67e22");
    const niche = MeshBuilder.CreatePlane("ghat", { width: 0.45, height: 0.6 }, sc);
    niche.position.set(shrine.position.x - 0.46, H + 0.55, shrine.position.z);
    niche.rotation.y = Math.PI / 2;
    niche.material = mat(sc, "#ffb347", { emissive: 0.8 });
    collider(sc, 0.9, 1.6, 0.9, shrine.position.x, H, shrine.position.z);
    // edge posts with saffron flags
    for (const dz of [-W / 2 + 0.2, W / 2 - 0.2]) {
      const post = MeshBuilder.CreateCylinder("ghat", { diameter: 0.12, height: 2.4, tessellation: 6 }, sc);
      post.position.set(platX0 + 0.2, H + 1.2, z + dz);
      post.material = mat(sc, "#6b4a32");
      const flag = MeshBuilder.CreateDisc("ghatFlag", { radius: 0.35, tessellation: 3, sideOrientation: Mesh.DOUBLESIDE }, sc);
      flag.position.set(platX0 + 0.2, H + 2.25, z + dz + 0.3);
      flag.rotation.y = Math.PI / 2;
      flag.material = mat(sc, "#f28c1e", { emissive: 0.25 });
    }
  }

  private buildLotus() {
    const R = rng(5);
    const S = this.samples;
    const pad = mat(this.scene, "#3f7d3a");
    const pink = mat(this.scene, "#f4a6c1", { emissive: 0.15 });
    const meshes: Mesh[] = [];
    const flowers: Mesh[] = [];
    for (let k = 0; k < 14; k++) {
      const sm = S[Math.floor(R() * (S.length - 20)) + 10];
      const side = R() > 0.5 ? 1 : -1;
      const p = sm.p.add(sm.n.scale(side * sm.w * (0.55 + R() * 0.3)));
      const d = 0.35 + R() * 0.3;
      const m = MeshBuilder.CreateCylinder("lotusPad", { diameter: d, height: 0.015, tessellation: 12, arc: 0.92 }, this.scene);
      m.position.set(p.x, WATER_Y + 0.01, p.z);
      m.rotation.y = R() * 6;
      meshes.push(m);
      if (k % 3 === 0) {
        for (let i = 0; i < 6; i++) {
          const pet = MeshBuilder.CreateSphere("lotusPetal", { diameter: 0.12, segments: 4 }, this.scene);
          const a = (i / 6) * Math.PI * 2;
          pet.position.set(p.x + Math.cos(a) * 0.04, WATER_Y + 0.07, p.z + Math.sin(a) * 0.04);
          pet.scaling.set(0.45, 1, 0.45);
          pet.rotation.set(Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5);
          flowers.push(pet);
        }
      }
    }
    const a = Mesh.MergeMeshes(meshes, true, true);
    if (a) a.material = pad;
    const b = Mesh.MergeMeshes(flowers, true, true);
    if (b) b.material = pink;
  }

  private buildFish() {
    const R = rng(9);
    const cols = ["#f39c12", "#e67e22", "#f5f5f5", "#d35400", "#f1c40f", "#c0392b"];
    for (let i = 0; i < 9; i++) {
      const body = MeshBuilder.CreateSphere("fishBody", { diameter: 0.22, segments: 6 }, this.scene);
      body.scaling.set(0.42, 0.32, 1);
      const tail = MeshBuilder.CreateCylinder("fishTail", { diameterTop: 0, diameterBottom: 0.14, height: 0.12, tessellation: 3 }, this.scene);
      tail.rotation.x = -Math.PI / 2;
      tail.position.z = -0.14;
      tail.scaling.x = 0.25;
      const m = Mesh.MergeMeshes([body, tail], true, true)!;
      m.name = "fish";
      m.material = mat(this.scene, cols[i % cols.length], { emissive: 0.3 });
      this.fish.push({ mesh: m, s: R() * this.length, off: (R() - 0.5) * 1.6, speed: 0.25 + R() * 0.35, phase: R() * 6, target: null });
    }
  }

  // ---------------------------------------------------------------- queries

  /** Index of the sample nearest to a point, plus the signed sideways offset. */
  nearest(p: Vector3) {
    let best = 0;
    let bd = Infinity;
    for (let i = 0; i < this.samples.length; i += 2) {
      const s = this.samples[i].p;
      const d = (s.x - p.x) ** 2 + (s.z - p.z) ** 2;
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    const sm = this.samples[best];
    const off = (p.x - sm.p.x) * sm.n.x + (p.z - sm.p.z) * sm.n.z;
    return { i: best, dist: Math.sqrt(bd), off, sample: sm };
  }

  /** Distance from p to the water's edge (negative = in the water). */
  edgeDistance(p: Vector3) {
    const n = this.nearest(p);
    return Math.abs(n.off) - n.sample.w;
  }

  private at(s: number, off: number) {
    const S = this.samples;
    const i = Math.max(0, Math.min(S.length - 1, Math.round((s / this.length) * (S.length - 1))));
    const sm = S[i];
    return { pos: sm.p.add(sm.n.scale(Math.max(-sm.w * 0.85, Math.min(sm.w * 0.85, off)))), t: sm.t };
  }

  // ---------------------------------------------------------------- actions

  ripple(x: number, z: number, strength = 1) {
    const k = this.rippleIdx++ % 8;
    this.ripples.splice(k * 4, 4, x, z, this.time, strength);
  }

  splashAt(p: Vector3, count = 18, power = 1) {
    this.splash.emitter = new Vector3(p.x, WATER_Y + 0.02, p.z);
    this.splash.minEmitPower = 1.0 * power;
    this.splash.maxEmitPower = 2.4 * power;
    this.splash.manualEmitCount = count;
  }

  /** Arghya: a stream of water poured from cupped hands into the river. */
  pour(from: Vector3, dir: Vector3, seconds = 1.6) {
    this.stream.emitter = from.clone();
    this.stream.direction1 = dir.add(new Vector3(-0.08, 0.2, -0.08));
    this.stream.direction2 = dir.add(new Vector3(0.08, 0.3, 0.08));
    this.stream.emitRate = 220;
    setTimeout(() => (this.stream.emitRate = 0), seconds * 1000);
  }

  /** Place a lit diya on the water at the ghat; it drifts downstream. */
  floatDiya() {
    const sc = this.scene;
    const node = new TransformNode("floatingDiya", sc);
    const leaf = MeshBuilder.CreateCylinder("diyaLeaf", { diameter: 0.32, height: 0.03, tessellation: 10 }, sc);
    leaf.parent = node;
    leaf.material = mat(sc, "#3f7d3a");
    const cup = MeshBuilder.CreateCylinder("diyaCup", { diameterTop: 0.14, diameterBottom: 0.09, height: 0.06, tessellation: 10 }, sc);
    cup.parent = node;
    cup.position.y = 0.045;
    cup.material = mat(sc, "#a0522d");
    const flame = MeshBuilder.CreateSphere("diyaFlame", { diameter: 0.06, segments: 5 }, sc);
    flame.parent = node;
    flame.position.y = 0.11;
    flame.scaling.y = 1.8;
    flame.material = mat(sc, "#ffc23d", { emissive: 1 });
    for (let i = 0; i < 6; i++) {
      const pet = MeshBuilder.CreateSphere("diyaPetal", { diameter: 0.05, segments: 3 }, sc);
      pet.parent = node;
      const a = (i / 6) * Math.PI * 2;
      pet.position.set(Math.cos(a) * 0.12, 0.03, Math.sin(a) * 0.12);
      pet.material = mat(sc, i % 2 ? "#f39c12" : "#f1c40f");
    }
    const sm = this.nearest(this.ghatWater);
    this.diyas.push({ node, s: sm.sample.s, off: sm.off, t: 0 });
    this.ripple(this.ghatWater.x, this.ghatWater.z, 0.8);
  }

  /** Fish crowd towards a point for a few seconds (feeding at the ghat). */
  feedFish(at: Vector3) {
    this.feedT = 9;
    for (const f of this.fish) {
      const n = this.nearest(f.mesh.position);
      if (Math.abs(n.sample.s - this.ghatS) < 30) f.target = at.add(new Vector3((Math.random() - 0.5) * 1.2, 0, (Math.random() - 0.5) * 1.6));
    }
  }

  // ---------------------------------------------------------------- per frame

  update(dt: number, camPos: Vector3, sunDir: Vector3, sunColor: Color3, skyTop: Color3, skyHorizon: Color3) {
    this.time += dt;
    // the pour streams down; foam churns and breathes where it lands
    if (this.pourTex) this.pourTex.vOffset = (this.pourTex.vOffset + dt * 2.6) % 1;
    for (let k = 0; k < this.foam.length; k++) {
      const f = this.foam[k];
      f.rotation.y = this.time * (k ? -0.9 : 0.6);
      const sc = 1 + 0.12 * Math.sin(this.time * (5 + k * 2.3) + k);
      f.scaling.set(sc * (k ? 1.35 : 1), sc * (k ? 1.35 : 1), 1);
    }
    const sh = this.shader;
    sh.setFloat("time", this.time);
    sh.setVector3("cameraPos", camPos);
    sh.setVector3("sunDir", sunDir);
    sh.setColor3("sunColor", sunColor);
    sh.setColor3("skyTop", skyTop);
    sh.setColor3("skyHorizon", skyHorizon);
    sh.setColor3("fogColor", this.scene.fogColor);
    sh.setFloat("fogDensity", this.scene.fogDensity);
    sh.setArray4("ripples", this.ripples);

    // fish swim upstream with a wiggle; sometimes they jump
    this.feedT = Math.max(0, this.feedT - dt);
    for (const f of this.fish) {
      f.phase += dt * 9;
      let pos: Vector3;
      let fwd: Vector3;
      if (f.target && this.feedT > 0) {
        const d = f.target.subtract(f.mesh.position);
        d.y = 0;
        const len = d.length();
        fwd = len > 0.05 ? d.scale(1 / len) : f.mesh.getDirection(Vector3.Forward());
        pos = f.mesh.position.add(fwd.scale(Math.min(len, dt * 1.6)));
        if (len < 0.3 && Math.random() < dt * 0.8) this.ripple(pos.x, pos.z, 0.5);
      } else {
        f.target = null;
        f.s -= f.speed * dt;
        if (f.s < 2) f.s = this.length - 2;
        f.off += Math.sin(f.phase * 0.07) * dt * 0.2;
        const a = this.at(f.s, f.off);
        pos = a.pos;
        fwd = a.t.scale(-1);
        if (Math.random() < dt * 0.02) this.ripple(pos.x, pos.z, 0.6);
      }
      f.mesh.position.set(pos.x, WATER_Y - 0.035, pos.z);
      f.mesh.rotation.y = Math.atan2(fwd.x, fwd.z) + Math.sin(f.phase) * 0.25;
    }

    // floating diyas drift with the current, bobbing
    for (let i = this.diyas.length - 1; i >= 0; i--) {
      const d = this.diyas[i];
      d.t += dt;
      d.s += dt * 0.55;
      const a = this.at(d.s, d.off * 0.6);
      d.node.position.set(a.pos.x, WATER_Y + Math.sin(d.t * 2.2) * 0.012, a.pos.z);
      d.node.rotation.set(Math.sin(d.t * 1.7) * 0.06, d.t * 0.3, Math.cos(d.t * 1.3) * 0.06);
      if (Math.random() < dt * 0.6) this.ripple(a.pos.x, a.pos.z, 0.25);
      if (d.s > this.length - 3) {
        d.node.dispose(false, true);
        this.diyas.splice(i, 1);
      }
    }
  }

  /** Number of diyas currently floating (for the minimap / tests). */
  get floatingDiyas() {
    return this.diyas.length;
  }
}
