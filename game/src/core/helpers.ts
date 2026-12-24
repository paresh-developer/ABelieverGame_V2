import {
  Color3,
  DynamicTexture,
  Mesh,
  MeshBuilder,
  PhysicsAggregate,
  PhysicsShapeType,
  Scene,
  StandardMaterial,
  TransformNode,
  Vector3,
  Vector4,
} from "@babylonjs/core";

/** Physics collision groups (bit masks). */
export const GROUP = {
  STATIC: 1,
  PLAYER: 2,
  CAR: 4,
  NPC: 8,
  TRAFFIC: 16,
  PROP: 32,
} as const;

export const ALL_GROUPS = 0xffff;

const matCache = new Map<string, StandardMaterial>();

/** Flat, low-poly friendly material, cached by colour. */
export function mat(scene: Scene, hex: string, opts: { emissive?: number; alpha?: number; spec?: number } = {}) {
  const key = `${hex}|${opts.emissive ?? 0}|${opts.alpha ?? 1}|${opts.spec ?? 0}`;
  let m = matCache.get(key);
  if (m && m.getScene() === scene) return m;
  m = new StandardMaterial(`m_${hex}_${matCache.size}`, scene);
  const c = Color3.FromHexString(hex);
  m.diffuseColor = c;
  m.specularColor = new Color3(opts.spec ?? 0.05, opts.spec ?? 0.05, opts.spec ?? 0.05);
  if (opts.emissive) m.emissiveColor = c.scale(opts.emissive);
  if (opts.alpha !== undefined && opts.alpha < 1) {
    m.alpha = opts.alpha;
    m.backFaceCulling = false;
  }
  matCache.set(key, m);
  return m;
}

export function clearMatCache() {
  matCache.clear();
}

export interface BoxOpts {
  parent?: TransformNode;
  rotY?: number;
  physics?: boolean;
  group?: number;
  shadow?: boolean;
  name?: string;
}

/** Box positioned by its *bottom centre*. */
export function box(scene: Scene, hex: string, w: number, h: number, d: number, x: number, y: number, z: number, o: BoxOpts = {}) {
  const m = MeshBuilder.CreateBox(o.name ?? "box", { width: w, height: h, depth: d }, scene);
  m.position.set(x, y + h / 2, z);
  if (o.rotY) m.rotation.y = o.rotY;
  m.material = mat(scene, hex);
  if (o.parent) m.parent = o.parent;
  if (o.physics) addStatic(m, PhysicsShapeType.BOX, o.group);
  return m;
}

/** Cylinder positioned by its bottom centre. */
export function cyl(
  scene: Scene,
  hex: string,
  dTop: number,
  dBottom: number,
  h: number,
  x: number,
  y: number,
  z: number,
  tess = 8,
  o: BoxOpts = {},
) {
  const m = MeshBuilder.CreateCylinder(o.name ?? "cyl", { diameterTop: dTop, diameterBottom: dBottom, height: h, tessellation: tess }, scene);
  m.position.set(x, y + h / 2, z);
  if (o.rotY) m.rotation.y = o.rotY;
  m.material = mat(scene, hex);
  if (o.parent) m.parent = o.parent;
  if (o.physics) addStatic(m, PhysicsShapeType.CYLINDER, o.group);
  return m;
}

export function sphere(scene: Scene, hex: string, d: number, x: number, y: number, z: number, seg = 6, parent?: TransformNode) {
  const m = MeshBuilder.CreateSphere("sph", { diameter: d, segments: seg }, scene);
  m.position.set(x, y, z);
  m.material = mat(scene, hex);
  if (parent) m.parent = parent;
  return m;
}

export function addStatic(m: Mesh, type: PhysicsShapeType = PhysicsShapeType.BOX, group: number = GROUP.STATIC) {
  const agg = new PhysicsAggregate(m, type, { mass: 0, friction: 0.6, restitution: 0 }, m.getScene());
  agg.shape.filterMembershipMask = group;
  return agg;
}

/** The world's invisible edge: a collider the car is stopped by without crashing (nothing is there to see). */
export function bound(scene: Scene, w: number, h: number, d: number, x: number, y: number, z: number, rotY = 0) {
  const m = collider(scene, w, h, d, x, y, z, 0, rotY);
  m.metadata = { ...(m.metadata ?? {}), bound: true };
  return m;
}

/** An invisible static collider box (bottom-centre positioned). */
export function collider(scene: Scene, w: number, h: number, d: number, x: number, y: number, z: number, rotX = 0, rotY = 0) {
  const m = MeshBuilder.CreateBox("collider", { width: w, height: h, depth: d }, scene);
  m.position.set(x, y + h / 2, z);
  m.rotation.set(rotX, rotY, 0);
  m.isVisible = false;
  addStatic(m);
  return m;
}

/** A flat sign with text (uses system fonts, so Gujarati/Devanagari work via Nirmala UI on Windows). */
/**
 * All painted signs share texture atlas pages (2048 x 1024, 512-px-wide slots), so a town full of
 * shop boards, road signs and hoardings costs one material and, after the static merge, one draw.
 */
let ATLAS_W = 2048;
let ATLAS_H = 1024;
let SLOT_W = 512;
const PAD = 4;
let signScale = 1;
/** Phones (low graphics): paint signs at half resolution, a quarter of the texture memory. Call before building. */
export function setSignResolution(scale: 1 | 0.5) {
  signScale = scale;
  ATLAS_W = 2048 * scale;
  ATLAS_H = 1024 * scale;
  SLOT_W = 512 * scale;
}
interface AtlasPage {
  tex: DynamicTexture;
  mat: StandardMaterial;
  ctx: CanvasRenderingContext2D;
  col: number;
  y: number;
  dirty: boolean;
}
const atlases = new WeakMap<Scene, AtlasPage[]>();

function atlasSlot(scene: Scene, h: number) {
  let pages = atlases.get(scene);
  if (!pages) atlases.set(scene, (pages = []));
  let p = pages[pages.length - 1];
  const fits = (pg: AtlasPage) => pg.y + h + PAD <= ATLAS_H || pg.col + 1 < ATLAS_W / SLOT_W;
  if (!p || !fits(p)) {
    const tex = new DynamicTexture(`signAtlas${pages.length}`, { width: ATLAS_W, height: ATLAS_H }, scene, true);
    tex.anisotropicFilteringLevel = 4;
    const m = new StandardMaterial(`signAtlasMat${pages.length}`, scene);
    m.diffuseTexture = tex;
    m.emissiveColor = new Color3(0.35, 0.35, 0.35);
    m.specularColor = Color3.Black();
    p = { tex, mat: m, ctx: tex.getContext() as unknown as CanvasRenderingContext2D, col: 0, y: 0, dirty: false };
    pages.push(p);
  }
  if (p.y + h + PAD > ATLAS_H) {
    p.col++;
    p.y = 0;
  }
  const slot = { page: p, x: p.col * SLOT_W + PAD, y: p.y + PAD, w: SLOT_W - 2 * PAD, h };
  p.y += h + 2 * PAD;
  if (!p.dirty) {
    p.dirty = true;
    const page = p;
    scene.onBeforeRenderObservable.addOnce(() => {
      page.tex.update();
      page.dirty = false;
    });
  }
  return slot;
}

type Slot = ReturnType<typeof atlasSlot>;
const painted = new WeakMap<Scene, Map<string, Slot>>();

/**
 * Paint something into a sign slot (texture px: w x h) and get a double-sided plane showing it.
 * Pass a `key` when the same picture repeats (shop chains, road signs): it is painted once and shared.
 */
export function atlasPlane(
  scene: Scene,
  name: string,
  w: number,
  h: number,
  texH: number,
  paint: (ctx: CanvasRenderingContext2D, W: number, H: number) => void,
  key?: string,
) {
  const px = Math.max(24, Math.round(texH * signScale));
  let cache = painted.get(scene);
  if (!cache) painted.set(scene, (cache = new Map()));
  const k = key && `${px}|${key}`;
  let s = k ? cache.get(k) : undefined;
  if (!s) {
    s = atlasSlot(scene, px);
    const ctx = s.page.ctx;
    ctx.save();
    ctx.beginPath();
    ctx.rect(s.x, s.y, s.w, s.h);
    ctx.clip();
    ctx.translate(s.x, s.y);
    paint(ctx, s.w, s.h);
    ctx.restore();
    if (k) cache.set(k, s);
  }
  const u0 = s.x / ATLAS_W;
  const u1 = (s.x + s.w) / ATLAS_W;
  const vTop = 1 - s.y / ATLAS_H;
  const vBot = 1 - (s.y + s.h) / ATLAS_H;
  // The back face gets horizontally flipped UVs, so the text reads correctly from both sides.
  const plane = MeshBuilder.CreatePlane(
    name,
    { width: w, height: h, sideOrientation: Mesh.DOUBLESIDE, frontUVs: new Vector4(u0, vBot, u1, vTop), backUVs: new Vector4(u1, vBot, u0, vTop) },
    scene,
  );
  plane.material = s.page.mat;
  return plane;
}

export function sign(
  scene: Scene,
  lines: string[],
  w: number,
  h: number,
  pos: Vector3,
  rotY: number,
  bg = "#c0392b",
  fg = "#fff6dc",
) {
  const texH = Math.max(48, Math.min(256, Math.round((512 * h) / w)));
  const plane = atlasPlane(scene, "sign", w, h, texH, (ctx, W, H) => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);
    const b = Math.max(2, Math.round(W / 100));
    ctx.strokeStyle = fg;
    ctx.lineWidth = b;
    ctx.strokeRect(b, b, W - 2 * b, H - 2 * b);
    ctx.fillStyle = fg;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const lh = H / (lines.length + 0.4);
    lines.forEach((line, i) => {
      const size = Math.floor(lh * (i === 0 ? 0.72 : 0.55));
      ctx.font = `bold ${size}px "Nirmala UI", "Segoe UI", sans-serif`;
      ctx.fillText(line, W / 2, lh * (i + 0.7), W - 4 * b);
    });
  }, `sign|${bg}|${fg}|${lines.join("|")}`);
  plane.position.copyFrom(pos);
  plane.rotation.y = rotY;
  return plane;
}

/** Deterministic RNG so the town is the same every run. */
export function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Shortest signed angle difference. */
export function angleDiff(a: number, b: number) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export const flat = (v: Vector3) => new Vector3(v.x, 0, v.z);
export const dist2D = (a: Vector3, b: Vector3) => Math.hypot(a.x - b.x, a.z - b.z);
