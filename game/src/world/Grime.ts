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
  /** Mown lawn (gardens, verges, the park). */
  readonly lawn: StandardMaterial;
  /** Rough grass with bare earth showing through: the open ground round the town. */
  readonly meadow: StandardMaterial;
  /** Clipped hedge (box-mapped). */
  readonly hedge: StandardMaterial;
  /** The temple courtyard: worn marble slabs, marigold petals, diya-oil and kumkum stains. */
  readonly courtyard: StandardMaterial;
  /** The open ground round the temple compound: uneven sandstone flags, dust and leaves. */
  readonly plaza: StandardMaterial;
  /** Ashlar blocks and weathering, near white: multiplies over a stone colour (see stone()). */
  readonly stoneTex: Texture;
  private stoneMats = new Map<string, StandardMaterial>();
  /** Wood grain, near white along u: multiplies over a wood colour (see wood()). */
  readonly woodTex: Texture;
  private woodMats = new Map<string, StandardMaterial>();
  /** Multiplies over the facades' vertex colours (averages near white). */
  readonly plaster: Texture;

  constructor(
    private scene: Scene,
    private low: boolean,
  ) {
    const S = low ? 128 : 256;
    const k = S / 256; // feature scale

    const asphalt = make(scene, "gr_asphalt", S, (c, R) => {
      // sun-bleached, dusty grey (it read near black in the evening shade)
      c.fillStyle = "#615f62";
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

    // temple courtyard: large cream marble slabs (2 x 2 per tile), faint grey veins, worn joints
    const courtyard = make(scene, "gr_courtyard", S, (c, R) => {
      c.fillStyle = "#8d8273"; // joints
      c.fillRect(0, 0, S, S);
      const t = S / 2;
      for (let y = 0; y < 2; y++)
        for (let x = 0; x < 2; x++) {
          const v = 206 + R() * 22;
          c.fillStyle = `rgb(${v},${v - 7},${v - 20})`;
          c.fillRect(x * t + 1.2, y * t + 1.2, t - 2.4, t - 2.4);
          // veins: a few soft wandering grey lines in each slab
          for (let n = 0; n < 3; n++) {
            c.strokeStyle = `rgba(120,115,110,${0.12 + R() * 0.12})`;
            c.lineWidth = (0.6 + R()) * k;
            c.beginPath();
            let px = x * t + R() * t, py = y * t + R() * t;
            c.moveTo(px, py);
            for (let q = 0; q < 5; q++) {
              px = Math.min(x * t + t - 2, Math.max(x * t + 2, px + (R() - 0.5) * 40 * k));
              py = Math.min(y * t + t - 2, Math.max(y * t + 2, py + (R() - 0.5) * 40 * k));
              c.lineTo(px, py);
            }
            c.stroke();
          }
          // footfall wear: a slightly darker middle
          c.fillStyle = "rgba(120,100,80,0.06)";
          c.fillRect(x * t + t * 0.2, y * t + t * 0.2, t * 0.6, t * 0.6);
        }
      // chipped corners
      for (let i = 0; i < 4; i++) wrap(S, Math.round(R() * 2) * t, Math.round(R() * 2) * t, 8 * k, (x, y) => blob(c, x, y, (2 + R() * 3) * k, "rgba(120,110,95,0.5)", R));
      // diya oil, water from the abhishek, kumkum and haldi specks
      for (let i = 0; i < 5; i++) wrap(S, R() * S, R() * S, 25 * k, (x, y) => blob(c, x, y, (6 + R() * 14) * k, `rgba(120,95,50,${0.1 + R() * 0.12})`, R));
      for (let i = 0; i < 3; i++) wrap(S, R() * S, R() * S, 30 * k, (x, y) => blob(c, x, y, (12 + R() * 18) * k, "rgba(90,90,95,0.08)", R));
      for (let i = 0; i < 20; i++) {
        const red = R() < 0.6;
        c.fillStyle = red ? `rgba(200,30,40,${0.5 + R() * 0.4})` : `rgba(230,180,30,${0.5 + R() * 0.4})`;
        const x = R() * S, y = R() * S;
        c.fillRect(x, y, 1.2 * k + 0.6, 1.2 * k + 0.6);
      }
      // marigold petals, scattered from the garlands
      for (let i = 0; i < 26; i++) {
        const x = R() * S, y = R() * S;
        const col = R() < 0.65 ? `rgba(240,${130 + R() * 40},20,0.9)` : `rgba(250,${200 + R() * 30},40,0.9)`;
        wrap(S, x, y, 6 * k, (px, py) => {
          c.fillStyle = col;
          c.beginPath();
          c.ellipse(px, py, (1.6 + R() * 1.4) * k + 0.5, (1 + R()) * k + 0.4, R() * Math.PI, 0, Math.PI * 2);
          c.fill();
        });
      }
      speckle(c, S, R, 900 * k * k, 150, 235, 0.25);
      // dust drifted into the corners of the joints
      for (let i = 0; i < 8; i++) wrap(S, R() * S, R() * S, 40 * k, (x, y) => blob(c, x, y, (10 + R() * 25) * k, "rgba(160,135,100,0.07)", R));
    });

    // the ground round the compound: irregular sandstone flags with earth in the joints
    const plaza = make(scene, "gr_plaza", S, (c, R) => {
      c.fillStyle = "#8a7656"; // earth between the stones
      c.fillRect(0, 0, S, S);
      const n = 5;
      const cell = S / n;
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          // each flag: a jittered quad inside its cell
          const j = () => (R() - 0.5) * cell * 0.16;
          const x0 = x * cell + 2 + j(), y0 = y * cell + 2 + j();
          const x1 = (x + 1) * cell - 2 + j(), y1 = (y + 1) * cell - 2 + j();
          const v = 175 + R() * 35;
          const col = `rgb(${v + 12},${v - 4},${v - 30})`;
          wrap(S, (x0 + x1) / 2, (y0 + y1) / 2, cell, (cx, cy) => {
            const ox = cx - (x0 + x1) / 2, oy = cy - (y0 + y1) / 2;
            c.fillStyle = col;
            c.beginPath();
            c.moveTo(x0 + ox, y0 + oy + j());
            c.lineTo(x1 + ox + j(), y0 + oy);
            c.lineTo(x1 + ox, y1 + oy + j());
            c.lineTo(x0 + ox + j(), y1 + oy);
            c.closePath();
            c.fill();
          });
          if (R() < 0.25) {
            // a worn or stained flag
            c.fillStyle = `rgba(${R() < 0.5 ? "90,70,50" : "230,215,185"},0.18)`;
            c.fillRect(x0 + 3, y0 + 3, x1 - x0 - 6, y1 - y0 - 6);
          }
        }
      for (let i = 0; i < 8; i++) crack(c, S, R, "rgba(70,55,40,0.55)", 4 + Math.floor(R() * 9), 1);
      speckle(c, S, R, 1600 * k * k, 70, 220, 0.3);
      // dust, dried leaves from the peepal and neem, a few chai stains
      for (let i = 0; i < 16; i++) wrap(S, R() * S, R() * S, 50 * k, (x, y) => blob(c, x, y, (12 + R() * 35) * k, `rgba(${R() < 0.5 ? "150,125,90" : "95,80,60"},0.1)`, R));
      for (let i = 0; i < 22; i++) {
        const x = R() * S, y = R() * S;
        const col = R() < 0.5 ? `rgba(${120 + R() * 40},${90 + R() * 30},40,0.85)` : `rgba(${90 + R() * 30},${100 + R() * 30},40,0.8)`;
        const a = R() * Math.PI, len = (3 + R() * 2.5) * k + 1;
        wrap(S, x, y, 8 * k, (px, py) => {
          c.fillStyle = col;
          c.beginPath();
          c.ellipse(px, py, len, len * 0.45, a, 0, Math.PI * 2);
          c.fill();
        });
      }
      for (let i = 0; i < 3; i++) wrap(S, R() * S, R() * S, 15 * k, (x, y) => blob(c, x, y, (4 + R() * 6) * k, "rgba(110,75,35,0.25)", R));
    });

    // ashlar: courses of sandstone blocks (4 courses per tile), near white so a colour tints it
    this.stoneTex = make(scene, "gr_stone", S, (c, R) => {
      c.fillStyle = "#b9b2a6"; // mortar
      c.fillRect(0, 0, S, S);
      const rows = 4;
      const rh = S / rows;
      for (let r = 0; r < rows; r++) {
        let x = -R() * rh * 1.5;
        while (x < S) {
          const w = rh * (1.4 + R() * 1.4);
          const v = 228 + R() * 27;
          c.fillStyle = `rgb(${v},${v - 4},${v - 10})`;
          wrap(S, x + w / 2, r * rh + rh / 2, w, (cx) => c.fillRect(cx - w / 2 + 1.2, r * rh + 1.2, w - 2.4, rh - 2.4));
          x += w;
        }
      }
      // weathering: darker damp near the foot of each course, soot, flaking
      for (let r = 0; r < rows; r++) {
        const g = c.createLinearGradient(0, r * rh, 0, (r + 1) * rh);
        g.addColorStop(0, "rgba(90,80,65,0)");
        g.addColorStop(1, "rgba(90,80,65,0.08)");
        c.fillStyle = g;
        c.fillRect(0, r * rh, S, rh);
      }
      for (let i = 0; i < 30; i++) wrap(S, R() * S, R() * S, 50 * k, (x, y) => blob(c, x, y, (8 + R() * 30) * k, `rgba(${R() < 0.7 ? "110,100,85" : "255,252,245"},${0.05 + R() * 0.08})`, R));
      for (let i = 0; i < 6; i++) crack(c, S, R, "rgba(80,70,60,0.4)", 3 + Math.floor(R() * 6), 0.8);
      speckle(c, S, R, 2000 * k * k, 120, 255, 0.2);
    });

    // wood: planks' grain running along u (see localBoxUV), knots, a darker worn edge; near white
    // so a colour tints it (teak, sheesham, painted deal)
    this.woodTex = make(scene, "gr_wood", S, (c, R) => {
      c.fillStyle = "#ece6dc";
      c.fillRect(0, 0, S, S);
      // grain: long wavy streaks across the tile, light and dark
      for (let i = 0; i < 70; i++) {
        const y0 = R() * S;
        const amp = (1 + R() * 3) * k;
        const ph = R() * 6.28;
        const dark = R() < 0.65;
        c.strokeStyle = dark ? `rgba(90,70,50,${0.1 + R() * 0.22})` : `rgba(255,250,240,${0.12 + R() * 0.15})`;
        c.lineWidth = (0.6 + R() * 1.8) * k + 0.3;
        for (const dy of [0, -S, S]) {
          c.beginPath();
          for (let x = 0; x <= S; x += 4) {
            const y = y0 + dy + Math.sin((x / S) * Math.PI * 2 * 2 + ph) * amp;
            if (x === 0) c.moveTo(x, y);
            else c.lineTo(x, y);
          }
          c.stroke();
        }
      }
      // plank joints every quarter, a knot or two
      for (let r = 1; r <= 4; r++) {
        c.fillStyle = "rgba(60,45,30,0.35)";
        c.fillRect(0, (r * S) / 4 - 1, S, 1.2);
      }
      for (let i = 0; i < 3; i++) {
        const x = R() * S, y = R() * S, rr = (2 + R() * 3) * k;
        wrap(S, x, y, rr * 3, (px, py) => {
          c.fillStyle = "rgba(80,55,35,0.45)";
          c.beginPath();
          c.ellipse(px, py, rr * 2.2, rr, 0, 0, Math.PI * 2);
          c.fill();
        });
      }
      for (let i = 0; i < 10; i++) wrap(S, R() * S, R() * S, 50 * k, (x, y) => blob(c, x, y, (10 + R() * 30) * k, `rgba(${R() < 0.6 ? "100,85,65" : "255,250,240"},${0.05 + R() * 0.07})`, R));
      speckle(c, S, R, 900 * k * k, 90, 230, 0.15);
    });

    // grass: many short blades over a mottled green, a few clover patches and worn spots
    const grass = (base: string, bare: number) => (c: Ctx, R: () => number) => {
      c.fillStyle = base;
      c.fillRect(0, 0, S, S);
      for (let i = 0; i < 26; i++) wrap(S, R() * S, R() * S, 60 * k, (x, y) => blob(c, x, y, (14 + R() * 40) * k, `rgba(${R() < 0.5 ? "40,70,20" : "150,175,80"},${0.1 + R() * 0.12})`, R));
      for (let i = 0; i < bare; i++) wrap(S, R() * S, R() * S, 40 * k, (x, y) => blob(c, x, y, (8 + R() * 22) * k, `rgba(150,125,90,${0.25 + R() * 0.3})`, R));
      for (let i = 0; i < 2600 * k * k; i++) {
        const x = R() * S;
        const y = R() * S;
        const g = 90 + R() * 90;
        c.strokeStyle = `rgba(${Math.round(g * 0.62)},${Math.round(g)},${Math.round(g * 0.36)},${0.35 + R() * 0.4})`;
        c.lineWidth = 1;
        c.beginPath();
        c.moveTo(x, y);
        c.lineTo(x + (R() - 0.5) * 3 * k, y - (2 + R() * 4) * k);
        c.stroke();
      }
      for (let i = 0; i < 10; i++) wrap(S, R() * S, R() * S, 16 * k, (x, y) => blob(c, x, y, (4 + R() * 7) * k, "rgba(70,120,40,0.35)", R));
    };
    // (dusty, olive greens: a town lawn in Gujarat, not a golf course)
    const lawn = make(scene, "gr_lawn", S, grass("#5e8239", 3));
    const meadow = make(scene, "gr_meadow", S, grass("#6b8240", 16));
    const hedge = make(scene, "gr_hedge", S, (c, R) => {
      c.fillStyle = "#3d6e23";
      c.fillRect(0, 0, S, S);
      // small leaves, light on top of dark, with a few dark holes into the bush
      for (let i = 0; i < 18; i++) wrap(S, R() * S, R() * S, 24 * k, (x, y) => blob(c, x, y, (5 + R() * 12) * k, "rgba(15,35,10,0.45)", R));
      for (let i = 0; i < 1500 * k * k; i++) {
        const g = 70 + R() * 110;
        c.fillStyle = `rgba(${Math.round(g * 0.5)},${Math.round(g)},${Math.round(g * 0.32)},0.85)`;
        c.beginPath();
        c.ellipse(R() * S, R() * S, (1.6 + R() * 1.6) * k, (0.9 + R()) * k, R() * Math.PI, 0, Math.PI * 2);
        c.fill();
      }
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
    this.lawn = m("grLawn", lawn);
    this.meadow = m("grMeadow", meadow);
    // a touch darker and drier than the texture: lawns glowed lime in the noon sun
    this.lawn.diffuseColor = new Color3(0.9, 0.88, 0.8);
    this.meadow.diffuseColor = new Color3(0.9, 0.88, 0.8);
    this.hedge = m("grHedge", hedge);
    // light through the leaves, as on the trees: a hedge in shade is dark green, not black
    this.hedge.emissiveColor = new Color3(0.1, 0.13, 0.07);
    this.courtyard = m("grCourtyard", courtyard);
    this.plaza = m("grPlaza", plaza);
  }

  getScene() {
    return this.scene;
  }

  /** A stone material: the ashlar texture tinted by `hex` (one per colour, shared). */
  stone(hex: string) {
    let mt = this.stoneMats.get(hex);
    if (!mt) {
      mt = new StandardMaterial(`grStone${hex}`, this.scene);
      mt.diffuseTexture = this.stoneTex;
      mt.diffuseColor = Color3.FromHexString(hex);
      mt.specularColor = new Color3(0.04, 0.04, 0.04);
      this.stoneMats.set(hex, mt);
    }
    return mt;
  }

  /** A wood material: the grain texture tinted by `hex` (one per colour, shared). Map with localBoxUV. */
  wood(hex: string) {
    let mt = this.woodMats.get(hex);
    if (!mt) {
      mt = new StandardMaterial(`grWood${hex}`, this.scene);
      mt.diffuseTexture = this.woodTex;
      mt.diffuseColor = Color3.FromHexString(hex);
      mt.specularColor = new Color3(0.06, 0.06, 0.06);
      mt.specularPower = 24;
      this.woodMats.set(hex, mt);
    }
    return mt;
  }

  /**
   * Box-projected UVs in the mesh's own space, `tile` metres per repeat, with u along the longer
   * side of each face: grain runs down a plank or a counter whichever way it is turned (world-space
   * boxUV would turn the grain with the bench).
   */
  static localBoxUV(mesh: Mesh, tile: number) {
    const pos = mesh.getVerticesData(VertexBuffer.PositionKind);
    const nrm = mesh.getVerticesData(VertexBuffer.NormalKind);
    if (!pos || !nrm) return;
    const bb = mesh.getBoundingInfo().boundingBox;
    const ex = bb.maximum.x - bb.minimum.x, ey = bb.maximum.y - bb.minimum.y, ez = bb.maximum.z - bb.minimum.z;
    const s = mesh.scaling;
    const uv: number[] = [];
    for (let i = 0; i < pos.length; i += 3) {
      const x = (pos[i] * s.x) / tile, y = (pos[i + 1] * s.y) / tile, z = (pos[i + 2] * s.z) / tile;
      const nx = Math.abs(nrm[i]), ny = Math.abs(nrm[i + 1]), nz = Math.abs(nrm[i + 2]);
      if (ny >= nx && ny >= nz) uv.push(...(ex * s.x >= ez * s.z ? [x, z] : [z, x]));
      else if (nx >= nz) uv.push(...(ez * s.z >= ey * s.y ? [z, y] : [y, z]));
      else uv.push(...(ex * s.x >= ey * s.y ? [x, y] : [y, x]));
    }
    mesh.setVerticesData(VertexBuffer.UVKind, uv);
  }

  /** World-space box-projected UVs (each face from the two axes it spans): `tile` metres per repeat,
   *  for walls and plinths of any size (a box's own UVs stretch one texture over each face). */
  static boxUV(mesh: Mesh, tile: number) {
    const pos = mesh.getVerticesData(VertexBuffer.PositionKind);
    const nrm = mesh.getVerticesData(VertexBuffer.NormalKind);
    if (!pos || !nrm) return;
    const m = mesh.computeWorldMatrix(true).m;
    const uv: number[] = [];
    for (let i = 0; i < pos.length; i += 3) {
      const x = pos[i] * m[0] + pos[i + 1] * m[4] + pos[i + 2] * m[8] + m[12];
      const y = pos[i] * m[1] + pos[i + 1] * m[5] + pos[i + 2] * m[9] + m[13];
      const z = pos[i] * m[2] + pos[i + 1] * m[6] + pos[i + 2] * m[10] + m[14];
      const nx = Math.abs(nrm[i] * m[0] + nrm[i + 1] * m[4] + nrm[i + 2] * m[8]);
      const ny = Math.abs(nrm[i] * m[1] + nrm[i + 1] * m[5] + nrm[i + 2] * m[9]);
      const nz = Math.abs(nrm[i] * m[2] + nrm[i + 1] * m[6] + nrm[i + 2] * m[10]);
      if (ny >= nx && ny >= nz) uv.push(x / tile, z / tile);
      else if (nx >= nz) uv.push(z / tile, y / tile);
      else uv.push(x / tile, y / tile);
    }
    mesh.setVerticesData(VertexBuffer.UVKind, uv);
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
