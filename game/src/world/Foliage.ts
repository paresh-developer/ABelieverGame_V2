import { Wind } from "./Wind";
import {
  Color3,
  CreateIcoSphereVertexData,
  DynamicTexture,
  Material,
  MaterialPluginBase,
  Matrix,
  Mesh,
  Quaternion,
  Scene,
  StandardMaterial,
  Texture,
  UniformBuffer,
  Vector3,
  VertexData,
} from "@babylonjs/core";
import { collider, rng } from "../core/helpers";
import { TREE_SPOTS } from "./StreetLife";
import { addCamBlocker, clearCamBlockers } from "../player/camBlockers";

/**
 * Procedural Indian street trees: neem, gulmohar, ashoka, peepal and amaltas; garden shrubs
 * (bougainvillea, kaner); and cheap "grove" trees for the green belts round the town.
 *
 * Each tree is a real trunk + branch tubes ending in leafy clumps, plus a fringe of alpha-tested
 * leaf cards so the silhouette breaks up like real foliage. The clumps use "canopy normals"
 * (pointing out of the whole crown, not each blob), so the crown shades as one soft mass.
 * All trees of one variant are thin instances: one draw for the wood + clumps, one for the cards.
 * Leaves sway in the wind in the vertex shader (no CPU cost).
 */

export type Species = "neem" | "gulmohar" | "ashoka" | "peepal" | "amaltas" | "bougainvillea" | "kaner" | "grove" | "groveTall";

interface Spec {
  trunkH: [number, number];
  trunkR: number;
  lean: number;
  branches: [number, number];
  branchLen: [number, number];
  branchUp: number;
  /** Crown ellipsoid: horizontal radius, vertical radius, centre height. */
  crown: [number, number, number];
  clumps: number;
  clumpR: [number, number];
  leaf: string;
  leafDark: string;
  flower?: string;
  flowerShare?: number;
  bark: string;
  cards: number;
  cardSize: number;
  /** Cell of the leaf texture: 0 neem, 1 peepal, 2 ashoka, 3 gulmohar. */
  cell: number;
  column?: boolean;
  droop?: number;
  /** Whitewash + geru band painted on the trunk base, as on town streets. */
  painted?: boolean;
  /** Seen from afar only: coarse clumps, no leaf cards (the belts of trees round the town). */
  lite?: boolean;
  /** Coarse clumps (with leaf cards): small or many plants, where the finer clumps cost too much. */
  coarse?: boolean;
}

const SPECS: Record<Species, Spec> = {
  neem: {
    trunkH: [2.4, 3.0], trunkR: 0.24, lean: 0.25, branches: [4, 6], branchLen: [1.6, 2.4], branchUp: 0.55,
    crown: [3.0, 2.1, 4.6], clumps: 17, clumpR: [0.95, 1.4],
    leaf: "#5a8a2e", leafDark: "#355f1c", bark: "#5b4636", cards: 14, cardSize: 0.62, cell: 0, painted: true,
  },
  gulmohar: {
    trunkH: [2.2, 2.7], trunkR: 0.22, lean: 0.2, branches: [5, 6], branchLen: [2.2, 3.0], branchUp: 0.32,
    crown: [4.0, 1.75, 4.1], clumps: 26, clumpR: [0.7, 1.0],
    leaf: "#6b9a35", leafDark: "#3f6b22", flower: "#e2481f", flowerShare: 0.7, bark: "#6a5747", cards: 16, cardSize: 0.72, cell: 3, painted: true,
  },
  ashoka: {
    trunkH: [7.5, 9.0], trunkR: 0.16, lean: 0.06, branches: [0, 0], branchLen: [0, 0], branchUp: 0,
    crown: [1.25, 4.2, 5.0], clumps: 11, clumpR: [0.55, 0.95],
    leaf: "#3f7426", leafDark: "#1f4a14", bark: "#4e4034", cards: 15, cardSize: 0.75, cell: 2, column: true, droop: 0.75,
  },
  peepal: {
    trunkH: [3.6, 3.6], trunkR: 0.72, lean: 0.1, branches: [6, 7], branchLen: [3.2, 4.2], branchUp: 0.5,
    crown: [6.4, 3.6, 7.6], clumps: 40, clumpR: [1.1, 1.6],
    leaf: "#6c9c34", leafDark: "#3b6a20", bark: "#6e5e4c", cards: 24, cardSize: 0.95, cell: 1,
  },
  // Indian laburnum: hanging chains of yellow flowers (the long-leaf sprites, drooping, tinted gold)
  amaltas: {
    trunkH: [2.3, 2.8], trunkR: 0.2, lean: 0.22, branches: [4, 5], branchLen: [1.6, 2.2], branchUp: 0.5,
    crown: [2.8, 1.9, 4.3], clumps: 16, clumpR: [0.8, 1.2],
    leaf: "#6e9a32", leafDark: "#3f6a1e", flower: "#f2c414", flowerShare: 0.75, bark: "#6a5a48", cards: 16, cardSize: 0.62, cell: 2, droop: 0.85, painted: true,
  },
  bougainvillea: {
    trunkH: [0.25, 0.35], trunkR: 0.05, lean: 0.3, branches: [0, 0], branchLen: [0, 0], branchUp: 0,
    crown: [1.0, 0.75, 0.75], clumps: 7, clumpR: [0.38, 0.55],
    leaf: "#4f7f2a", leafDark: "#2e5418", flower: "#c8177c", flowerShare: 0.85, bark: "#5b4636", cards: 9, cardSize: 0.42, cell: 3, coarse: true,
  },
  // oleander: narrow leaves and pink flowers, taller than it is wide
  kaner: {
    trunkH: [0.3, 0.4], trunkR: 0.05, lean: 0.15, branches: [0, 0], branchLen: [0, 0], branchUp: 0,
    crown: [0.8, 1.0, 1.05], clumps: 7, clumpR: [0.36, 0.5],
    leaf: "#4a7a2c", leafDark: "#2b5019", flower: "#ef6f9f", flowerShare: 0.55, bark: "#5b4636", cards: 9, cardSize: 0.4, cell: 2, droop: 0.3, coarse: true,
  },
  grove: {
    trunkH: [2.6, 3.4], trunkR: 0.26, lean: 0.2, branches: [0, 0], branchLen: [0, 0], branchUp: 0,
    crown: [3.4, 2.4, 5.2], clumps: 6, clumpR: [1.6, 2.1],
    leaf: "#55862f", leafDark: "#2c531a", bark: "#5b4636", cards: 0, cardSize: 0, cell: 0, lite: true,
  },
  groveTall: {
    trunkH: [4.5, 5.5], trunkR: 0.3, lean: 0.1, branches: [0, 0], branchLen: [0, 0], branchUp: 0,
    crown: [2.7, 3.4, 7.4], clumps: 6, clumpR: [1.5, 2.0],
    leaf: "#467a2a", leafDark: "#234815", bark: "#54473a", cards: 0, cardSize: 0, cell: 0, lite: true,
  },
};

// ------------------------------------------------------------------------------------------ wind

/** Sways vertices above the trunk; weight grows with local height, phase with world position. */
class WindPlugin extends MaterialPluginBase {
  static time = 0;
  constructor(m: Material, private from: number, private amount: number) {
    super(m, "TreeWind", 200, { TREEWIND: false });
    this._enable(true);
  }
  override prepareDefines(defines: Record<string, unknown>) {
    defines.TREEWIND = true;
  }
  override getClassName() {
    return "TreeWindPlugin";
  }
  override getUniforms() {
    return {
      ubo: [{ name: "treeWind", size: 4, type: "vec4" }],
      vertex: "uniform vec4 treeWind;",
    };
  }
  override bindForSubMesh(ubo: UniformBuffer) {
    ubo.updateFloat4("treeWind", WindPlugin.time, this.from, this.amount * (0.45 + Wind.gust * 1.2), Wind.gust);
  }
  override getCustomCode(shaderType: string) {
    if (shaderType !== "vertex") return null;
    return {
      CUSTOM_VERTEX_UPDATE_WORLDPOS: `
        #ifdef TREEWIND
        float wH = clamp((positionUpdated.y - treeWind.y) / 4.0, 0.0, 1.0);
        float wP = worldPos.x * 0.23 + worldPos.z * 0.19;
        float wS = sin(treeWind.x * 1.1 + wP) * 0.65 + sin(treeWind.x * 2.7 + wP * 2.1) * 0.25;
        float wF = sin(treeWind.x * 6.3 + positionUpdated.x * 3.1 + positionUpdated.z * 2.7) * 0.25;
        worldPos.x += (wS + wF) * treeWind.z * wH;
        worldPos.z += (wS * 0.55 - wF) * treeWind.z * wH;
        worldPos.y += wF * treeWind.z * 0.4 * wH;
        // leaning away from the sea breeze, more as it gusts
        worldPos.xz += vec2(-0.96, 0.28) * treeWind.w * treeWind.z * 1.1 * wH * wH;
        #endif
      `,
    };
  }
}

// ------------------------------------------------------------------------------------------ geometry

class Geo {
  p: number[] = [];
  n: number[] = [];
  c: number[] = [];
  uv: number[] = [];
  i: number[] = [];
  vert(p: Vector3, n: Vector3, col: Color3, u = 0, v = 0) {
    this.p.push(p.x, p.y, p.z);
    this.n.push(n.x, n.y, n.z);
    this.c.push(col.r, col.g, col.b, 1);
    this.uv.push(u, v);
    return this.p.length / 3 - 1;
  }
  mesh(name: string, scene: Scene) {
    const vd = new VertexData();
    vd.positions = this.p;
    vd.normals = this.n;
    vd.colors = this.c;
    vd.uvs = this.uv;
    vd.indices = this.i;
    const m = new Mesh(name, scene);
    vd.applyToMesh(m);
    return m;
  }
}

const hex = (h: string) => Color3.FromHexString(h);
const jitter = (c: Color3, R: () => number, a: number) => {
  const k = 1 + (R() - 0.5) * a;
  return new Color3(c.r * k, c.g * k, c.b * k);
};

/** A tapered tube along a path; rings are radial-normal shaded. */
function tube(g: Geo, path: Vector3[], radii: number[], seg: number, colAt: (y: number, k: number) => Color3) {
  const base = g.p.length / 3;
  let prevN = Math.abs(path[1].subtract(path[0]).normalize().y) > 0.9 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0);
  for (let r = 0; r < path.length; r++) {
    const t = path[Math.min(r + 1, path.length - 1)].subtract(path[Math.max(r - 1, 0)]).normalize();
    const b = Vector3.Cross(t, prevN).normalize();
    const n = Vector3.Cross(b, t).normalize();
    prevN = n;
    for (let s = 0; s <= seg; s++) {
      const a = (s / seg) * Math.PI * 2;
      const dir = n.scale(Math.cos(a)).addInPlace(b.scale(Math.sin(a)));
      // bark ridges: a little radius wobble around the ring
      const rr = radii[r] * (1 + Math.sin(a * 5 + r * 1.7) * 0.05);
      g.vert(path[r].add(dir.scale(rr)), dir, colAt(path[r].y, s / seg));
    }
  }
  const w = seg + 1;
  for (let r = 0; r < path.length - 1; r++) {
    for (let s = 0; s < seg; s++) {
      const a = base + r * w + s;
      g.i.push(a, a + w, a + 1, a + 1, a + w, a + w + 1);
    }
  }
}

// phones get the 80-triangle blob, PCs the smoother 320-triangle one
const ICO_LO = CreateIcoSphereVertexData({ radius: 1, subdivisions: 1, flat: false });
const ICO_HI = CreateIcoSphereVertexData({ radius: 1, subdivisions: 2, flat: false });

interface Built {
  solid: Geo;
  cards: Geo;
}

function buildTree(spec: Spec, seed: number, low: boolean, coarse = false): Built {
  const R = rng(seed);
  const solid = new Geo();
  const cards = new Geo();
  const bark = hex(spec.bark);
  const leaf = hex(spec.leaf);
  const leafDark = hex(spec.leafDark);
  const flower = spec.flower ? hex(spec.flower) : null;
  const H = spec.trunkH[0] + R() * (spec.trunkH[1] - spec.trunkH[0]);

  // ---- trunk
  const la = R() * Math.PI * 2;
  const lean = new Vector3(Math.cos(la), 0, Math.sin(la)).scale(spec.lean);
  const trunk: Vector3[] = [];
  const tr: number[] = [];
  const steps = spec.column ? 7 : 5;
  for (let k = 0; k <= steps; k++) {
    const t = k / steps;
    const wob = Math.sin(t * 5 + seed) * 0.06;
    trunk.push(new Vector3(lean.x * t * t * H + wob, t * H, lean.z * t * t * H - wob));
    // root flare at the base, then a slow taper
    tr.push(spec.trunkR * (t < 0.12 ? 1.45 - t * 3.2 : 1.05 - t * 0.45) * (spec.column ? 1 - t * 0.5 : 1));
  }
  const barkCol = (y: number, k: number) => {
    if (spec.painted && y < 0.95) return y > 0.82 ? hex("#a8432a") : new Color3(0.9, 0.88, 0.83).scale(0.92 + Math.sin(k * 40) * 0.04);
    const ridge = 0.85 + Math.abs(Math.sin(k * Math.PI * 6 + y * 1.3)) * 0.25;
    const dirt = y < 0.4 ? 0.8 : 1;
    return bark.scale(ridge * dirt);
  };
  tube(solid, trunk, tr, spec.trunkR > 0.5 ? 10 : 7, barkCol);
  if (spec.trunkR > 0.5) {
    // peepal: a few aerial roots / buttresses wrapping the trunk
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2 + R();
      const o = new Vector3(Math.cos(a), 0, Math.sin(a));
      const path = [0, 0.3, 0.6, 1].map((t) => o.scale(spec.trunkR * (1.25 - t * 0.35) + (1 - t) * 0.35).add(new Vector3(0, t * H * 0.3, 0)));
      tube(solid, path, [0.2, 0.15, 0.11, 0.07], 5, barkCol);
    }
  }

  // ---- branches → clump anchors
  const [cr, ch, cy] = spec.crown;
  const C = new Vector3(lean.x * H, cy, lean.z * H);
  const anchors: Vector3[] = [];
  const nb = spec.branches[0] + Math.floor(R() * (spec.branches[1] - spec.branches[0] + 1));
  for (let b = 0; b < nb; b++) {
    const t0 = 0.62 + R() * 0.38;
    const k = Math.min(steps - 1, Math.floor(t0 * steps));
    const start = Vector3.Lerp(trunk[k], trunk[k + 1], t0 * steps - k);
    const az = (b / nb) * Math.PI * 2 + (R() - 0.5) * 0.8;
    const el = spec.branchUp + (R() - 0.5) * 0.3;
    const len = spec.branchLen[0] + R() * (spec.branchLen[1] - spec.branchLen[0]);
    const dir = new Vector3(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));
    const path = [start];
    for (let s = 1; s <= 3; s++) {
      const p = path[s - 1].add(dir.scale(len / 3));
      dir.y += 0.12; // branches curve up towards light
      dir.normalize();
      path.push(p);
    }
    const r0 = spec.trunkR * 0.55;
    tube(solid, path, [r0, r0 * 0.7, r0 * 0.45, r0 * 0.2], 5, barkCol);
    anchors.push(path[3]);
    // one twig fork
    const fork = path[2].add(new Vector3((R() - 0.5) * 1.4, 0.7, (R() - 0.5) * 1.4).scale(len * 0.35));
    tube(solid, [path[2], fork], [r0 * 0.4, r0 * 0.12], 4, barkCol);
    anchors.push(fork);
  }

  // ---- leaf clumps
  const clumps: { c: Vector3; r: number; bloom: boolean }[] = [];
  const inCrown = () => {
    // random point in the crown ellipsoid, biased to its outer shell and upper half
    const u = R() * Math.PI * 2;
    const v = Math.acos(1 - R() * 1.6);
    const s = 0.55 + R() * 0.4;
    return C.add(new Vector3(Math.sin(v) * Math.cos(u) * cr * s, Math.cos(v) * ch * s, Math.sin(v) * Math.sin(u) * cr * s));
  };
  if (spec.column) {
    // ashoka: a tall drooping column, widest low down
    for (let k = 0; k < spec.clumps; k++) {
      const t = k / (spec.clumps - 1);
      const y = H * 0.32 + t * (H * 0.72);
      const w = cr * (1 - t * 0.75) * (0.85 + R() * 0.3);
      const a = R() * Math.PI * 2;
      clumps.push({ c: new Vector3(lean.x * H * t + Math.cos(a) * w * 0.35, y, lean.z * H * t + Math.sin(a) * w * 0.35), r: w * (0.8 + R() * 0.25), bloom: false });
    }
  } else {
    for (const a of anchors) clumps.push({ c: a.clone(), r: spec.clumpR[0] + R() * (spec.clumpR[1] - spec.clumpR[0]), bloom: false });
    while (clumps.length < spec.clumps) clumps.push({ c: inCrown(), r: spec.clumpR[0] + R() * (spec.clumpR[1] - spec.clumpR[0]), bloom: false });
  }
  // keep every clump inside the crown shell, so nothing pokes out as a lone blob
  for (const cl of clumps) {
    const d = cl.c.subtract(C);
    const q = Math.hypot(d.x / cr, d.y / ch, d.z / cr);
    const lim = 0.92 - (cl.r / Math.max(cr, ch)) * 0.35;
    if (q > lim) cl.c = C.add(d.scale(lim / q));
  }
  if (flower) for (const c of clumps) c.bloom = c.c.y > C.y - ch * 0.55 && R() < (spec.flowerShare ?? 0);

  const crownNormal = (p: Vector3) => {
    const d = p.subtract(C);
    return new Vector3(d.x / (cr * cr), d.y / (ch * ch), d.z / (cr * cr)).normalize();
  };
  const shade = (p: Vector3, n: Vector3, base: Color3) => {
    const d = p.subtract(C);
    const q = Math.min(1.2, Math.hypot(d.x / cr, d.y / ch, d.z / cr));
    const ao = Math.max(0.62, Math.min(1, 0.5 + q * 0.55));
    const sky = 0.72 + 0.28 * (n.y * 0.5 + 0.5);
    const c = base.scale(ao * sky);
    if (n.y > 0) c.addInPlace(new Color3(0.025, 0.022, -0.005).scale(n.y)); // warm sun-kissed tops
    return c;
  };

  const ico = low || coarse || spec.lite || spec.coarse ? ICO_LO : ICO_HI;
  const pos = ico.positions!;
  const idx = ico.indices!;
  const cellU = (spec.cell % 2) * 0.5;
  const cellV = Math.floor(spec.cell / 2) * 0.5;
  const nCards = Math.round(spec.cards * (low ? 0.5 : 1));
  for (const cl of clumps) {
    const base = solid.p.length / 3;
    // blooming clumps stay a dull green-red underneath; the bright red is in the flower sprays on top
    const tint = cl.bloom && flower ? Color3.Lerp(leaf, flower, 0.72) : Color3.Lerp(leafDark, leaf, 0.35 + R() * 0.65);
    const ph = R() * 10;
    for (let v = 0; v < pos.length; v += 3) {
      const dir = new Vector3(pos[v], pos[v + 1], pos[v + 2]);
      const bump = 1 + Math.sin(dir.x * 4.1 + ph) * Math.cos(dir.z * 3.7 + ph) * 0.16 + Math.sin(dir.y * 5.3 + ph) * 0.08;
      const p = cl.c.add(new Vector3(dir.x, dir.y * (spec.column ? 0.85 : 0.72), dir.z).scale(cl.r * bump));
      if (spec.droop) p.y -= Math.max(0, -dir.y) * cl.r * 0.25;
      const n = Vector3.Lerp(dir, crownNormal(p), 0.7).normalize();
      solid.vert(p, n, shade(p, n, jitter(tint, R, 0.12)));
    }
    for (const k of idx) solid.i.push(base + k);

    // leaf cards on the clump surface (bigger clumps get more)
    const meanR = (spec.clumpR[0] + spec.clumpR[1]) / 2;
    const myCards = Math.round(nCards * (cl.r / meanR) ** 2);
    for (let k = 0; k < myCards; k++) {
      const u = R() * Math.PI * 2;
      const v = Math.acos(1 - R() * 1.7);
      const dir = new Vector3(Math.sin(v) * Math.cos(u), Math.cos(v), Math.sin(v) * Math.sin(u));
      const p = cl.c.add(new Vector3(dir.x, dir.y * 0.72, dir.z).scale(cl.r * (0.92 + R() * 0.3)));
      const n = Vector3.Lerp(dir, crownNormal(p), 0.6).normalize();
      const t1 = Vector3.Cross(n, Math.abs(n.y) > 0.95 ? Vector3.Right() : Vector3.Up()).normalize();
      let t2 = Vector3.Cross(n, t1).normalize();
      const roll = R() * Math.PI * 2;
      let a1 = t1.scale(Math.cos(roll)).addInPlace(t2.scale(Math.sin(roll)));
      let a2 = t2.scale(Math.cos(roll)).subtractInPlace(t1.scale(Math.sin(roll)));
      if (spec.droop) {
        // long leaves hang: the card's "down" axis points to the ground
        a2 = Vector3.Lerp(a2, new Vector3(0, -1, 0), spec.droop).normalize();
        a1 = Vector3.Cross(a2, n).normalize();
        t2 = a2;
      }
      const s = spec.cardSize * (0.75 + R() * 0.5) * (spec.droop ? 1.3 : 1);
      const hw = a1.scale(s * 0.5);
      const hh = a2.scale(s * 0.5);
      const col = shade(p, n, jitter(cl.bloom && flower && R() < 0.8 ? flower : Color3.Lerp(leafDark, leaf, 0.4 + R() * 0.6), R, 0.18));
      const sub = Math.floor(R() * 2) * 0.25; // two sprites per cell
      const b = cards.vert(p.subtract(hw).subtract(hh), n, col, cellU + sub, cellV);
      cards.vert(p.add(hw).subtract(hh), n, col, cellU + sub + 0.25, cellV);
      cards.vert(p.add(hw).add(hh), n, col, cellU + sub + 0.25, cellV + 0.5);
      cards.vert(p.subtract(hw).add(hh), n, col, cellU + sub, cellV + 0.5);
      cards.i.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
  }
  return { solid, cards };
}

// ------------------------------------------------------------------------------------------ leaf sprites

/** 512 x 512 RGBA: 4 cells (neem, peepal, ashoka, gulmohar) x 2 sprites each, painted in grey (tinted by vertex colour). */
function leafTexture(scene: Scene) {
  const S = 512;
  const tex = new DynamicTexture("leafSprites", { width: S, height: S }, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, S, S);
  const R = rng(77);
  const grey = (k: number) => {
    const g = Math.round(150 + k * 105);
    return `rgb(${g},${g},${g})`;
  };
  const leafShape = (x: number, y: number, len: number, wid: number, ang: number, kind: number) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.fillStyle = grey(R());
    ctx.beginPath();
    if (kind === 1) {
      // peepal: heart with a long drip tip
      ctx.moveTo(0, 0);
      ctx.bezierCurveTo(wid, -len * 0.15, wid * 0.9, len * 0.6, 0, len * 1.25);
      ctx.bezierCurveTo(-wid * 0.9, len * 0.6, -wid, -len * 0.15, 0, 0);
    } else {
      ctx.ellipse(0, len / 2, wid / 2, len / 2, 0, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.strokeStyle = "rgba(90,90,90,0.5)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, len * (kind === 1 ? 1.1 : 0.95));
    ctx.stroke();
    ctx.restore();
  };
  const stem = (x0: number, y0: number, x1: number, y1: number) => {
    ctx.strokeStyle = "rgb(120,120,110)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  };
  for (let cell = 0; cell < 4; cell++) {
    for (let sp = 0; sp < 2; sp++) {
      const ox = (cell % 2) * 256 + sp * 128;
      const oy = Math.floor(cell / 2) * 256;
      ctx.save();
      ctx.beginPath();
      ctx.rect(ox, oy, 128, 256);
      ctx.clip();
      if (cell === 0) {
        // neem: pinnate sprays of serrated, sickle-shaped leaflets
        for (let k = 0; k < 6; k++) {
          const x0 = ox + 20 + R() * 88;
          const y0 = oy + 30 + R() * 190;
          const a = -Math.PI / 2 + (R() - 0.5) * 2.2;
          const L = 60 + R() * 30;
          const x1 = x0 + Math.cos(a) * L;
          const y1 = y0 + Math.sin(a) * L;
          stem(x0, y0, x1, y1);
          for (let j = 1; j < 9; j++) {
            const t = j / 9;
            const px = x0 + (x1 - x0) * t;
            const py = y0 + (y1 - y0) * t;
            for (const side of [-1, 1]) leafShape(px, py, 20, 7, a + side * 1.05 - Math.PI / 2 + Math.PI, 0);
          }
        }
      } else if (cell === 1) {
        for (let k = 0; k < 9; k++) leafShape(ox + 18 + R() * 92, oy + 14 + R() * 170, 40 + R() * 14, 34, (R() - 0.5) * 1.6, 1);
      } else if (cell === 2) {
        // ashoka: long, narrow, wavy leaves hanging straight down
        for (let k = 0; k < 16; k++) {
          const x = ox + 10 + R() * 108;
          const y = oy + R() * 70;
          leafShape(x, y, 110 + R() * 70, 12, (R() - 0.5) * 0.35, 2);
        }
      } else {
        // gulmohar: feathery bipinnate fronds (tinted green or flame-red by the vertex colour)
        for (let k = 0; k < 5; k++) {
          const x0 = ox + 20 + R() * 88;
          const y0 = oy + 40 + R() * 180;
          const a = -Math.PI / 2 + (R() - 0.5) * 2.4;
          const L = 70 + R() * 30;
          const x1 = x0 + Math.cos(a) * L;
          const y1 = y0 + Math.sin(a) * L;
          stem(x0, y0, x1, y1);
          for (let j = 1; j < 14; j++) {
            const t = j / 14;
            for (const side of [-1, 1]) leafShape(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, 11, 6, a + side * 1.3 + Math.PI / 2, 0);
          }
        }
        // a few five-petal flowers
        for (let k = 0; k < 6; k++) {
          const fx = ox + 16 + R() * 96;
          const fy = oy + 20 + R() * 210;
          for (let pt = 0; pt < 5; pt++) leafShape(fx, fy, 13, 11, (pt / 5) * Math.PI * 2, 0);
        }
      }
      ctx.restore();
    }
  }
  tex.update();
  tex.hasAlpha = true;
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  return tex;
}

// ------------------------------------------------------------------------------------------ forest

interface Planted {
  species: Species;
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  coarse: boolean;
}

const VARIANTS: Record<Species, number> = { neem: 3, gulmohar: 2, ashoka: 2, peepal: 1, amaltas: 2, bougainvillea: 2, kaner: 2, grove: 3, groveTall: 2 };

export class Forest {
  private planted: Planted[] = [];
  private R = rng(4242);
  readonly meshes: Mesh[] = [];

  constructor(
    private scene: Scene,
    private low: boolean,
  ) {
    clearCamBlockers(); // (one forest per town: a new game starts the camera's list afresh)
  }

  /** Plant a tree (with a trunk collider, and its leaves fall round it). y = ground height of its
   *  base. Shrubs and the far belts of trees go in with `solid` false: no collider, no falling leaves.
   *  `coarse` trees (the long avenues) get coarser leaf clumps, built as their own variants. */
  plant(species: Species, x: number, z: number, y = 0, scale = 0.9 + this.R() * 0.25, solid = true, coarse = false) {
    const spec = SPECS[species];
    this.planted.push({ species, x, y, z, yaw: this.R() * Math.PI * 2, scale, coarse });
    if (!solid) return;
    TREE_SPOTS.push(new Vector3(x, 0, z));
    // its crown hides Arjun from the camera (a little inside the leaves' outline: their edges are open)
    const [cr, cry, ch] = spec.crown;
    addCamBlocker(x, y + ch * scale, z, cr * scale * 0.75, cry * scale * 0.75);
    const w = spec.trunkR * 2 * scale;
    collider(this.scene, w, Math.min(3, spec.trunkH[0]), w, x, y, z);
  }

  /** Build the meshes once everything is planted. */
  build(cast: (m: Mesh) => void) {
    const scene = this.scene;
    const solidMat = new StandardMaterial("treeMat", scene);
    solidMat.diffuseColor = Color3.White();
    solidMat.specularColor = new Color3(0.03, 0.03, 0.03);
    // light through the leaves: shaded sides never go black against the sun
    solidMat.emissiveColor = new Color3(0.2, 0.22, 0.16);
    new WindPlugin(solidMat, 2.2, 0.06);
    const cardMat = new StandardMaterial("leafCardMat", scene);
    cardMat.diffuseTexture = leafTexture(scene);
    cardMat.specularColor = new Color3(0.04, 0.04, 0.04);
    cardMat.emissiveColor = new Color3(0.24, 0.26, 0.18);
    cardMat.backFaceCulling = false;
    cardMat.alphaCutOff = 0.45;
    new WindPlugin(cardMat, 2.2, 0.08);
    scene.onBeforeRenderObservable.add(() => {
      WindPlugin.time += scene.getEngine().getDeltaTime() / 1000;
    });

    let seed = 11;
    let coarseSeed = 5011; // its own sequence, so the fine trees keep their shapes
    for (const species of Object.keys(VARIANTS) as Species[]) for (const coarse of [false, true]) {
      const trees = this.planted.filter((p) => p.species === species && p.coarse === coarse);
      if (!trees.length) continue;
      const n = Math.min(VARIANTS[species], trees.length);
      for (let v = 0; v < n; v++) {
        const mine = trees.filter((_, i) => i % n === v);
        const built = buildTree(SPECS[species], (coarse ? coarseSeed++ : seed++) * 97 + v * 13, this.low, coarse);
        const tag = `${species}${coarse ? "_c" : ""}${v}`;
        const parts: [Geo, StandardMaterial, string][] = [
          [built.solid, solidMat, `tree_${tag}`],
          [built.cards, cardMat, `leaves_${tag}`],
        ];
        for (const [geo, material, name] of parts) {
          if (!geo.i.length) continue;
          const m = geo.mesh(name, scene);
          m.material = material;
          m.receiveShadows = true;
          m.isPickable = false;
          const buf = new Float32Array(16 * mine.length);
          mine.forEach((t, i) => {
            Matrix.Compose(
              new Vector3(t.scale, t.scale * (0.95 + ((i * 7) % 5) * 0.025), t.scale),
              Quaternion.RotationAxis(Vector3.Up(), t.yaw),
              new Vector3(t.x, t.y, t.z),
            ).copyToArray(buf, i * 16);
          });
          m.thinInstanceSetBuffer("matrix", buf, 16, true);
          m.thinInstanceRefreshBoundingInfo(false);
          m.freezeWorldMatrix();
          // the far belts are only ever seen at a distance: no shadows from them
          if (!SPECS[species].lite) cast(m);
          this.meshes.push(m);
        }
      }
    }
  }
}
