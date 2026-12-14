import { Color3, Matrix, Mesh, Scene, StandardMaterial, type Texture, Vector3, VertexData } from "@babylonjs/core";
import { rng } from "../core/helpers";

/**
 * Lived-in Indian town facades, generated as plain vertex-coloured geometry:
 * grime-graded walls, floor bands, windows with chajja sunshades and grills, rain streaks,
 * balconies with railings and drying clothes, AC units, drain pipes, rooftop stair rooms,
 * dish antennas and overhead cables. Everything in one group (a side of town) is one mesh,
 * so the whole town's detail costs a handful of draws and no textures.
 */

const v3 = (x: number, y: number, z: number) => new Vector3(x, y, z);

class Builder {
  p: number[] = [];
  n: number[] = [];
  c: number[] = [];
  i: number[] = [];
  uv: number[] = [];
  /** World-space UV for a vertex on a face with normal n: walls take (along, up), floors (x, z). */
  private pushUV(w: Vector3, n: Vector3) {
    const T = 3.2; // metres per plaster repeat
    if (Math.abs(n.y) > 0.6) this.uv.push(w.x / T, w.z / T);
    else this.uv.push((w.x * Math.abs(n.z) + w.z * Math.abs(n.x)) / T, w.y / T);
  }
  /** Local → world transform for the parts being added. */
  m = Matrix.Identity();

  private quad(a: Vector3, b: Vector3, c: Vector3, d: Vector3, n: Vector3, col: Color3) {
    const base = this.p.length / 3;
    const wn = Vector3.TransformNormal(n, this.m).normalize();
    for (const v of [a, b, c, d]) {
      const w = Vector3.TransformCoordinates(v, this.m);
      this.p.push(w.x, w.y, w.z);
      this.c.push(col.r, col.g, col.b, 1);
      this.pushUV(w, wn);
    }
    for (let k = 0; k < 4; k++) this.n.push(wn.x, wn.y, wn.z);
    this.i.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }

  /** A quad whose winding is chosen to face `n` (local space), whatever order its corners come in. */
  quadAuto(a: Vector3, b: Vector3, c: Vector3, d: Vector3, n: Vector3, col: Color3) {
    if (Vector3.Dot(Vector3.Cross(b.subtract(a), c.subtract(a)), n) < 0) this.quad(a, d, c, b, n, col);
    else this.quad(a, b, c, d, n, col);
  }

  /** Axis-aligned (in local space) box by centre and size; `skip` drops faces (e.g. "b" for a wall-mounted back). */
  box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, col: Color3, skip = "", tilt?: Matrix) {
    const hx = sx / 2;
    const hy = sy / 2;
    const hz = sz / 2;
    const saved = this.m;
    if (tilt) this.m = tilt.multiply(Matrix.Translation(cx, cy, cz)).multiply(saved);
    const o = tilt ? v3(0, 0, 0) : v3(cx, cy, cz);
    const P = (x: number, y: number, z: number) => v3(o.x + x * hx, o.y + y * hy, o.z + z * hz);
    const under = col.scale(0.62); // faces pointing down sit in shadow
    if (!skip.includes("f")) this.quad(P(-1, -1, 1), P(1, -1, 1), P(1, 1, 1), P(-1, 1, 1), v3(0, 0, 1), col);
    if (!skip.includes("b")) this.quad(P(1, -1, -1), P(-1, -1, -1), P(-1, 1, -1), P(1, 1, -1), v3(0, 0, -1), col);
    if (!skip.includes("r")) this.quad(P(1, -1, 1), P(1, -1, -1), P(1, 1, -1), P(1, 1, 1), v3(1, 0, 0), col);
    if (!skip.includes("l")) this.quad(P(-1, -1, -1), P(-1, -1, 1), P(-1, 1, 1), P(-1, 1, -1), v3(-1, 0, 0), col);
    if (!skip.includes("t")) this.quad(P(-1, 1, 1), P(1, 1, 1), P(1, 1, -1), P(-1, 1, -1), v3(0, 1, 0), col);
    if (!skip.includes("d")) this.quad(P(-1, -1, -1), P(1, -1, -1), P(1, -1, 1), P(-1, -1, 1), v3(0, -1, 0), under);
    this.m = saved;
  }

  /** A flat panel on the local +z side (facing +z). */
  panel(cx: number, cy: number, z: number, w: number, h: number, col: Color3) {
    this.quad(v3(cx - w / 2, cy - h / 2, z), v3(cx + w / 2, cy - h / 2, z), v3(cx + w / 2, cy + h / 2, z), v3(cx - w / 2, cy + h / 2, z), v3(0, 0, 1), col);
  }

  /** A wall face (facing local +z at z) graded with grime: dark, damp base → clean top. */
  wall(x0: number, x1: number, z: number, h: number, col: Color3, n = v3(0, 0, 1)) {
    const bands: [number, number][] = [
      [0, 0.78],
      [0.9, 0.9],
      [Math.min(2.4, h * 0.4), 0.98],
      [h - 0.6, 1.0],
      [h, 0.9], // a darker rain line under the parapet
    ];
    for (let k = 0; k < bands.length - 1; k++) {
      const [y0, s0] = bands[k];
      const [y1, s1] = bands[k + 1];
      if (y1 <= y0) continue;
      const base = this.p.length / 3;
      const pts: [Vector3, number][] = [
        [v3(x0, y0, z), s0],
        [v3(x1, y0, z), s0],
        [v3(x1, y1, z), s1],
        [v3(x0, y1, z), s1],
      ];
      const wn = Vector3.TransformNormal(n, this.m).normalize();
      for (const [v, s] of pts) {
        const w = Vector3.TransformCoordinates(v, this.m);
        this.p.push(w.x, w.y, w.z);
        this.c.push(col.r * s, col.g * s, col.b * s, 1);
        this.pushUV(w, wn);
      }
      for (let q = 0; q < 4; q++) this.n.push(wn.x, wn.y, wn.z);
      this.i.push(base, base + 2, base + 1, base, base + 3, base + 2);
    }
  }

  get verts() {
    return this.p.length / 3;
  }

  mesh(name: string, scene: Scene, mat: StandardMaterial) {
    const vd = new VertexData();
    vd.positions = this.p;
    vd.normals = this.n;
    vd.colors = this.c;
    vd.indices = this.i;
    if (this.uv.length) vd.uvs = this.uv;
    const m = new Mesh(name, scene);
    vd.applyToMesh(m);
    m.material = mat;
    m.receiveShadows = true;
    m.isPickable = false;
    m.freezeWorldMatrix();
    return m;
  }
}

export interface BuildingSpec {
  /** Footprint centre. */
  x: number;
  z: number;
  /** Width of the front face, depth back from it, height. */
  w: number;
  d: number;
  h: number;
  /** Direction the front faces (unit, axis-aligned). */
  face: Vector3;
  colour: string;
  /** What happens on the ground floor: a shop (keep it clear), a house (door + windows) or nothing. */
  ground: "shop" | "house" | "blank";
  /** Side walls can be seen (detached houses). */
  sides?: boolean;
  group: string;
}

const C = (h: string) => Color3.FromHexString(h);
const TRIM = C("#efe8da");
const GLASS = C("#2b3440");
const GRILL = C("#3b3f42");
const FRAME = C("#e9e4d8");
const AC = C("#dcdcd6");
const PIPE = C("#8d9396");
const CLOTHES = ["#c0392b", "#f1c40f", "#2e86c1", "#8e44ad", "#e67e22", "#16a085", "#ecf0f1", "#d35400"].map(C);

export class Facades {
  private groups = new Map<string, Builder>();
  private lit = new Builder();
  private R = rng(2718);
  readonly meshes: Mesh[] = [];
  /** Weathered plaster multiplied over the painted walls (see Grime). */
  plaster: Texture | null = null;

  constructor(
    private scene: Scene,
    private low: boolean,
  ) {}

  private g(name: string) {
    let b = this.groups.get(name);
    if (!b) this.groups.set(name, (b = new Builder()));
    return b;
  }

  /** Add one building's facade detail (its body is drawn here too: graded walls + roof). */
  building(s: BuildingSpec) {
    const R = this.R;
    const b = this.g(s.group);
    const yaw = Math.atan2(s.face.x, s.face.z);
    // local frame: front face at z = +d/2 facing +z, x across the front
    b.m = Matrix.RotationY(yaw).multiply(Matrix.Translation(s.x, 0, s.z));
    this.lit.m = b.m;
    const wall = C(s.colour).scale(0.94 + R() * 0.08);
    const trim = Color3.Lerp(TRIM, wall, 0.25);
    const hw = s.w / 2;
    const hd = s.d / 2;
    const zf = hd;

    // body: four graded walls + roof slab
    b.wall(-hw, hw, zf, s.h, wall);
    b.m = Matrix.RotationY(yaw + Math.PI).multiply(Matrix.Translation(s.x, 0, s.z));
    b.wall(-hw, hw, hd, s.h, wall);
    b.m = Matrix.RotationY(yaw + Math.PI / 2).multiply(Matrix.Translation(s.x, 0, s.z));
    b.wall(-hd, hd, hw, s.h, wall);
    b.m = Matrix.RotationY(yaw - Math.PI / 2).multiply(Matrix.Translation(s.x, 0, s.z));
    b.wall(-hd, hd, hw, s.h, wall);
    b.m = Matrix.RotationY(yaw).multiply(Matrix.Translation(s.x, 0, s.z));
    b.box(0, s.h - 0.01, 0, s.w, 0.02, s.d, C("#9c958a"), "fblrd");

    // plinth + floor bands all round
    b.box(0, 0.25, 0, s.w + 0.08, 0.5, s.d + 0.08, wall.scale(0.72), "td");
    const floors = Math.max(1, Math.round(s.h / 3));
    for (let f = 1; f < floors; f++) b.box(0, f * 3, 0, s.w + 0.2, 0.18, s.d + 0.2, trim);

    // drain pipe down a front corner
    if (R() < 0.65) {
      const px = (R() < 0.5 ? -1 : 1) * (hw - 0.25);
      b.box(px, s.h / 2, zf + 0.07, 0.1, s.h, 0.1, PIPE, "bd");
      b.box(px, 0.15, zf + 0.25, 0.1, 0.1, 0.3, PIPE);
    }

    // ---- windows, floor by floor
    const firstFloor = s.ground === "house" ? 0 : 1;
    const wantSide = s.sides && !this.low;
    for (let f = firstFloor; f < floors; f++) {
      const y0 = f * 3;
      const n = Math.max(1, Math.floor((s.w - 0.8) / 2.6));
      const balcony = f >= 1 && R() < 0.4;
      if (balcony) this.balcony(b, s.w * (0.45 + R() * 0.3), y0, zf, trim);
      for (let k = 0; k < n; k++) {
        const x = -hw + (s.w / n) * (k + 0.5);
        if (s.ground === "house" && f === 0 && Math.abs(x) < 1.2) continue; // the door is there
        if (R() < 0.12) continue;
        this.window(b, x, y0, zf, wall, trim, f === 0);
      }
      if (wantSide) {
        // side windows on detached houses
        for (const side of [-1, 1]) {
          b.m = Matrix.RotationY(yaw + (side * Math.PI) / 2).multiply(Matrix.Translation(s.x, 0, s.z));
          this.lit.m = b.m;
          const m = Math.max(1, Math.floor((s.d - 2) / 3.4));
          for (let k = 0; k < m; k++) if (R() < 0.7) this.window(b, -hd + (s.d / m) * (k + 0.5), y0, hw, wall, trim, f === 0);
          b.m = Matrix.RotationY(yaw).multiply(Matrix.Translation(s.x, 0, s.z));
          this.lit.m = b.m;
        }
      }
    }

    // ---- roof life
    if (R() < 0.55 && s.h > 5) {
      // stair room (mumty) with its door
      const mx = (R() - 0.5) * (s.w - 3);
      const mz = -hd + 1.6;
      b.box(mx, s.h + 1.3, mz, 2.4, 2.6, 2.4, wall.scale(0.96), "d");
      b.box(mx, s.h + 2.62, mz, 2.7, 0.08, 2.7, trim);
      b.panel(mx, s.h + 1.0, mz + 1.21, 0.9, 2.0, C("#6b4f3a"));
    }
    if (R() < 0.45) {
      // dish antenna on a short pole
      const dx = (R() - 0.5) * (s.w - 1.5);
      const dz = (R() - 0.5) * (s.d - 3);
      b.box(dx, s.h + 0.45, dz, 0.06, 0.9, 0.06, PIPE);
      const tilt = Matrix.RotationX(-0.9).multiply(Matrix.RotationY(R() * 6.28));
      b.box(dx, s.h + 1.0, dz, 0.75, 0.75, 0.05, C("#d0d3d4"), "", tilt);
    }
    if (R() < 0.35 && !this.low) {
      // clothes drying on the roof line
      const y = s.h + 1.5;
      const z = (R() - 0.5) * (s.d - 3);
      b.box(0, y, z, s.w * 0.7, 0.02, 0.02, GRILL);
      for (let k = 0; k < 5; k++) {
        const cl = CLOTHES[Math.floor(R() * CLOTHES.length)];
        b.box(-s.w * 0.3 + k * s.w * 0.14 + R() * 0.2, y - 0.4, z, 0.55, 0.8 * (0.7 + R() * 0.5), 0.02, cl);
      }
    }
  }

  private window(b: Builder, x: number, y0: number, zf: number, wall: Color3, trim: Color3, ground: boolean) {
    const R = this.R;
    const ww = 1.1;
    const wh = 1.3;
    const cy = y0 + (ground ? 1.5 : 1.65);
    // rain streak under the window
    b.panel(x, cy - wh / 2 - 0.6, zf + 0.012, ww * 0.8, 1.1, wall.scale(0.84));
    // frame (projecting) + dark glass + grill
    b.box(x, cy, zf + 0.04, ww + 0.16, wh + 0.16, 0.08, FRAME, "b");
    const glass = b.verts;
    b.panel(x, cy, zf + 0.085, ww, wh, GLASS.scale(0.9 + R() * 0.25));
    void glass;
    if (!this.low) {
      for (const gx of [-0.28, 0, 0.28]) b.box(x + gx, cy, zf + 0.11, 0.035, wh, 0.035, GRILL, "bd");
      b.box(x, cy, zf + 0.11, ww, 0.035, 0.035, GRILL, "b");
    }
    // some rooms have their lights on (separate glowing mesh)
    if (R() < 0.22) this.lit.panel(x, cy, zf + 0.09, ww - 0.1, wh - 0.1, Color3.White());
    // chajja sunshade
    b.box(x, cy + wh / 2 + 0.2, zf + 0.25, ww + 0.5, 0.07, 0.5, trim, "b");
    // AC unit hanging below some windows
    if (R() < 0.22) {
      b.box(x + (R() - 0.5) * 0.4, cy - wh / 2 - 0.45, zf + 0.2, 0.8, 0.55, 0.32, AC, "b");
      b.panel(x, cy - wh / 2 - 0.45, zf + 0.37, 0.42, 0.42, C("#6d6d6a"));
    }
  }

  private balcony(b: Builder, w: number, y0: number, zf: number, trim: Color3) {
    const R = this.R;
    const x = (R() - 0.5) * 1.2;
    const dep = 1.0;
    b.box(x, y0 + 0.06, zf + dep / 2, w, 0.14, dep, trim, "b");
    // MS railing: top rail + balusters
    const ry = y0 + 0.13;
    b.box(x, ry + 0.95, zf + dep - 0.04, w, 0.05, 0.05, GRILL, "b");
    for (const s of [-1, 1]) b.box(x + (s * w) / 2 - s * 0.03, ry + 0.95, zf + dep / 2, 0.05, 0.05, dep, GRILL);
    const n = Math.floor(w / (this.low ? 0.5 : 0.2));
    for (let k = 0; k <= n; k++) b.box(x - w / 2 + (w / n) * k, ry + 0.47, zf + dep - 0.04, 0.025, 0.95, 0.025, GRILL, "btd");
    // a saree or towels drying over the rail
    if (R() < 0.6) {
      const cl = CLOTHES[Math.floor(R() * CLOTHES.length)];
      b.box(x + (R() - 0.5) * (w - 1.2), ry + 0.55, zf + dep + 0.01, 0.9 + R() * 0.6, 0.85, 0.02, cl);
    }
  }

  /**
   * A tall block of the new town, all four sides drawn (seen from everywhere):
   * - flats: stilt parking under 5-12 floors of homes, balconies in stacks with washing on the
   *   rails, AC units, a lift room and black water tanks on the roof;
   * - office: bands of blue glass and grey spandrels with vertical fins;
   * - mall: tall floors, a glass atrium over the entrance, coloured cladding bands, a canopy.
   * Windows are lighter than the shop rows' (no frames or grills) and the far sides of the
   * flats carry fewer: they are 25-40 m away and many of them. Lit windows glow at night.
   */
  tower(s: { x: number; z: number; w: number; d: number; floors: number; face: Vector3; colour: string; kind: "flats" | "office" | "mall"; group: string }) {
    const R = this.R;
    const b = this.g(s.group);
    const yaw = Math.atan2(s.face.x, s.face.z);
    const fh = s.kind === "mall" ? 4.5 : s.kind === "office" ? 3.6 : 3;
    const H = s.floors * fh;
    const hw = s.w / 2;
    const hd = s.d / 2;
    const at = (turn: number) => {
      b.m = Matrix.RotationY(yaw + turn).multiply(Matrix.Translation(s.x, 0, s.z));
      this.lit.m = b.m;
    };
    // the four faces: [turn, width across, distance out]
    const faces: [number, number, number][] = [
      [0, s.w, hd],
      [Math.PI, s.w, hd],
      [Math.PI / 2, s.d, hw],
      [-Math.PI / 2, s.d, hw],
    ];
    const wall = C(s.colour).scale(0.95 + R() * 0.06);
    const trim = Color3.Lerp(TRIM, wall, 0.2);

    if (s.kind === "office") {
      const glass = C("#2f4f6b").scale(0.9 + R() * 0.15);
      const spandrel = C("#b9bec4");
      at(0);
      for (let f = 0; f < s.floors; f++) {
        const y = f * fh;
        b.box(0, y + 0.45, 0, s.w, 0.9, s.d, spandrel, "td");
        b.box(0, y + 0.9 + (fh - 0.9) / 2, 0, s.w - 0.06, fh - 0.9, s.d - 0.06, glass, "td");
        // lights on in some of the offices, late
        for (const [turn, width, out] of faces) {
          at(turn);
          const n = Math.floor(width / 3);
          for (let k = 0; k < n; k++) if (R() < 0.3) this.lit.panel(-width / 2 + (width / n) * (k + 0.5), y + 0.9 + (fh - 0.9) / 2, out + 0.02, width / n - 0.4, fh - 1.3, Color3.White());
        }
        at(0);
      }
      // vertical fins on the front and back, a crown and the plant room on top
      for (const turn of [0, Math.PI]) {
        at(turn);
        for (let x = -hw + 1; x <= hw - 1 + 1e-3; x += 2) b.box(x, H / 2, hd + 0.2, 0.14, H, 0.4, spandrel, "b");
      }
      at(0);
      b.box(0, H + 0.6, 0, s.w + 0.3, 1.2, s.d + 0.3, spandrel, "d");
      b.box(-hw * 0.3, H + 2.4, -hd * 0.2, s.w * 0.4, 2.4, s.d * 0.4, C("#8d9396"), "d");
      b.box(0, 1.6, hd + 1.6, 6, 0.2, 3.2, trim); // porch over the door
      b.panel(0, 1.35, hd + 0.01, 3, 2.7, C("#1d2833"));
      return;
    }

    // body: four graded walls and the roof
    for (const [turn, width, out] of faces) {
      at(turn);
      b.wall(-width / 2, width / 2, out, H, wall);
    }
    at(0);
    b.box(0, H - 0.01, 0, s.w, 0.02, s.d, C("#9c958a"), "fblrd");
    // floor bands all round, and the parapet
    for (let f = 1; f < s.floors; f++) b.box(0, f * fh, 0, s.w + 0.18, 0.16, s.d + 0.18, trim, "");
    b.box(0, H + 0.5, hd - 0.08, s.w, 1.0, 0.16, trim);
    b.box(0, H + 0.5, -hd + 0.08, s.w, 1.0, 0.16, trim);
    b.box(hw - 0.08, H + 0.5, 0, 0.16, 1.0, s.d - 0.32, trim);
    b.box(-hw + 0.08, H + 0.5, 0, 0.16, 1.0, s.d - 0.32, trim);

    if (s.kind === "mall") {
      // glass atrium over the entrance, cladding bands, shop windows lit along the ground floor
      at(0);
      const glass = C("#3d6378");
      const aw = s.w * 0.4;
      b.box(0, H / 2 + 0.6, hd + 0.3, aw, H - 1.2, 0.6, glass, "b");
      for (let x = -aw / 2 + 1.5; x < aw / 2 - 0.5; x += 1.5) b.box(x, H / 2 + 0.6, hd + 0.62, 0.08, H - 1.2, 0.06, C("#d0d3d4"), "b");
      const band = C(["#c0392b", "#d35400", "#1f618d"][Math.floor(R() * 3)]);
      for (let f = 1; f < s.floors; f++) {
        for (const side of [-1, 1]) b.box(side * (aw / 2 + (hw - aw / 2) / 2), f * fh + 0.6, hd + 0.06, hw - aw / 2 - 0.2, 0.9, 0.12, band, "b");
      }
      for (const side of [-1, 1]) {
        const cx = side * (aw / 2 + (hw - aw / 2) / 2);
        b.panel(cx, 1.6, hd + 0.02, hw - aw / 2 - 1, 2.6, C("#2b3440"));
        this.lit.panel(cx, 1.6, hd + 0.03, hw - aw / 2 - 1.2, 2.4, Color3.White());
      }
      b.box(0, 3.6, hd + 2.2, aw + 2, 0.3, 4.4, trim); // canopy over the doors
      for (const side of [-1, 1]) b.box(side * (aw / 2 + 0.8), 1.8, hd + 4.1, 0.25, 3.6, 0.25, C("#8d9396"));
      // windows high up on the side walls, a lift room and plant on the roof
      for (const [turn, width, out] of faces.slice(2)) {
        at(turn);
        for (let f = 1; f < s.floors; f++) for (let x = -width / 2 + 3; x < width / 2 - 2; x += 4) b.panel(x, f * fh + 2.2, out + 0.02, 2.4, 1.4, GLASS);
      }
      at(0);
      b.box(-hw * 0.4, H + 1.5, 0, 4, 3, 4, wall.scale(0.95), "d");
      for (let k = 0; k < 3; k++) b.box(hw * 0.2 + k * 2.2, H + 0.6, -hd * 0.4, 1.6, 1.2, 1.2, AC);
      return;
    }

    // ---- flats
    // stilt parking: the ground floor is open, dark, on pillars
    for (const [turn, width, out] of faces) {
      at(turn);
      b.panel(0, 1.3, out + 0.01, width - 0.6, 2.6, C("#3a3633"));
      for (let x = -width / 2 + 0.3; x <= width / 2 - 0.3 + 1e-3; x += Math.max(2.5, (width - 0.6) / Math.round((width - 0.6) / 3.5))) b.box(x, 1.3, out + 0.12, 0.45, 2.6, 0.25, wall.scale(0.85), "b");
    }
    const detail = !this.low;
    for (const [fi, [turn, width, out]] of faces.entries()) {
      at(turn);
      const front = fi < 2; // front and back: homes; the sides: the stair and bathroom windows
      const n = front ? Math.max(2, Math.floor((width - 1) / 2.4)) : Math.max(1, Math.floor((width - 1) / 3.2));
      // balconies stack up in columns on the front (two) and the back (one)
      const bcols = fi === 0 ? [1, n - 2] : fi === 1 ? [Math.floor(n / 2)] : [];
      for (let f = 1; f < s.floors; f++) {
        const y0 = f * fh;
        for (let k = 0; k < n; k++) {
          const x = -width / 2 + (width / n) * (k + 0.5);
          if (bcols.includes(k)) {
            this.flatBalcony(b, x, y0, out, Math.min(2.6, width / n + 0.5), wall, trim, detail);
            continue;
          }
          if (!front && !detail && k % 2) continue;
          const cy = y0 + 1.6;
          b.panel(x, cy, out + 0.02, 1.1, 1.25, GLASS.scale(0.9 + R() * 0.25));
          b.box(x, cy + 0.82, out + 0.22, 1.5, 0.07, 0.44, trim, "b"); // chajja
          if (R() < 0.25) this.lit.panel(x, cy, out + 0.03, 1.0, 1.15, Color3.White());
          if (R() < (front ? 0.12 : 0.25)) {
            b.box(x + (R() - 0.5) * 0.3, cy - 1.05, out + 0.18, 0.8, 0.55, 0.32, AC, "b");
            b.panel(x, cy - 1.05, out + 0.35, 0.42, 0.42, C("#6d6d6a"));
          }
        }
      }
    }
    // roof: the lift and stair room, black water tanks on a frame, a dish
    at(0);
    b.box(hw * 0.25, H + 1.6, -hd * 0.25, 3.2, 3.2, 3.6, wall.scale(0.96), "d");
    b.box(hw * 0.25, H + 3.25, -hd * 0.25, 3.5, 0.1, 3.9, trim);
    const tanks = 2 + Math.floor(R() * 3);
    b.box(-hw * 0.4, H + 0.6, hd * 0.2, tanks * 1.6 + 0.2, 0.12, 1.8, GRILL); // the frame they sit on
    for (const lx of [-hw * 0.4 - tanks * 0.8 + 0.2, -hw * 0.4 + tanks * 0.8 - 0.2]) b.box(lx, H + 0.3, hd * 0.2, 0.1, 0.6, 1.6, GRILL);
    for (let k = 0; k < tanks; k++) this.prism(b, -hw * 0.4 - (tanks - 1) * 0.8 + k * 1.6, H + 0.66, hd * 0.2, 0.68, 1.45, C("#1b1c1d"));
    if (R() < 0.6) {
      b.box(hw * 0.6, H + 0.5, hd * 0.5, 0.06, 1.0, 0.06, PIPE);
      b.box(hw * 0.6, H + 1.1, hd * 0.5, 0.75, 0.75, 0.05, C("#d0d3d4"), "", Matrix.RotationX(-0.9).multiply(Matrix.RotationY(R() * 6.28)));
    }
  }

  /** A flat's balcony: slab, a solid parapet with a rail on top, the door behind, washing on the rail. */
  private flatBalcony(b: Builder, x: number, y0: number, out: number, w: number, wall: Color3, trim: Color3, detail: boolean) {
    const R = this.R;
    const dep = 1.1;
    b.panel(x, y0 + 1.2, out + 0.02, w - 0.8, 2.3, C("#4a3f37")); // the door and window behind
    b.box(x, y0 + 0.07, out + dep / 2, w, 0.14, dep, trim, "b");
    b.box(x, y0 + 0.55, out + dep - 0.05, w, 0.8, 0.1, wall.scale(0.92), "b");
    for (const side of [-1, 1]) b.box(x + (side * w) / 2 - side * 0.05, y0 + 0.55, out + dep / 2, 0.1, 0.8, dep, wall.scale(0.92));
    if (detail) b.box(x, y0 + 1.0, out + dep - 0.05, w, 0.05, 0.06, GRILL, "b");
    if (R() < 0.45) {
      const cl = CLOTHES[Math.floor(R() * CLOTHES.length)];
      b.box(x + (R() - 0.5) * (w - 1), y0 + 0.65, out + dep + 0.02, 0.7 + R() * 0.5, 0.75, 0.02, cl);
    }
    if (R() < 0.3) b.box(x + (R() < 0.5 ? -1 : 1) * (w / 2 - 0.35), y0 + 0.42, out + dep - 0.3, 0.35, 0.5, 0.3, C("#b5651d")); // a potted plant
  }

  /** An upright many-sided prism (water tank) standing on (cx, y, cz). */
  private prism(b: Builder, cx: number, y: number, cz: number, r: number, h: number, col: Color3, sides = 8) {
    const P = (k: number, yy: number) => v3(cx + Math.cos((k / sides) * Math.PI * 2) * r, yy, cz + Math.sin((k / sides) * Math.PI * 2) * r);
    for (let k = 0; k < sides; k++) {
      const a = (k + 0.5) / sides;
      const n = v3(Math.cos(a * Math.PI * 2), 0, Math.sin(a * Math.PI * 2));
      b.quadAuto(P(k, y), P(k + 1, y), P(k + 1, y + h), P(k, y + h), n, col);
      b.quadAuto(v3(cx, y + h, cz), P(k, y + h), P(k + 1, y + h), P(k + 1, y + h), v3(0, 1, 0), col.scale(1.1));
    }
  }

  /** A sagging overhead cable between two points (thin box segments along a catenary). */
  cable(a: Vector3, c: Vector3, sag = 0.6, group = "cables") {
    const b = this.g(group);
    b.m = Matrix.Identity();
    const N = 8;
    let prev = a;
    for (let k = 1; k <= N; k++) {
      const t = k / N;
      const p = Vector3.Lerp(a, c, t);
      p.y -= sag * 4 * t * (1 - t);
      const mid = prev.add(p).scale(0.5);
      const d = p.subtract(prev);
      const len = d.length();
      const yaw = Math.atan2(d.x, d.z);
      const pitch = -Math.asin(d.y / len);
      const tilt = Matrix.RotationX(pitch).multiply(Matrix.RotationY(yaw));
      b.box(mid.x, mid.y, mid.z, 0.03, 0.03, len + 0.02, C("#1c1c1c"), "fb", tilt);
      prev = p;
    }
  }

  /** Build the meshes (one per group, plus the glowing windows). */
  build(cast: (m: Mesh) => void) {
    const mat = new StandardMaterial("facadeMat", this.scene);
    mat.diffuseColor = Color3.White();
    mat.specularColor = new Color3(0.04, 0.04, 0.04);
    if (this.plaster) mat.diffuseTexture = this.plaster;
    for (const [name, b] of this.groups) {
      if (!b.verts) continue;
      const m = b.mesh(`facade_${name}`, this.scene, mat);
      if (name !== "cables") cast(m);
      this.meshes.push(m);
    }
    if (this.lit.verts) {
      const lm = new StandardMaterial("litWindowMat", this.scene);
      lm.diffuseColor = Color3.Black();
      lm.specularColor = Color3.Black();
      lm.emissiveColor = new Color3(1.0, 0.74, 0.42);
      lm.disableLighting = true;
      const m = this.lit.mesh("litWindows", this.scene, lm);
      this.meshes.push(m);
    }
  }
}
