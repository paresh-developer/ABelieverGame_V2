import { Color3, DynamicTexture, Mesh, Scene, StandardMaterial, Texture, VertexBuffer, VertexData } from "@babylonjs/core";
import { rng } from "../core/helpers";

/**
 * Wear and dirt for the town, all drawn locally on canvases (nothing is loaded): cracked and
 * patched asphalt with oil stains, uneven paving with paan and chai stains, dusty earth, and a
 * mottled, cracked plaster that multiplies over the facades' painted colours. Textures are
 * tileable and mapped in world space, so one small texture serves every surface of its kind.
 */

type Ctx = CanvasRenderingContext2D;

/** Draw something that wraps around the tile's edges (so the texture tiles seamlessly). */
function wrap(S: number, x: number, y: number, r: number, draw: (x: number, y: number) => void) {
  for (const dx of [0, -S, S]) for (const dy of [0, -S, S]) if (x + dx > -r && x + dx < S + r && y + dy > -r && y + dy < S + r) draw(x + dx, y + dy);
}

function blob(c: Ctx, x: number, y: number, r: number, col: string, R: () => number) {
  c.fillStyle = col;
  c.beginPath();
  const n = 9;
  for (let k = 0; k <= n; k++) {
    const a = (k / n) * Math.PI * 2;
    const rr = r * (0.6 + R() * 0.55);
    if (k === 0) c.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    else c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  c.fill();
}

function crack(c: Ctx, S: number, R: () => number, col: string, len: number, width: number) {
  let x = R() * S;
  let y = R() * S;
  let a = R() * Math.PI * 2;
  c.strokeStyle = col;
  c.lineWidth = width;
  for (let k = 0; k < len; k++) {
    const nx = x + Math.cos(a) * 4;
    const ny = y + Math.sin(a) * 4;
    wrap(S, x, y, 8, (px, py) => {
      c.beginPath();
      c.moveTo(px, py);
      c.lineTo(px + nx - x, py + ny - y);
      c.stroke();
    });
    x = (nx + S) % S;
    y = (ny + S) % S;
    a += (R() - 0.5) * 1.1;
    if (R() < 0.08) a += (R() < 0.5 ? -1 : 1) * 1.2; // branch-like kink
  }
}

function speckle(c: Ctx, S: number, R: () => number, n: number, lo: number, hi: number, alpha: number, size = 1.6) {
  for (let k = 0; k < n; k++) {
    const v = lo + R() * (hi - lo);
    c.fillStyle = `rgba(${v},${v},${v},${alpha * (0.4 + R() * 0.6)})`;
    c.fillRect(R() * S, R() * S, 0.6 + R() * size, 0.6 + R() * size);
  }
}

function make(scene: Scene, name: string, S: number, paint: (c: Ctx, R: () => number) => void) {
  const tx = new DynamicTexture(name, { width: S, height: S }, scene, true);
  const c = tx.getContext() as unknown as Ctx;
  paint(c, rng(name.length * 131 + S));
  tx.update();
  tx.wrapU = tx.wrapV = Texture.WRAP_ADDRESSMODE;
  tx.anisotropicFilteringLevel = 4;
  return tx;
}

export class Grime {
  readonly asphalt: StandardMaterial;
  readonly paving: StandardMaterial;
  readonly earth: StandardMaterial;
  /** Multiplies over the facades' vertex colours (averages near white). */
  readonly plaster: Texture;

  constructor(
    private scene: Scene,
    private low: boolean,
  ) {
    const S = low ? 128 : 256;
    const k = S / 256; // feature scale

    const asphalt = make(scene, "gr_asphalt", S, (c, R) => {
      c.fillStyle = "#57555a";
      c.fillRect(0, 0, S, S);
      // tone variation, worn lighter where wheels run
      for (let i = 0; i < 22; i++) wrap(S, R() * S, R() * S, 60 * k, (x, y) => blob(c, x, y, (18 + R() * 40) * k, `rgba(${R() < 0.5 ? "30,30,34" : "120,116,110"},${0.08 + R() * 0.1})`, R));
      speckle(c, S, R, 2600 * k * k, 20, 190, 0.5);
      // repair patches: rectangles of newer, darker tar
      for (let i = 0; i < 2; i++) {
        const w = (25 + R() * 45) * k;
        const h = (18 + R() * 30) * k;
        const x = R() * S;
        const y = R() * S;
        wrap(S, x, y, w + h, (px, py) => {
          c.fillStyle = "rgba(28,28,32,0.22)";
          c.fillRect(px, py, w, h);
          c.strokeStyle = "rgba(15,15,18,0.3)";
          c.lineWidth = 1.2;
          c.strokeRect(px, py, w, h);
        });
      }
      // oil and diesel drips, a pothole or two filled with dust
      for (let i = 0; i < 7; i++) wrap(S, R() * S, R() * S, 20 * k, (x, y) => blob(c, x, y, (4 + R() * 10) * k, `rgba(12,12,14,${0.25 + R() * 0.3})`, R));
      for (let i = 0; i < 2; i++) {
        const x = R() * S;
        const y = R() * S;
        const r = (6 + R() * 7) * k;
        wrap(S, x, y, r * 2, (px, py) => {
          blob(c, px, py, r * 1.3, "rgba(150,130,100,0.35)", R);
          blob(c, px, py, r, "rgba(25,22,20,0.8)", R);
        });
      }
      for (let i = 0; i < 9; i++) crack(c, S, R, "rgba(18,18,20,0.7)", 8 + Math.floor(R() * 22), 1);
      // dust blown on from the verges
      for (let i = 0; i < 10; i++) wrap(S, R() * S, R() * S, 40 * k, (x, y) => blob(c, x, y, (10 + R() * 30) * k, "rgba(170,145,105,0.08)", R));
    });

    const paving = make(scene, "gr_paving", S, (c, R) => {
      c.fillStyle = "#6f675c"; // mortar
      c.fillRect(0, 0, S, S);
      const n = 4;
      const t = S / n;
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const v = 150 + R() * 35;
          c.fillStyle = `rgb(${v + 8},${v},${v - 14})`;
          c.fillRect(x * t + 1.5, y * t + 1.5, t - 3, t - 3);
          if (R() < 0.18) {
            // a cracked or sunken slab
            c.fillStyle = "rgba(60,50,40,0.25)";
            c.fillRect(x * t + 1.5, y * t + 1.5, t - 3, t - 3);
          }
        }
      speckle(c, S, R, 1800 * k * k, 60, 230, 0.35);
      for (let i = 0; i < 6; i++) crack(c, S, R, "rgba(50,42,34,0.6)", 4 + Math.floor(R() * 8), 1);
      // paan spit, spilt chai, chewing gum, footfall grime
      for (let i = 0; i < 5; i++) wrap(S, R() * S, R() * S, 15 * k, (x, y) => blob(c, x, y, (3 + R() * 6) * k, `rgba(130,25,20,${0.35 + R() * 0.3})`, R));
      for (let i = 0; i < 4; i++) wrap(S, R() * S, R() * S, 20 * k, (x, y) => blob(c, x, y, (5 + R() * 10) * k, "rgba(110,75,35,0.25)", R));
      speckle(c, S, R, 40, 20, 40, 0.8, 2.5);
      for (let i = 0; i < 14; i++) wrap(S, R() * S, R() * S, 50 * k, (x, y) => blob(c, x, y, (12 + R() * 35) * k, "rgba(55,45,35,0.09)", R));
    });

    const earth = make(scene, "gr_earth", S, (c, R) => {
      c.fillStyle = "#b39a76";
      c.fillRect(0, 0, S, S);
      for (let i = 0; i < 30; i++) wrap(S, R() * S, R() * S, 60 * k, (x, y) => blob(c, x, y, (15 + R() * 45) * k, `rgba(${R() < 0.5 ? "120,95,65" : "205,185,150"},${0.12 + R() * 0.12})`, R));
      // pebbles with a little shadow, dry grass tufts, scraps
      for (let i = 0; i < 160 * k * k; i++) {
        const x = R() * S;
        const y = R() * S;
        const r = (0.8 + R() * 2.2) * k + 0.4;
        c.fillStyle = "rgba(60,45,30,0.4)";
        c.beginPath();
        c.arc(x + 0.8, y + 0.8, r, 0, Math.PI * 2);
        c.fill();
        const v = 130 + R() * 80;
        c.fillStyle = `rgb(${v},${v - 10},${v - 25})`;
        c.beginPath();
        c.arc(x, y, r, 0, Math.PI * 2);
        c.fill();
      }
      for (let i = 0; i < 40 * k; i++) {
        const x = R() * S;
        const y = R() * S;
        c.strokeStyle = `rgba(${110 + R() * 40},${110 + R() * 30},50,0.55)`;
        c.lineWidth = 1;
        for (let b = 0; b < 5; b++) {
          c.beginPath();
          c.moveTo(x, y);
          c.lineTo(x + (R() - 0.5) * 8 * k, y - (2 + R() * 6) * k);
          c.stroke();
        }
      }
      speckle(c, S, R, 2200 * k * k, 70, 220, 0.3);
    });

    this.plaster = make(scene, "gr_plaster", S, (c, R) => {
      c.fillStyle = "#ededed";
      c.fillRect(0, 0, S, S);
      // mottling: old repainting, damp patches, soot
      for (let i = 0; i < 40; i++) wrap(S, R() * S, R() * S, 60 * k, (x, y) => blob(c, x, y, (10 + R() * 45) * k, `rgba(${R() < 0.7 ? "120,110,95" : "255,255,250"},${0.05 + R() * 0.09})`, R));
      // vertical rain streaks
      for (let i = 0; i < 30; i++) {
        const x = R() * S;
        const y = R() * S;
        const h = (20 + R() * 90) * k;
        const g = c.createLinearGradient(0, y, 0, y + h);
        g.addColorStop(0, "rgba(70,62,52,0.22)");
        g.addColorStop(1, "rgba(70,62,52,0)");
        c.fillStyle = g;
        wrap(S, x, y, h, (px, py) => c.fillRect(px, py, 1 + R() * 3 * k, h + (py - y)));
      }
      // flaked-off paint showing the grey cement under it
      for (let i = 0; i < 6; i++) wrap(S, R() * S, R() * S, 20 * k, (x, y) => blob(c, x, y, (3 + R() * 8) * k, "rgba(150,148,140,0.55)", R));
      for (let i = 0; i < 7; i++) crack(c, S, R, "rgba(70,62,55,0.45)", 4 + Math.floor(R() * 10), 0.8);
      speckle(c, S, R, 2500 * k * k, 120, 255, 0.18);
    });

    const m = (name: string, tex: Texture) => {
      const mt = new StandardMaterial(name, scene);
      mt.diffuseTexture = tex;
      mt.specularColor = new Color3(0.04, 0.04, 0.04);
      return mt;
    };
    this.asphalt = m("grAsphalt", asphalt);
    this.paving = m("grPaving", paving);
    this.earth = m("grEarth", earth);
  }

  /** World-space planar UVs (from x, z) for a flat strip or slab: `tile` metres per repeat. */
  static planarUV(mesh: Mesh, tile: number) {
    const pos = mesh.getVerticesData(VertexBuffer.PositionKind);
    if (!pos) return;
    const wm = mesh.computeWorldMatrix(true);
    const uv: number[] = [];
    const m = wm.m;
    for (let i = 0; i < pos.length; i += 3) {
      const x = pos[i] * m[0] + pos[i + 1] * m[4] + pos[i + 2] * m[8] + m[12];
      const y = pos[i] * m[1] + pos[i + 1] * m[5] + pos[i + 2] * m[9] + m[13];
      const z = pos[i] * m[2] + pos[i + 1] * m[6] + pos[i + 2] * m[10] + m[14];
      // side faces of the slab take x or z with height so kerbs are textured too
      uv.push((x + z * 0.0001) / tile, (z + y) / tile);
    }
    mesh.setVerticesData(VertexBuffer.UVKind, uv);
  }

  /** Litter in the gutters: wrappers, plastic bags, paper, tea cups, leaves. One merged mesh. */
  litter(spots: { x: number; z: number; along: "x" | "z"; len: number; y: number }[]) {
    const R = rng(777);
    const p: number[] = [];
    const n: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];
    const COLS = ["#f2f2ee", "#e8e4d8", "#2e6fb8", "#d84a8c", "#f1c40f", "#c0392b", "#7a5a3a", "#9a7b4f", "#5d7a2a", "#e67e22", "#1f1f1f"].map((h) => Color3.FromHexString(h));
    const per = this.low ? 0.45 : 1;
    for (const s of spots) {
      const count = Math.floor(s.len * 0.9 * per);
      for (let i = 0; i < count; i++) {
        const t = (R() - 0.5) * s.len;
        const off = (R() - 0.5) * 0.9 * (R() < 0.8 ? 1 : 3); // mostly bunched at the kerb
        const cx = s.along === "x" ? s.x + t : s.x + off;
        const cz = s.along === "x" ? s.z + off : s.z + t;
        const w = 0.06 + R() * 0.16;
        const d = 0.04 + R() * 0.12;
        const a = R() * Math.PI;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const c = COLS[Math.floor(R() * COLS.length)].scale(0.75 + R() * 0.3);
        const y = s.y + 0.004 + R() * 0.004;
        const base = p.length / 3;
        for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          const lx = u * w * 0.5;
          const lz = v * d * 0.5;
          // crumpled: a corner lifts a little
          p.push(cx + lx * ca - lz * sa, y + (u > 0 && v > 0 ? R() * 0.025 : 0), cz + lx * sa + lz * ca);
          n.push(0, 1, 0);
          col.push(c.r, c.g, c.b, 1);
        }
        idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
      }
    }
    const vd = new VertexData();
    vd.positions = p;
    vd.normals = n;
    vd.colors = col;
    vd.indices = idx;
    const mesh = new Mesh("litter", this.scene);
    vd.applyToMesh(mesh);
    const mt = new StandardMaterial("litterMat", this.scene);
    mt.specularColor = new Color3(0.1, 0.1, 0.1);
    mt.backFaceCulling = false;
    mesh.material = mt;
    mesh.isPickable = false;
    mesh.receiveShadows = true;
    mesh.freezeWorldMatrix();
    return mesh;
  }
}
