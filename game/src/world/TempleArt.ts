import { DynamicTexture, Scene, Texture } from "@babylonjs/core";
import { rng } from "../core/helpers";

/**
 * Hand-painted (canvas) textures for the Ratneshwar Mahadev mandir: nothing is loaded, everything
 * is drawn here once, small, and shared. They are painted in pale greys and creams so the
 * materials can tint them (sandstone, marble), with the relief "baked in" as light upper edges and
 * dark undercuts, the way carved stone reads in sunlight.
 *
 * - carve: a 4-row atlas of frieze bands (gajathara elephants, padma lotus petals, ratna diamond
 *   chain, ghanta-mala bells and chains) for the jagati mouldings, pillar bands and door jambs.
 * - jala: the shikhara's skin, the honeycomb of gavaksha (horseshoe arch) motifs in courses,
 *   weathered with rain streaks and lichen.
 * - sanctumWall: oil-soot darkened stone blocks for the garbhagriha.
 * - sanctumFloor: worn white and black marble squares.
 * - marks: what devotees and priests leave on the walls (tripundra of bhasma with a kumkum bindu,
 *   Om, the Gujarati sathiya, lamp soot) and a painted "ॐ नमः शिवाय" band.
 * - puff / halo: soft round sprites for incense smoke and the glow round a lamp flame.
 */

type Ctx = CanvasRenderingContext2D;

function tex(scene: Scene, name: string, w: number, h: number, alpha: boolean, paint: (c: Ctx, R: () => number) => void, wrap = true) {
  const t = new DynamicTexture(name, { width: w, height: h }, scene, true);
  t.hasAlpha = alpha;
  const c = t.getContext() as unknown as Ctx;
  if (alpha) c.clearRect(0, 0, w, h);
  paint(c, rng(name.length * 977 + w));
  t.update();
  t.wrapU = wrap ? Texture.WRAP_ADDRESSMODE : Texture.CLAMP_ADDRESSMODE;
  t.wrapV = wrap ? Texture.WRAP_ADDRESSMODE : Texture.CLAMP_ADDRESSMODE;
  t.anisotropicFilteringLevel = 4;
  return t;
}

/** Grain and pitting all over a stone surface. */
function grain(c: Ctx, w: number, h: number, R: () => number, n: number, a: number) {
  for (let k = 0; k < n; k++) {
    const v = R() < 0.5 ? 0 : 255;
    c.fillStyle = `rgba(${v},${v},${v},${a * (0.3 + R() * 0.7)})`;
    c.fillRect(R() * w, R() * h, 0.7 + R() * 1.8, 0.7 + R() * 1.8);
  }
}

/** Draw a shape three times: its shadow (down-right), a highlight (up-left), then itself: relief. */
function relief(c: Ctx, shape: () => void, fill: string, depth = 2.2) {
  c.save();
  c.translate(depth * 0.6, depth);
  c.fillStyle = "rgba(40,28,18,0.55)";
  shape();
  c.fill();
  c.restore();
  c.save();
  c.translate(-depth * 0.4, -depth * 0.6);
  c.fillStyle = "rgba(255,250,240,0.55)";
  shape();
  c.fill();
  c.restore();
  c.fillStyle = fill;
  shape();
  c.fill();
}

const ROW = 128;
const BASE = "#d8d0c3";
const RECESS = "#9c9284";
const FACE = "#e4dccf";

/** A band's frame: a dark recess behind, raised fillets top and bottom. */
function bandFrame(c: Ctx, y0: number) {
  c.fillStyle = RECESS;
  c.fillRect(0, y0, 512, ROW);
  for (const [y, h] of [
    [y0, 14],
    [y0 + ROW - 14, 14],
  ]) {
    c.fillStyle = FACE;
    c.fillRect(0, y, 512, h);
    c.fillStyle = "rgba(255,250,240,0.6)";
    c.fillRect(0, y, 512, 2);
    c.fillStyle = "rgba(40,28,18,0.5)";
    c.fillRect(0, y + h - 2, 512, 2);
  }
}

/** The carved frieze atlas (512 x 512, four 128-px rows; see the rows' list above). */
export function carveAtlas(scene: Scene) {
  return tex(scene, "templeCarve", 512, 512, false, (c, R) => {
    c.fillStyle = BASE;
    c.fillRect(0, 0, 512, 512);

    // ---- row 0: gajathara, a procession of elephants (one every 128 px)
    bandFrame(c, 0);
    for (let k = 0; k < 4; k++) {
      const x = k * 128 + 64;
      const y = 72;
      relief(
        c,
        () => {
          c.beginPath();
          c.ellipse(x, y, 34, 22, 0, 0, Math.PI * 2); // body
          c.moveTo(x + 44, y - 8);
          c.ellipse(x + 34, y - 10, 15, 15, 0, 0, Math.PI * 2); // head
          c.rect(x - 28, y + 8, 11, 30); // legs
          c.rect(x - 10, y + 10, 10, 28);
          c.rect(x + 8, y + 10, 10, 28);
          c.rect(x + 24, y + 6, 10, 30);
          // trunk curling down
          c.moveTo(x + 46, y - 6);
          c.quadraticCurveTo(x + 58, y + 14, x + 50, y + 34);
          c.lineTo(x + 43, y + 32);
          c.quadraticCurveTo(x + 48, y + 14, x + 38, y);
        },
        FACE,
      );
      // ear, eye, tusk and the saddle cloth
      c.fillStyle = "rgba(60,44,30,0.35)";
      c.beginPath();
      c.ellipse(x + 26, y - 6, 8, 12, 0.2, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = "#f6f0e4";
      c.fillRect(x + 40, y + 2, 10, 3);
      c.fillStyle = "rgba(60,44,30,0.5)";
      c.fillRect(x + 37, y - 14, 3, 3);
      c.fillStyle = "rgba(255,250,240,0.35)";
      c.fillRect(x - 18, y - 21, 30, 16);
      c.fillStyle = "rgba(60,44,30,0.25)";
      for (let i = 0; i < 5; i++) c.fillRect(x - 18 + i * 6, y - 6, 3, 5);
    }

    // ---- row 1: padma, upturned lotus petals
    bandFrame(c, ROW);
    for (let k = 0; k < 16; k++) {
      const x = k * 32 + 16;
      relief(
        c,
        () => {
          c.beginPath();
          c.moveTo(x - 14, ROW + 112);
          c.quadraticCurveTo(x - 15, ROW + 40, x, ROW + 20);
          c.quadraticCurveTo(x + 15, ROW + 40, x + 14, ROW + 112);
          c.closePath();
        },
        FACE,
      );
      c.strokeStyle = "rgba(60,44,30,0.35)";
      c.lineWidth = 1.5;
      c.beginPath();
      c.moveTo(x, ROW + 30);
      c.lineTo(x, ROW + 108);
      c.stroke();
    }

    // ---- row 2: ratna, a chain of diamonds and beads
    bandFrame(c, ROW * 2);
    const cy = ROW * 2 + 64;
    for (let k = 0; k < 8; k++) {
      const x = k * 64 + 32;
      relief(
        c,
        () => {
          c.beginPath();
          c.moveTo(x, cy - 34);
          c.lineTo(x + 24, cy);
          c.lineTo(x, cy + 34);
          c.lineTo(x - 24, cy);
          c.closePath();
        },
        FACE,
      );
      c.fillStyle = "rgba(60,44,30,0.35)";
      c.beginPath();
      c.moveTo(x, cy - 16);
      c.lineTo(x + 11, cy);
      c.lineTo(x, cy + 16);
      c.lineTo(x - 11, cy);
      c.fill();
      relief(
        c,
        () => {
          c.beginPath();
          c.arc(x + 32, cy, 7, 0, Math.PI * 2);
        },
        FACE,
        1.5,
      );
    }

    // ---- row 3: ghanta-mala, garlands of chain with bells, a rosette at each swag's top
    bandFrame(c, ROW * 3);
    for (let k = 0; k < 4; k++) {
      const x = k * 128;
      c.strokeStyle = "rgba(40,28,18,0.55)";
      c.lineWidth = 7;
      c.beginPath();
      c.moveTo(x + 2, ROW * 3 + 30);
      c.quadraticCurveTo(x + 64, ROW * 3 + 92, x + 126, ROW * 3 + 30);
      c.stroke();
      c.strokeStyle = FACE;
      c.lineWidth = 5;
      c.beginPath();
      c.moveTo(x, ROW * 3 + 28);
      c.quadraticCurveTo(x + 64, ROW * 3 + 90, x + 128, ROW * 3 + 28);
      c.stroke();
      relief(
        c,
        () => {
          c.beginPath();
          c.moveTo(x + 56, ROW * 3 + 62);
          c.quadraticCurveTo(x + 64, ROW * 3 + 50, x + 72, ROW * 3 + 62);
          c.lineTo(x + 76, ROW * 3 + 100);
          c.lineTo(x + 52, ROW * 3 + 100);
          c.closePath();
        },
        FACE,
      );
      relief(
        c,
        () => {
          c.beginPath();
          for (let p = 0; p < 8; p++) {
            const a = (p / 8) * Math.PI * 2;
            c.moveTo(x, ROW * 3 + 30);
            c.arc(x + Math.cos(a) * 9, ROW * 3 + 30 + Math.sin(a) * 9, 7, 0, Math.PI * 2);
          }
        },
        FACE,
        1.6,
      );
    }
    grain(c, 512, 512, R, 9000, 0.12);
  });
}

/** The shikhara's carved skin: courses of interlocking gavaksha arches, weathered (256 px tile). */
export function jala(scene: Scene) {
  return tex(scene, "templeJala", 256, 256, false, (c, R) => {
    c.fillStyle = "#e4cdaa";
    c.fillRect(0, 0, 256, 256);
    // four courses per tile, each with a row of arches; alternate courses offset half an arch
    for (let row = 0; row < 4; row++) {
      const y0 = row * 64;
      c.fillStyle = "#c09a72";
      c.fillRect(0, y0, 256, 64);
      // projecting course band (bhumi line) at the top of each course
      c.fillStyle = "#ecd8b8";
      c.fillRect(0, y0, 256, 10);
      c.fillStyle = "rgba(255,250,240,0.7)";
      c.fillRect(0, y0, 256, 2);
      c.fillStyle = "rgba(40,28,18,0.55)";
      c.fillRect(0, y0 + 10, 256, 3);
      const off = row % 2 ? 16 : 0;
      for (let k = -1; k < 9; k++) {
        const x = k * 32 + off + 16;
        // the horseshoe arch: a raised frame with a dark recess, a smaller one inside
        relief(
          c,
          () => {
            c.beginPath();
            c.moveTo(x - 14, y0 + 62);
            c.lineTo(x - 14, y0 + 34);
            c.arc(x, y0 + 32, 14, Math.PI, 0);
            c.lineTo(x + 14, y0 + 62);
            c.closePath();
          },
          "#ecd8b8",
          2,
        );
        c.fillStyle = "#86603e";
        c.beginPath();
        c.moveTo(x - 8, y0 + 60);
        c.lineTo(x - 8, y0 + 36);
        c.arc(x, y0 + 35, 8, Math.PI, 0);
        c.lineTo(x + 8, y0 + 60);
        c.closePath();
        c.fill();
        c.fillStyle = "#e4cdaa";
        c.beginPath();
        c.arc(x, y0 + 44, 4, 0, Math.PI * 2);
        c.fill();
      }
    }
    // weathering: rain streaks down the tower, lichen, chipped grain
    for (let k = 0; k < 26; k++) {
      const x = R() * 256;
      const g = c.createLinearGradient(0, 0, 0, 256);
      const a = 0.05 + R() * 0.09;
      g.addColorStop(0, `rgba(50,40,30,${a})`);
      g.addColorStop(1, "rgba(50,40,30,0)");
      c.fillStyle = g;
      c.fillRect(x, R() * 128, 2 + R() * 7, 256);
    }
    for (let k = 0; k < 14; k++) {
      c.fillStyle = `rgba(${80 + R() * 30},${70 + R() * 25},${60},${0.06 + R() * 0.08})`;
      c.beginPath();
      c.arc(R() * 256, R() * 256, 6 + R() * 18, 0, Math.PI * 2);
      c.fill();
    }
    grain(c, 256, 256, R, 5000, 0.14);
  });
}

/** Garbhagriha walls: big dressed blocks gone dark with centuries of ghee-lamp soot (256 px, ~2 m). */
export function sanctumWall(scene: Scene) {
  return tex(scene, "templeSanctumWall", 256, 256, false, (c, R) => {
    c.fillStyle = "#6a5644";
    c.fillRect(0, 0, 256, 256);
    const rows = 3;
    const h = 256 / rows;
    for (let r = 0; r < rows; r++) {
      const off = r % 2 ? 85 : 0;
      for (let k = -1; k < 3; k++) {
        const x = k * 170 + off;
        const v = 118 + R() * 26;
        c.fillStyle = `rgb(${v + 16},${v},${v - 20})`;
        c.fillRect(x + 1.5, r * h + 1.5, 167, h - 3);
        // each block's face: dressed flat, darker at its edges, a few chisel marks
        const g = c.createLinearGradient(0, r * h, 0, r * h + h);
        g.addColorStop(0, "rgba(255,240,220,0.10)");
        g.addColorStop(0.5, "rgba(0,0,0,0)");
        g.addColorStop(1, "rgba(0,0,0,0.18)");
        c.fillStyle = g;
        c.fillRect(x + 3, r * h + 3, 164, h - 6);
        c.strokeStyle = "rgba(40,28,18,0.1)";
        c.lineWidth = 1;
        for (let q = 0; q < 10; q++) {
          const px = x + 10 + R() * 150;
          const py = r * h + 8 + R() * (h - 16);
          c.beginPath();
          c.moveTo(px, py);
          c.lineTo(px + 3 + R() * 4, py + 5 + R() * 4);
          c.stroke();
        }
      }
    }
    // soot runs and smudges
    for (let k = 0; k < 18; k++) {
      const x = R() * 256;
      const g = c.createLinearGradient(0, 0, 0, 256);
      g.addColorStop(0, `rgba(15,10,6,${0.08 + R() * 0.12})`);
      g.addColorStop(1, "rgba(15,10,6,0)");
      c.fillStyle = g;
      c.fillRect(x, 0, 4 + R() * 14, 120 + R() * 136);
    }
    grain(c, 256, 256, R, 5000, 0.14);
  });
}

/** Garbhagriha floor: white marble slabs (four by four per tile), a grey one here and there, worn and oiled. */
export function sanctumFloor(scene: Scene) {
  return tex(scene, "templeSanctumFloor", 512, 512, false, (c, R) => {
    const n = 4;
    const s = 512 / n;
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const grey = (i * 7 + j * 3) % 5 === 0;
        const v = grey ? 150 + R() * 14 : 222 + R() * 14;
        c.fillStyle = `rgb(${v},${v - 5},${v - 14})`;
        c.fillRect(i * s, j * s, s, s);
        // veins
        c.strokeStyle = grey ? "rgba(60,56,50,0.3)" : "rgba(110,100,90,0.22)";
        c.lineWidth = 1.2;
        for (let k = 0; k < 3; k++) {
          c.beginPath();
          let x = i * s + R() * s;
          let y = j * s;
          c.moveTo(x, y);
          for (let q = 0; q < 8; q++) {
            x += (R() - 0.5) * 34;
            y += s / 8;
            c.lineTo(x, y);
          }
          c.stroke();
        }
        // polish worn dull in patches
        const g = c.createRadialGradient(i * s + s / 2, j * s + s / 2, 4, i * s + s / 2, j * s + s / 2, s * 0.7);
        g.addColorStop(0, "rgba(255,255,255,0.06)");
        g.addColorStop(1, "rgba(60,40,20,0.10)");
        c.fillStyle = g;
        c.fillRect(i * s, j * s, s, s);
        c.fillStyle = "rgba(50,36,22,0.45)";
        c.fillRect(i * s, j * s, s, 2);
        c.fillRect(i * s, j * s, 2, s);
      }
    // oil, water and kumkum-free stains (ghee from the lamps, milk from abhishek)
    for (let k = 0; k < 22; k++) {
      c.fillStyle = `rgba(120,86,30,${0.05 + R() * 0.08})`;
      c.beginPath();
      c.ellipse(R() * 512, R() * 512, 6 + R() * 26, 4 + R() * 18, R() * 3, 0, Math.PI * 2);
      c.fill();
    }
    grain(c, 512, 512, R, 6000, 0.08);
  });
}

/**
 * The marks atlas (512 x 256, transparent). Top row, four 128-px slots: tripundra with kumkum
 * bindu, Om, the sathiya, a plume of lamp soot. Bottom row: "ॐ नमः शिवाय" painted in kumkum.
 */
export function marks(scene: Scene) {
  return tex(
    scene,
    "templeMarks",
    512,
    256,
    true,
    (c) => {
      const KUMKUM = "rgba(178,24,32,0.88)";
      // tripundra: three bands of bhasma, a red bindu
      c.fillStyle = "rgba(240,236,226,0.92)";
      for (let i = 0; i < 3; i++) {
        c.beginPath();
        c.ellipse(64, 46 + i * 18, 50, 5.5, 0, 0, Math.PI * 2);
        c.fill();
      }
      c.fillStyle = KUMKUM;
      c.beginPath();
      c.arc(64, 64, 8, 0, Math.PI * 2);
      c.fill();
      // Om
      c.fillStyle = KUMKUM;
      c.font = "bold 96px 'Nirmala UI', 'Mangal', 'Noto Sans Devanagari', sans-serif";
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillText("ॐ", 192, 70);
      // sathiya with its four dots
      c.strokeStyle = KUMKUM;
      c.lineWidth = 9;
      c.lineCap = "round";
      const X = 320;
      const Y = 64;
      const a = 34;
      c.beginPath();
      c.moveTo(X, Y - a);
      c.lineTo(X, Y + a);
      c.moveTo(X - a, Y);
      c.lineTo(X + a, Y);
      c.moveTo(X, Y - a);
      c.lineTo(X + a, Y - a);
      c.moveTo(X + a, Y);
      c.lineTo(X + a, Y + a);
      c.moveTo(X, Y + a);
      c.lineTo(X - a, Y + a);
      c.moveTo(X - a, Y);
      c.lineTo(X - a, Y - a);
      c.stroke();
      c.fillStyle = KUMKUM;
      for (const [dx, dy] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ]) {
        c.beginPath();
        c.arc(X + dx * 17, Y + dy * 17, 5, 0, Math.PI * 2);
        c.fill();
      }
      // soot plume: dark at the bottom (over the lamp), fading up and out
      const g = c.createRadialGradient(448, 118, 4, 448, 70, 70);
      g.addColorStop(0, "rgba(12,8,4,0.75)");
      g.addColorStop(0.5, "rgba(12,8,4,0.3)");
      g.addColorStop(1, "rgba(12,8,4,0)");
      c.fillStyle = g;
      c.beginPath();
      c.ellipse(448, 70, 40, 60, 0, 0, Math.PI * 2);
      c.fill();
      // the mantra band
      c.fillStyle = KUMKUM;
      c.font = "bold 76px 'Nirmala UI', 'Mangal', 'Noto Sans Devanagari', sans-serif";
      c.fillText("ॐ नमः शिवाय", 256, 196);
    },
    false,
  );
}

/** A soft round sprite (white, fading to clear): incense smoke and lamp halos tint it. */
export function softDot(scene: Scene, name: string) {
  return tex(
    scene,
    name,
    64,
    64,
    true,
    (c) => {
      const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
      g.addColorStop(0, "rgba(255,255,255,1)");
      g.addColorStop(0.35, "rgba(255,255,255,0.45)");
      g.addColorStop(1, "rgba(255,255,255,0)");
      c.fillStyle = g;
      c.fillRect(0, 0, 64, 64);
    },
    false,
  );
}

/** Row centres of the carve atlas, for UVs. */
export const CARVE = { gaja: 0, padma: 1, ratna: 2, ghanta: 3 } as const;
