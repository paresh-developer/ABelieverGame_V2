/**
 * The boats and the people aboard, built in code (no model files): vertex-coloured meshes meant to be drawn as thin
 * instances, one draw call per part however many boats there are.
 *
 * Each kind of boat is two meshes: `paint`, the topsides that take each boat's own colour (the instance colour
 * multiplies the near-white vertex colours), and `trim`, everything that keeps its colour whatever the boat: the
 * antifouling below the waterline, the gunwale rail and stripes, the bare wood inside, thwarts, the outboard, the
 * painted eyes at the bow, masts and sails, the launch's canopy and wheelhouse. Boat-local frame as in boatSim: +z
 * forward, +x starboard, y up from the waterline.
 *
 * The people aboard are small figures in the same way (skin and cloth meshes, each tinted per instance: a skin tone,
 * a shirt), sitting or standing, with a separate pair of arms that swings from the shoulders to row, steer, cast the
 * net or hold a line. Their origin is the hip point a seat gives (boatSim's Seat).
 */
import { Color3, Mesh, Scene, VertexData } from "@babylonjs/core";
import type { BoatKind } from "./boatSim";
import { KINDS } from "./boatSim";

type RGB = [number, number, number];
const hex = (h: string): RGB => {
  const c = Color3.FromHexString(h);
  return [c.r, c.g, c.b];
};

/** A little geometry builder: triangles with their own colours; normals computed at the end. */
export class Geo {
  pos: number[] = [];
  col: number[] = [];
  idx: number[] = [];

  vert(x: number, y: number, z: number, c: RGB) {
    this.pos.push(x, y, z);
    this.col.push(c[0], c[1], c[2], 1);
    return this.pos.length / 3 - 1;
  }

  /** a quad a-b-c-d (counter-clockwise seen from the front) */
  quad(a: number[], b: number[], c: number[], d: number[], col: RGB) {
    const i = this.vert(a[0], a[1], a[2], col);
    this.vert(b[0], b[1], b[2], col);
    this.vert(c[0], c[1], c[2], col);
    this.vert(d[0], d[1], d[2], col);
    this.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }

  tri(a: number[], b: number[], c: number[], col: RGB) {
    const i = this.vert(a[0], a[1], a[2], col);
    this.vert(b[0], b[1], b[2], col);
    this.vert(c[0], c[1], c[2], col);
    this.idx.push(i, i + 1, i + 2);
  }

  /** a box centred at (x, y, z), turned by ry about y and tilted by rx about x */
  box(x: number, y: number, z: number, w: number, h: number, d: number, col: RGB, ry = 0, rx = 0) {
    const cy = Math.cos(ry), sy = Math.sin(ry), cx = Math.cos(rx), sx = Math.sin(rx);
    const P = (px: number, py: number, pz: number) => {
      // tilt about x, then turn about y
      const y1 = py * cx - pz * sx, z1 = py * sx + pz * cx;
      return [x + px * cy + z1 * sy, y + y1, z - px * sy + z1 * cy];
    };
    const hw = w / 2, hh = h / 2, hd = d / 2;
    const v = [
      P(-hw, -hh, -hd), P(hw, -hh, -hd), P(hw, hh, -hd), P(-hw, hh, -hd),
      P(-hw, -hh, hd), P(hw, -hh, hd), P(hw, hh, hd), P(-hw, hh, hd),
    ];
    this.quad(v[0], v[3], v[2], v[1], col); // -z
    this.quad(v[5], v[6], v[7], v[4], col); // +z
    this.quad(v[4], v[7], v[3], v[0], col); // -x
    this.quad(v[1], v[2], v[6], v[5], col); // +x
    this.quad(v[3], v[7], v[6], v[2], col); // top
    this.quad(v[4], v[0], v[1], v[5], col); // bottom
  }

  /** a closed cylinder along y from y0 to y1 at (x, z), n sides */
  cyl(x: number, y0: number, z: number, r: number, h: number, col: RGB, n = 6, rTop = r) {
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
      const p = (a: number, rr: number, y: number) => [x + Math.cos(a) * rr, y, z + Math.sin(a) * rr];
      this.quad(p(a0, r, y0), p(a0, rTop, y0 + h), p(a1, rTop, y0 + h), p(a1, r, y0), col);
      this.tri(p(a0, rTop, y0 + h), [x, y0 + h, z], p(a1, rTop, y0 + h), col);
    }
  }

  /** a rod from a to b (square section) */
  rod(a: number[], b: number[], r: number, col: RGB) {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    const len = Math.hypot(dx, dy, dz);
    // two vectors across the rod
    let ux = -dz, uy = 0, uz = dx;
    if (Math.hypot(ux, uz) < 1e-6) {
      ux = 1;
      uz = 0;
    }
    const ul = Math.hypot(ux, uy, uz);
    ux = (ux / ul) * r;
    uy = (uy / ul) * r;
    uz = (uz / ul) * r;
    // v = d x u
    let vx = dy * uz - dz * uy, vy = dz * ux - dx * uz, vz = dx * uy - dy * ux;
    const vl = Math.hypot(vx, vy, vz) || 1;
    vx = (vx / vl) * r;
    vy = (vy / vl) * r;
    vz = (vz / vl) * r;
    void len;
    const c = (p: number[], su: number, sv: number) => [p[0] + ux * su + vx * sv, p[1] + uy * su + vy * sv, p[2] + uz * su + vz * sv];
    const corners: [number, number][] = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
    for (let i = 0; i < 4; i++) {
      const [s0, t0] = corners[i], [s1, t1] = corners[(i + 1) % 4];
      this.quad(c(a, s0, t0), c(b, s0, t0), c(b, s1, t1), c(a, s1, t1), col);
    }
  }

  /** a low sphere (n x n/2) */
  ball(x: number, y: number, z: number, r: number, col: RGB, n = 8, sy = 1) {
    const m = n / 2;
    for (let j = 0; j < m; j++)
      for (let i = 0; i < n; i++) {
        const P = (ii: number, jj: number) => {
          const th = (ii / n) * Math.PI * 2, ph = (jj / m) * Math.PI;
          return [x + Math.sin(ph) * Math.cos(th) * r, y - Math.cos(ph) * r * sy, z + Math.sin(ph) * Math.sin(th) * r];
        };
        this.quad(P(i, j), P(i, j + 1), P(i + 1, j + 1), P(i + 1, j), col);
      }
  }

  /** a flat ellipse facing along n (filled fan), centre c, axes u and v (unit vectors) */
  disc(c: number[], u: number[], v: number[], ru: number, rv: number, col: RGB, n = 10) {
    const centre = this.vert(c[0], c[1], c[2], col);
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2;
      const cu = Math.cos(a) * ru, sv = Math.sin(a) * rv;
      this.vert(c[0] + u[0] * cu + v[0] * sv, c[1] + u[1] * cu + v[1] * sv, c[2] + u[2] * cu + v[2] * sv, col);
    }
    for (let i = 0; i < n; i++) this.idx.push(centre, centre + 1 + i, centre + 2 + i);
  }

  /** a two-sided flat polygon (a sail, a flag) */
  sheet(pts: number[][], col: RGB) {
    for (let i = 1; i < pts.length - 1; i++) {
      this.tri(pts[0], pts[i], pts[i + 1], col);
      this.tri(pts[0], pts[i + 1], pts[i], col);
    }
  }

  mesh(name: string, scene: Scene) {
    const m = new Mesh(name, scene);
    const vd = new VertexData();
    vd.positions = this.pos;
    vd.indices = this.idx;
    vd.colors = this.col;
    const n: number[] = [];
    VertexData.ComputeNormals(this.pos, this.idx, n);
    vd.normals = n;
    vd.applyToMesh(m);
    return m;
  }
}

// ------------------------------------------------------------------ hulls

interface HullShape {
  len: number;
  beam: number;
  /** keel depth below the waterline and freeboard at the lowest point of the sheer */
  draft: number;
  free: number;
  /** extra height of the gunwale at the bow and stern (the sheer's sweep) */
  bowRise: number;
  sternRise: number;
  /** half width of the transom as a share of the beam (0: a double-ender) */
  transom: number;
  /** stations along the length */
  n: number;
}

/** Half-width (0..1 of half beam) along the hull, u 0 at the stern … 1 at the bow. */
function widthAt(u: number, transom: number) {
  const fwd = Math.sin(Math.min(1, (1 - u) / 0.62) * Math.PI * 0.5); // fine entry towards the bow
  const aft = transom + (1 - transom) * Math.sin(Math.min(1, u / 0.35) * Math.PI * 0.5);
  return Math.max(0, Math.min(fwd, aft));
}

/**
 * Lofts a hull: stations along z, each a V-bottomed, flared section (keel, bilge, topsides, gunwale) mirrored for
 * both sides. Topsides go to `paint`, the bottom (antifouling), the rail stripe, the inside and the floor to `trim`.
 */
function loftHull(paint: Geo, trim: Geo, h: HullShape, bottom: RGB, rail: RGB, inside: RGB, stripe: RGB | null) {
  const { len, beam, draft, free, n } = h;
  const half = beam / 2;
  // section profile from the keel (k 0) to the gunwale (k 4): share of half-width, share of height
  const F = [0, 0.5, 0.84, 0.97, 1];
  const wl = (draft + 0.06) / (draft + free); // the waterline sits at k 1
  const G = [0, wl, wl + (1 - wl) * 0.35, wl + (1 - wl) * 0.75, 1];
  const ring = (u: number) => {
    const z = -len / 2 + u * len;
    const w = half * widthAt(u, h.transom);
    const sheer = free + h.bowRise * Math.pow(Math.max(0, (u - 0.55) / 0.45), 2) + h.sternRise * Math.pow(Math.max(0, (0.3 - u) / 0.3), 2);
    // the keel rises a little to meet the stem at the bow
    const keel = -draft * (1 - 0.65 * Math.pow(Math.max(0, (u - 0.75) / 0.25), 2));
    const pts: number[][] = [];
    for (let k = 0; k < 5; k++) pts.push([w * F[k], keel + (sheer - keel) * G[k], z]);
    return pts;
  };
  const rings: number[][][] = [];
  for (let i = 0; i <= n; i++) rings.push(ring(i / n));
  const mir = (p: number[]) => [-p[0], p[1], p[2]];
  for (let i = 0; i < n; i++) {
    const A = rings[i], B = rings[i + 1];
    for (let k = 0; k < 4; k++) {
      const g = k === 0 ? trim : paint;
      const c: RGB = k === 0 ? bottom : stripe && k === 3 ? stripe : [0.96, 0.96, 0.94];
      const gg = stripe && k === 3 ? trim : g;
      // starboard (+x): outward faces
      gg.quad(A[k], A[k + 1], B[k + 1], B[k], c);
      // port: mirrored, wound the other way
      gg.quad(mir(A[k]), mir(B[k]), mir(B[k + 1]), mir(A[k + 1]), c);
    }
    // the inside, a little inboard, bare wood (wound to face inwards)
    const inset = (p: number[], s: number) => [p[0] * s, p[1], p[2]];
    const fl = Math.min(0.12, free * 0.25);
    const lift = (p: number[]) => [p[0], Math.max(p[1], fl), p[2]];
    for (let k = 1; k < 4; k++) {
      const a0 = lift(inset(A[k], 0.9)), b0 = lift(inset(B[k], 0.9)), b1 = lift(inset(B[k + 1], 0.92)), a1 = lift(inset(A[k + 1], 0.92));
      trim.quad(a0, b0, b1, a1, inside);
      trim.quad(mir(a0), mir(a1), mir(b1), mir(b0), inside);
    }
    // the rail along the top of the gunwale
    const r0 = A[4], r1 = B[4];
    trim.quad([r0[0] * 0.9, r0[1] + 0.05, r0[2]], [r1[0] * 0.9, r1[1] + 0.05, r1[2]], [r1[0] + 0.03, r1[1] + 0.05, r1[2]], [r0[0] + 0.03, r0[1] + 0.05, r0[2]], rail);
    trim.quad([-r0[0] * 0.9, r0[1] + 0.05, r0[2]], [-r0[0] - 0.03, r0[1] + 0.05, r0[2]], [-r1[0] - 0.03, r1[1] + 0.05, r1[2]], [-r1[0] * 0.9, r1[1] + 0.05, r1[2]], rail);
    trim.quad([r0[0] + 0.03, r0[1] + 0.05, r0[2]], [r1[0] + 0.03, r1[1] + 0.05, r1[2]], [r1[0] + 0.03, r1[1] - 0.04, r1[2]], [r0[0] + 0.03, r0[1] - 0.04, r0[2]], rail);
    trim.quad([-r0[0] - 0.03, r0[1] + 0.05, r0[2]], [-r0[0] - 0.03, r0[1] - 0.04, r0[2]], [-r1[0] - 0.03, r1[1] - 0.04, r1[2]], [-r1[0] - 0.03, r1[1] + 0.05, r1[2]], rail);
  }
  // the floor inside, a little above the waterline
  const fy = Math.min(0.12, free * 0.25);
  for (let i = 1; i < n - 1; i++) {
    const A = rings[i], B = rings[i + 1];
    const wa = A[2][0] * 0.82, wb = B[2][0] * 0.82;
    trim.quad([-wa, fy, A[0][2]], [-wb, fy, B[0][2]], [wb, fy, B[0][2]], [wa, fy, A[0][2]], inside);
  }
  // the transom (a flat board across the stern)
  const T = rings[0];
  if (T[4][0] > 0.05) {
    for (let k = 0; k < 4; k++) paint.quad(T[k], mir(T[k]), mir(T[k + 1]), T[k + 1], k === 0 ? bottom : [0.96, 0.96, 0.94]);
  }
  return { rings, widthAt: (u: number) => half * widthAt(u, h.transom), sheerAt: (u: number) => ring(u)[4][1] };
}

/** A painted eye on each side of the bow (the old guardian eyes of the west coast's boats). */
function bowEyes(g: Geo, len: number, at: { widthAt: (u: number) => number; sheerAt: (u: number) => number }, u: number, size: number) {
  const z = -len / 2 + u * len;
  const w = at.widthAt(u) * 0.97;
  const dw = (at.widthAt(u + 0.01) - at.widthAt(u - 0.01)) / (0.02 * len); // the side's slope (narrowing to the bow)
  const y = at.sheerAt(u) - size * 1.6;
  for (const s of [1, -1]) {
    const nl = Math.hypot(1, dw);
    const n = [s / nl, 0, -dw / nl]; // outward from the side
    const tl = Math.hypot(dw, 1);
    const t = [(s * dw) / tl, 0, 1 / tl]; // along the side, towards the bow
    const up = [0, 1, 0];
    const at3 = (d: number) => [s * w + n[0] * d, y, z + n[2] * d];
    g.disc(at3(0.03), t, up, size * 1.5, size * 0.75, [0.97, 0.96, 0.92], 12);
    g.disc(at3(0.04), t, up, size * 0.5, size * 0.5, [0.05, 0.05, 0.06], 8);
    // the red lash curving above it
    const lash = at3(0.035);
    lash[1] += size * 0.7;
    g.disc(lash, t, up, size * 1.75, size * 0.18, [0.75, 0.12, 0.1], 10);
  }
}

export interface KindMeshes {
  paint: Mesh;
  trim: Mesh;
}

/** Builds one kind of boat (both meshes). `low`: fewer stations along the hull. */
export function buildBoat(kind: BoatKind, scene: Scene, low: boolean): KindMeshes {
  const spec = KINDS[kind];
  const paint = new Geo();
  const trim = new Geo();
  const wood = hex("#8a6a48");
  const darkWood = hex("#5e452f");
  const n = low ? 10 : 18;
  if (kind === "fishing") {
    const at = loftHull(paint, trim, { len: spec.len, beam: spec.beam, draft: 0.55, free: 0.75, bowRise: 0.75, sternRise: 0.15, transom: 0.62, n }, hex("#7a2a22"), hex("#f2f0e8"), wood, hex("#f4c430"));
    bowEyes(trim, spec.len, at, 0.9, 0.11);
    // thwarts (seats across), a little foredeck, the outboard on the transom
    for (const z of [-3.55, -0.6, 1.6]) trim.box(0, 0.5, z, spec.beam * 0.82 * (z > 1 ? 0.8 : 1), 0.06, 0.32, wood);
    trim.box(0, 0.62, 3.25, 1.0, 0.06, 1.3, wood);
    trim.box(0, 0.55, -4.75, 0.34, 0.46, 0.42, hex("#2b2f33")); // the motor's cowl
    trim.box(0, 0.79, -4.75, 0.3, 0.04, 0.38, hex("#d9dcdf"));
    trim.box(0, -0.05, -4.82, 0.08, 0.8, 0.1, hex("#2b2f33")); // its leg
    trim.box(0, 0.62, -4.3, 0.04, 0.04, 0.6, hex("#9aa0a6"), 0, 0.2); // the tiller
    // a short mast forward with a saffron pennant; nets heaped amidships
    trim.cyl(0, 0.5, 2.2, 0.05, 2.4, darkWood, 5);
    trim.sheet([[0, 2.85, 2.2], [0, 2.55, 2.2], [0, 2.7, 1.55]], hex("#f08a24"));
    trim.box(0.25, 0.32, 0.6, 1.3, 0.3, 1.1, hex("#3f6b5a"));
    trim.box(-0.4, 0.28, -2.1, 0.7, 0.22, 0.7, hex("#2f5d8a")); // a blue crate
  } else if (kind === "row") {
    loftHull(paint, trim, { len: spec.len, beam: spec.beam, draft: 0.25, free: 0.42, bowRise: 0.18, sternRise: 0.06, transom: 0.55, n: low ? 8 : 12 }, hex("#3b3b36"), hex("#e9e4d6"), wood, null);
    for (const z of [0.15, -1.35, 1.3]) trim.box(0, 0.26, z, spec.beam * 0.78, 0.05, 0.26, wood);
    // the oarlocks
    for (const s of [1, -1]) trim.box(s * 0.66, 0.46, -0.2, 0.06, 0.12, 0.06, hex("#4a4a4a"));
  } else if (kind === "dhow") {
    const at = loftHull(paint, trim, { len: spec.len, beam: spec.beam, draft: 1.4, free: 1.5, bowRise: 1.3, sternRise: 1.1, transom: 0.7, n }, hex("#3a2a20"), hex("#d8c8a8"), hex("#7a5a3a"), hex("#1f6f8b"));
    bowEyes(trim, spec.len, at, 0.92, 0.22);
    // decks: the raised poop at the stern, the main deck, the long beak at the bow
    trim.box(0, 1.35, 0.5, spec.beam * 0.86, 0.1, spec.len * 0.62, hex("#9c7a52"));
    trim.box(0, 2.3, -6.6, spec.beam * 0.86, 0.12, 3.6, hex("#9c7a52"));
    trim.box(0, 1.8, -6.6, spec.beam * 0.88, 1.0, 3.5, hex("#6d4c32"));
    trim.box(0, 2.6, 8.9, 0.22, 0.2, 2.2, darkWood, 0, -0.25);
    // the mast raked forward, the long yard and the lateen sail, cream and weathered
    const mastTop = [0, 13.5, 1.6];
    trim.rod([0, 1.3, 0.6], mastTop, 0.13, darkWood);
    const yA = [0.15, 3.2, 8.2], yB = [0.15, 15.8, -6.2];
    trim.rod(yA, yB, 0.08, darkWood);
    trim.sheet([yA, yB, [0.15, 2.4, -6.3]], hex("#e8dcc0"));
    trim.sheet([[0.17, 6, 3.6], [0.17, 9.9, -0.9], [0.17, 9.7, -0.95], [0.17, 5.8, 3.55]], hex("#c9b98f")); // a seam
    trim.cyl(0, 2.35, -7.6, 0.06, 1.1, darkWood, 4); // the tiller post
  } else {
    // the launch: white hull with a blue band, a canopy over benches, the wheelhouse forward
    loftHull(paint, trim, { len: spec.len, beam: spec.beam, draft: 0.9, free: 1.05, bowRise: 0.45, sternRise: 0.05, transom: 0.86, n }, hex("#7b2c24"), hex("#1d4f91"), hex("#b9a58a"), hex("#1d4f91"));
    // deck, benches along both sides facing in, the canopy on its posts, rails
    trim.box(0, 0.95, -1.4, spec.beam * 0.86, 0.08, spec.len * 0.66, hex("#a98e6c"));
    for (const s of [1, -1]) {
      trim.box(s * 1.45, 1.18, -1.15, 0.5, 0.06, 8.0, hex("#c06a2b"));
      trim.box(s * 1.72, 1.4, -1.15, 0.06, 0.42, 8.0, hex("#c06a2b"));
      for (let z = -5; z <= 2.4; z += 1.85) trim.box(s * 1.8, 2.0, z, 0.07, 2.0, 0.07, hex("#e8e8e2"));
      trim.box(s * 1.82, 1.55, -1.2, 0.04, 0.04, 7.8, hex("#e8e8e2"));
    }
    trim.box(0, 3.05, -1.4, spec.beam * 0.95, 0.1, 8.2, hex("#d9a21b"));
    trim.box(0, 3.12, -1.4, spec.beam * 0.65, 0.06, 8.0, hex("#c0392b"));
    trim.box(0, 1.95, 3.6, 2.3, 1.9, 1.7, hex("#f2f0ea"));
    trim.box(0, 2.45, 4.47, 1.9, 0.6, 0.04, hex("#24343f")); // its windows
    trim.box(0, 3.0, 3.6, 2.5, 0.1, 1.9, hex("#1d4f91"));
    // life rings
    for (const s of [1, -1]) trim.cyl(s * 1.85, 1.3, 1.9, 0.25, 0.08, hex("#f06a1c"), 8);
  }
  const p = paint.mesh(`boat_${kind}_paint`, scene);
  const t = trim.mesh(`boat_${kind}_trim`, scene);
  return { paint: p, trim: t };
}

// ------------------------------------------------------------------ people aboard

export interface CrewMeshes {
  sitSkin: Mesh;
  sitCloth: Mesh;
  standSkin: Mesh;
  standCloth: Mesh;
  arms: Mesh;
  net: Mesh;
  oar: Mesh;
}

/** Shoulder height above the hip point, sitting and standing (the arms' pivot). */
export const SHOULDER_SIT = 0.5;
export const SHOULDER_STAND = 1.3;
/** half the distance between the shoulders */
export const SHOULDER_W = 0.19;

/**
 * Figures for the people aboard. Sitting: hip at the origin, thighs forward along +z, shins down; standing: feet
 * 0.85 m below the origin. Skin parts are white (tinted to a skin tone per instance), cloth near white or pale
 * (tinted to the shirt); a lungi or dhoti a shade darker. The arms hang from the shoulder line (origin at the
 * shoulders' centre), bent a little at the elbow, and are turned about x to swing forward.
 */
export function buildCrew(scene: Scene): CrewMeshes {
  const W: RGB = [1, 1, 1];
  const pale: RGB = [0.92, 0.92, 0.92];
  const lungi: RGB = [0.72, 0.68, 0.62];
  const sitSkin = new Geo(), sitCloth = new Geo(), standSkin = new Geo(), standCloth = new Geo();
  // sitting
  sitCloth.box(0, 0.25, 0, 0.36, 0.5, 0.22, pale); // torso
  sitCloth.box(0, 0.05, 0.2, 0.34, 0.14, 0.44, lungi); // thighs
  sitCloth.box(0, -0.2, 0.42, 0.3, 0.42, 0.16, lungi); // shins in the lungi
  sitSkin.box(0, -0.43, 0.48, 0.24, 0.06, 0.22, W); // feet
  sitSkin.cyl(0, 0.5, 0, 0.05, 0.08, W, 5); // neck
  sitSkin.ball(0, 0.68, 0.01, 0.115, W, 8, 1.15); // head
  sitCloth.cyl(0, 0.74, 0, 0.12, 0.08, [0.95, 0.95, 0.95], 7, 0.1); // cap / folded cloth
  // standing (legs apart, braced for the cast)
  standCloth.box(0, 1.05, 0, 0.38, 0.55, 0.22, pale);
  standCloth.box(-0.11, 0.42, 0.02, 0.15, 0.78, 0.17, lungi);
  standCloth.box(0.11, 0.42, -0.02, 0.15, 0.78, 0.17, lungi);
  standCloth.box(0, 0.72, 0, 0.4, 0.18, 0.24, lungi);
  standSkin.box(-0.12, 0.02, 0.06, 0.12, 0.05, 0.24, W);
  standSkin.box(0.12, 0.02, 0.02, 0.12, 0.05, 0.24, W);
  standSkin.cyl(0, 1.32, 0, 0.05, 0.08, W, 5);
  standSkin.ball(0, 1.5, 0.01, 0.115, W, 8, 1.15);
  standCloth.cyl(0, 1.56, 0, 0.12, 0.08, [0.95, 0.95, 0.95], 7, 0.1);
  // shift the standing figure so its origin is the hip point too (feet 0.85 m below)
  for (const g of [standSkin, standCloth]) for (let i = 1; i < g.pos.length; i += 3) g.pos[i] -= 0.85;
  // arms: from the shoulders down and a little forward, forearms bent forward, hands
  const arms = new Geo();
  for (const s of [1, -1]) {
    arms.rod([s * SHOULDER_W, 0, 0], [s * (SHOULDER_W + 0.03), -0.27, 0.04], 0.045, W);
    arms.rod([s * (SHOULDER_W + 0.03), -0.27, 0.04], [s * (SHOULDER_W - 0.02), -0.38, 0.28], 0.04, W);
    arms.box(s * (SHOULDER_W - 0.03), -0.4, 0.32, 0.07, 0.07, 0.09, W);
  }
  // the cast net in the air: a wide, shallow cone of mesh, drawn from where it opens
  const net = new Geo();
  const N = 12;
  for (let i = 0; i < N; i++) {
    const a0 = (i / N) * Math.PI * 2, a1 = ((i + 1) / N) * Math.PI * 2;
    const c: RGB = [0.8, 0.82, 0.78];
    net.sheet([[0, 0.35, 0], [Math.cos(a0), 0, Math.sin(a0)], [Math.cos(a1), 0, Math.sin(a1)]], c);
  }
  // an oar: the loom from the handle to the oarlock, the blade at the far end (origin at the oarlock)
  const oar = new Geo();
  oar.rod([0, 0, -0.75], [0, 0, 1.9], 0.025, hex("#b08a5a"));
  oar.box(0, 0, 1.95, 0.02, 0.16, 0.5, hex("#8a6a48"));
  return {
    sitSkin: sitSkin.mesh("crew_sit_skin", scene),
    sitCloth: sitCloth.mesh("crew_sit_cloth", scene),
    standSkin: standSkin.mesh("crew_stand_skin", scene),
    standCloth: standCloth.mesh("crew_stand_cloth", scene),
    arms: arms.mesh("crew_arms", scene),
    net: net.mesh("crew_net", scene),
    oar: oar.mesh("boat_oar", scene),
  };
}

/** Where a kind carries its lantern after dark (boat-local). */
export const LAMP_AT: Record<BoatKind, [number, number, number]> = {
  fishing: [0, 2.95, 2.2],
  row: [0, 0.6, -1.9],
  dhow: [0, 13.6, 1.6],
  ferry: [0, 3.3, 3.6],
};
