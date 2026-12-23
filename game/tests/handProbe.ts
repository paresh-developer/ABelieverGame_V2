/**
 * Measuring hands against the things they hold: where the fingers really are (sampled along every finger and thumb
 * segment of the worn Blender skeleton, tips included), and how far each point is from the surface of a held thing,
 * described here as a few solid primitives in the thing's own frame (signed distance: negative inside).
 *
 * The bone heads run down the middle of a finger, so the skin is FINGER_R out from them: a point closer than that to
 * a surface has its skin in the object (penetration), and a finger meant to touch it should be no further than a
 * small gap.
 */
import { type AbstractMesh, type FloatArray, Matrix, type TransformNode, Vector3, VertexBuffer } from "@babylonjs/core";
import type { PersonModel } from "../src/npc/PersonModel";

/** Half a finger's thickness (the bone heads run down its middle). */
export const FINGER_R = 0.009;
/** Half the hand's thickness at the palm (the palm centre runs between the wrist and the middle knuckle). */
export const PALM_R = 0.013;

export const DIGITS = ["thumb", "index", "middle", "ring", "pinky"] as const;
export type Digit = (typeof DIGITS)[number];

export interface HandPoint {
  digit: Digit | "palm";
  label: string; // e.g. index_02_r+0.5, or index_02_r#1234 for a skin vertex
  p: Vector3;
  /** the skin's outward normal (skin vertices only) */
  n?: Vector3;
  /** the mesh it is on (skin vertices only) */
  mesh?: AbstractMesh;
}

/** The worn skeleton's bones of a person, by name without the person's prefix. */
export function boneMap(m: PersonModel): Map<string, TransformNode> {
  const bones = new Map<string, TransformNode>();
  const prefix = `${m.root.name}_`;
  for (const n of m.skin!.root.getDescendants(false) as TransformNode[]) if (n.name.startsWith(prefix)) bones.set(n.name.slice(prefix.length), n);
  return bones;
}

const at = (n: TransformNode) => (n.computeWorldMatrix(true), n.getAbsolutePosition().clone());

/** Every finger and thumb of one hand (side 0 left, 1 right), sampled along its segments (world), tips estimated
 *  from the end bone's own direction (a fingertip runs on ~0.85 of the middle segment past the last joint). */
export function handPoints(m: PersonModel, bones: Map<string, TransformNode>, side: 0 | 1, perSeg = 3): HandPoint[] {
  const sd = side ? "r" : "l";
  const out: HandPoint[] = [];
  for (const d of DIGITS) {
    const ns = [1, 2, 3].map((k) => bones.get(`${d}_0${k}_${sd}`));
    if (ns.some((n) => !n)) continue;
    const P = ns.map((n) => at(n!));
    const end = ns[2]!;
    const dir = Vector3.TransformNormal(Vector3.Up(), end.getWorldMatrix()).normalize();
    const tip = P[2].add(dir.scale(Vector3.Distance(P[1], P[2]) * 0.85));
    const chain = [...P, tip];
    for (let s = 0; s < 3; s++)
      for (let i = s === 0 ? 0 : 1; i <= perSeg; i++) {
        const k = i / perSeg;
        out.push({ digit: d, label: `${d}_0${s + 1}_${sd}+${k.toFixed(2)}`, p: Vector3.Lerp(chain[s], chain[s + 1], k) });
      }
  }
  const pc = m.skin?.palmCentre(side, new Vector3());
  if (pc) out.push({ digit: "palm", label: `palm_${sd}`, p: pc });
  return out;
}

/** The point at the end of a finger (its tip), world. */
export function tipOf(pts: HandPoint[], d: Digit) {
  const all = pts.filter((x) => x.digit === d);
  return all[all.length - 1]?.p ?? null;
}

// ------------------------------------------------------------------ the skin itself

interface HandVert {
  mesh: AbstractMesh;
  v: number;
  side: 0 | 1;
  digit: Digit | "palm";
  bone: string;
}
type SkinCache = { verts: HandVert[]; data: Map<AbstractMesh, { pos: FloatArray; nrm: FloatArray | null; idx: FloatArray; wts: FloatArray; idx2: FloatArray | null; wts2: FloatArray | null }> };
const vertCache = new WeakMap<PersonModel, Map<string, SkinCache>>();
const HAND_BONE = /^(hand|thumb|index|middle|ring|pinky)(?:_0\d)?_(l|r)$/;

/**
 * The hands' skin as it is posed now (world): every vertex of the worn body whose strongest bone is a hand or finger
 * bone, skinned on the CPU as the GPU does (the weighted bone matrices, then the mesh's world matrix). "palm" is the
 * hand bone's skin (the palm and the back of the hand).
 */
export function skinHands(m: PersonModel): HandPoint[] {
  return skinOf(m, HAND_BONE, (part) => (part === "hand" ? "palm" : (part as Digit)));
}

/**
 * Any part of the worn body's skin as it is posed now (world), as skinHands: the vertices whose strongest bone matches
 * `re` (group 1 the part, group 2 the side "l" or "r"); `digit` names each point's part (default: the bone's part).
 */
export function skinOf(m: PersonModel, re: RegExp, digit: (part: string) => string = (p) => p): HandPoint[] {
  let byRe = vertCache.get(m);
  if (!byRe) vertCache.set(m, (byRe = new Map()));
  let c = byRe.get(re.source);
  if (!c) {
    c = { verts: [], data: new Map() };
    for (const mesh of m.skin!.meshes) {
      const sk = mesh.skeleton;
      const pos = mesh.getVerticesData(VertexBuffer.PositionKind);
      const idx = mesh.getVerticesData(VertexBuffer.MatricesIndicesKind);
      const wts = mesh.getVerticesData(VertexBuffer.MatricesWeightsKind);
      if (!sk || !pos || !idx || !wts) continue;
      c.data.set(mesh, { pos, nrm: mesh.getVerticesData(VertexBuffer.NormalKind), idx, wts, idx2: mesh.getVerticesData(VertexBuffer.MatricesIndicesExtraKind), wts2: mesh.getVerticesData(VertexBuffer.MatricesWeightsExtraKind) });
      for (let v = 0; v < pos.length / 3; v++) {
        let bi = 0, bw = -1;
        for (let k = 0; k < 4; k++) if (wts[v * 4 + k] > bw) (bw = wts[v * 4 + k]), (bi = idx[v * 4 + k]);
        const name = sk.bones[bi]?.name ?? "";
        const hit = re.exec(name);
        if (!hit) continue;
        c.verts.push({ mesh, v, side: hit[2] === "r" ? 1 : 0, digit: digit(hit[1]) as Digit, bone: name });
      }
    }
    byRe.set(re.source, c);
  }
  const out: HandPoint[] = [];
  const M = new Matrix(), T = new Matrix();
  const P = new Vector3();
  const mats = new Map<AbstractMesh, Float32Array>();
  for (const mesh of c.data.keys()) {
    mesh.skeleton!.prepare(true);
    mats.set(mesh, mesh.skeleton!.getTransformMatrices(mesh));
    mesh.computeWorldMatrix(true);
  }
  for (const h of c.verts) {
    const d = c.data.get(h.mesh)!;
    const sm = mats.get(h.mesh)!;
    M.reset();
    for (let pass = 0; pass < 2; pass++) {
      const ii = pass ? d.idx2 : d.idx, ww = pass ? d.wts2 : d.wts;
      if (!ii || !ww) continue;
      for (let k = 0; k < 4; k++) {
        const w = ww[h.v * 4 + k];
        if (w <= 0) continue;
        Matrix.FromFloat32ArrayToRefScaled(sm, ii[h.v * 4 + k] * 16, w, T);
        M.addToSelf(T);
      }
    }
    Vector3.TransformCoordinatesFromFloatsToRef(d.pos[h.v * 3], d.pos[h.v * 3 + 1], d.pos[h.v * 3 + 2], M, P);
    const W = h.mesh.getWorldMatrix();
    const pt: HandPoint = { digit: h.digit, label: `${h.bone}#${h.v}`, p: Vector3.TransformCoordinates(P, W), mesh: h.mesh };
    if (d.nrm) {
      Vector3.TransformNormalFromFloatsToRef(d.nrm[h.v * 3], d.nrm[h.v * 3 + 1], d.nrm[h.v * 3 + 2], M, P);
      pt.n = Vector3.TransformNormal(P, W).normalize();
    }
    out.push(pt);
  }
  return out;
}

/** One side's skin points. */
export const sideOf = (pts: HandPoint[], side: 0 | 1) => pts.filter((h) => h.label.includes(side ? "_r#" : "_l#"));

// ------------------------------------------------------------------ shapes (signed distance, negative inside)

export type Sdf = (q: Vector3) => number;

/** Signed distance from 2D point (x, y) to a closed polygon (negative inside). */
function polyDist(x: number, y: number, poly: [number, number][]): number {
  let d = Infinity;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[j], [bx, by] = poly[i];
    const ex = bx - ax, ey = by - ay;
    const L = ex * ex + ey * ey;
    const t = L > 0 ? Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / L)) : 0;
    d = Math.min(d, Math.hypot(x - ax - ex * t, y - ay - ey * t));
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside ? -d : d;
}

/** A turned solid (as PujaKit.lathe builds a vessel: [radius, height] points revolved about y), placed at `p`. The
 *  hollow of a cup is taken as filled (what is in it is in the way of a finger too). */
export function lathe(profile: [number, number][], p: [number, number, number] = [0, 0, 0]): Sdf {
  const poly: [number, number][] = [[0, profile[0][1]], ...profile, [0, profile[profile.length - 1][1]]];
  return (q) => polyDist(Math.hypot(q.x - p[0], q.z - p[2]), q.y - p[1], poly);
}

/** A cylinder as PujaKit.cyl / MeshBuilder.CreateCylinder makes it (height, top and bottom diameters), at `p`. */
export function cyl(h: number, dTop: number, dBot: number, p: [number, number, number] = [0, 0, 0]): Sdf {
  return lathe([[dBot / 2, -h / 2], [dTop / 2, h / 2]], p);
}

/** An ellipsoid of diameter d scaled by s, at p (approximate distance, exact on the axes). */
export function ellipsoid(d: number, p: [number, number, number], s: [number, number, number] = [1, 1, 1]): Sdf {
  const r = [d / 2 * s[0], d / 2 * s[1], d / 2 * s[2]];
  const rmin = Math.min(...r);
  return (q) => {
    const x = (q.x - p[0]) / r[0], y = (q.y - p[1]) / r[1], z = (q.z - p[2]) / r[2];
    return (Math.hypot(x, y, z) - 1) * rmin;
  };
}

/** A box of size (w, h, d) at p. */
export function box(w: number, h: number, d: number, p: [number, number, number] = [0, 0, 0]): Sdf {
  return (q) => {
    const dx = Math.abs(q.x - p[0]) - w / 2, dy = Math.abs(q.y - p[1]) - h / 2, dz = Math.abs(q.z - p[2]) - d / 2;
    const out = Math.hypot(Math.max(dx, 0), Math.max(dy, 0), Math.max(dz, 0));
    return out + Math.min(Math.max(dx, dy, dz), 0);
  };
}

export const union = (...s: Sdf[]): Sdf => (q) => Math.min(...s.map((f) => f(q)));
/** `a` with `b` cut out of it (a bowl's open top above its fill). */
export const minus = (a: Sdf, b: Sdf): Sdf => (q) => Math.max(a(q), -b(q));

/** Distance from a world point to a shape given in a node's frame (the node's world matrix: no scaling expected). */
export function distTo(shape: Sdf, world: Matrix, p: Vector3, inv?: Matrix): number {
  const I = inv ?? world.clone().invert();
  return shape(Vector3.TransformCoordinates(p, I));
}

export interface Contact {
  /** deepest skin penetration over all points (m; > 0 means into the thing) and where */
  pen: number;
  penAt: string;
  /** for each digit, its nearest skin gap to the surface (m; <= 0 touching) */
  gap: Record<string, number>;
}

/** Measure one hand's skin (skinHands, one side) against one shape: the deepest vertex inside it, and each digit's
 *  nearest vertex to its surface. */
export function measureSkin(pts: HandPoint[], shape: Sdf, world: Matrix): Contact {
  const inv = world.clone().invert();
  let pen = -Infinity, penAt = "";
  const gap: Record<string, number> = {};
  const L = new Vector3();
  for (const h of pts) {
    Vector3.TransformCoordinatesToRef(h.p, inv, L);
    const s = shape(L);
    if (-s > pen) (pen = -s), (penAt = h.label);
    if (gap[h.digit] === undefined || s < gap[h.digit]) gap[h.digit] = s;
  }
  return { pen, penAt, gap };
}

/**
 * Two hands' skin against each other: how deep any vertex of one lies inside the other (behind the nearest vertex of
 * the other along that vertex's outward normal, within 2 cm of it), the gap between the palms (the hand bones' skin),
 * and between each pair of matching fingertip pads (the end segments' skin).
 */
export function skinTogether(L: HandPoint[], R: HandPoint[]) {
  let pen = 0, penAt = "";
  const inside = (A: HandPoint[], B: HandPoint[]) => {
    for (const a of A) {
      let best = Infinity, bb: HandPoint | null = null;
      for (const b of B) {
        const d = Vector3.DistanceSquared(a.p, b.p);
        if (d < best) (best = d), (bb = b);
      }
      if (!bb?.n || best > 0.0004) continue;
      const depth = -Vector3.Dot(a.p.subtract(bb.p), bb.n);
      if (depth > pen) (pen = depth), (penAt = `${a.label} in ${bb.label}`);
    }
  };
  inside(L, R);
  inside(R, L);
  const minD = (A: HandPoint[], B: HandPoint[]) => {
    let m = Infinity;
    for (const a of A) for (const b of B) m = Math.min(m, Vector3.DistanceSquared(a.p, b.p));
    return Math.sqrt(m);
  };
  const palm = minD(L.filter((h) => h.digit === "palm"), R.filter((h) => h.digit === "palm"));
  const tips = (["index", "middle", "ring"] as const).map((d) => minD(L.filter((h) => h.label.startsWith(`${d}_03`)), R.filter((h) => h.label.startsWith(`${d}_03`))));
  const mid = (A: HandPoint[]) => A.filter((h) => h.digit === "palm").reduce((s, h) => s.addInPlace(h.p), new Vector3()).scaleInPlace(1 / Math.max(1, A.filter((h) => h.digit === "palm").length));
  /** between the middles of the two palms (two palms' thickness when pressed) */
  const centres = Vector3.Distance(mid(L), mid(R));
  return { pen, penAt, palm, tips, centres };
}

/** Measure one hand against one shape. `radius` per point: a finger's half thickness, the palm's for the palm. */
export function measure(pts: HandPoint[], shape: Sdf, world: Matrix): Contact {
  const inv = world.clone().invert();
  let pen = -Infinity, penAt = "";
  const gap: Record<string, number> = {};
  for (const h of pts) {
    const r = h.digit === "palm" ? PALM_R : FINGER_R;
    const s = distTo(shape, world, h.p, inv) - r; // skin to surface
    if (-s > pen) (pen = -s), (penAt = h.label);
    if (gap[h.digit] === undefined || s < gap[h.digit]) gap[h.digit] = s;
  }
  return { pen, penAt, gap };
}
