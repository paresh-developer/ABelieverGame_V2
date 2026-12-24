import { Color3, Color4, Mesh, MeshBuilder, type AbstractMesh, type Scene, Vector3 } from "@babylonjs/core";
import { atlasPlane, box, cyl, mat, rng, sign, sphere } from "../core/helpers";
import {
  COUNTER, CRATE, DOORS, LOTA, ROOM_D, SHELF_D, SHOPS, TUB, WALL, crateOut, counterSpan, outYaw, sackV, serveV, stripSpan, type ShopDef, type ShopKind,
} from "./bazaar";
import { interiorAtlas, shopGlowMats } from "./shopGlow";

/**
 * The bazaar's shops dressed like a small Gujarat town's (bazaar.ts is the brain that keeps everyone clear of all of
 * this; its geometry is used here, so what is drawn is what is planned round).
 *
 * Each shop is a small room built out from its building's ground floor to the shutter line: kota-stone floor, the side
 * walls, a slab with the rolled shutter's drum under a painted three-language board and a tin chajja; steel shelves
 * on the back wall, stacked with what that shop sells (painted into the town's sign atlas, so a whole wall of goods is
 * one quad); the counter across the front with the keeper's flap at one end; at the other, the sacks of dal and
 * sugar (or flower baskets, milk cans, cartons, cloth bolts); jars of loose goods, the scale, the calculator, the
 * register and the UPI standee on the counter; strips of sachets hanging at the front; a little shrine with a diya on
 * the side wall by the flap and the switchboard under it; a toran of mango leaves and marigolds across the top.
 *
 * Everything here is static: District merges it per material with the rest of the town (a few dozen draws for the
 * whole street). What moves (the shutters, the tube lights, the agarbatti, the crates, the keepers' things in hand)
 * is Bazaar.ts. Phones (low) skip the torans, the jars' glass and the loose bits on the shelves.
 */

/** The stair doors' houses: a narrow block in each gap between two shops, its door at the face (bazaar.DOORS). */
const GAP_COL = "#d9cbb2";

type B = (hex: string, du: number, h: number, dv: number, u: number, y: number, v: number, o?: { physics?: boolean; name?: string }) => Mesh;

/** A shop's own builders: boxes and cylinders placed in its frame (u out from the face, v along the street). */
function kit(scene: Scene, s: ShopDef) {
  const X = (u: number) => s.side * (11 - u);
  const Z = (v: number) => s.z + v;
  const bx: B = (hex, du, h, dv, u, y, v, o = {}) => box(scene, hex, du, h, dv, X(u), y, Z(v), o);
  const cy = (hex: string, dT: number, dB: number, h: number, u: number, y: number, v: number, tess = 8) => cyl(scene, hex, dT, dB, h, X(u), y, Z(v), tess);
  const at = (u: number, y: number, v: number) => new Vector3(X(u), y, Z(v));
  return { X, Z, bx, cy, at, yaw: outYaw(s) };
}

// ---------------------------------------------------------------- painted goods

const GOODS: Record<ShopKind, { cols: string[]; kind: "packets" | "boxes" | "tins" | "cloth" | "bottles" | "jars" | "steel" }[]> = {
  kirana: [
    { cols: ["#c0392b", "#f1c40f", "#27ae60", "#2980b9", "#e67e22"], kind: "packets" },
    { cols: ["#f39c12", "#8e44ad", "#16a085", "#d35400"], kind: "boxes" },
    { cols: ["#e74c3c", "#f5b041", "#5dade2", "#58d68d"], kind: "bottles" },
    { cols: ["#d4ac0d", "#b03a2e", "#1f618d", "#7d6608"], kind: "tins" },
  ],
  medical: [
    { cols: ["#fdfefe", "#d6eaf8", "#fadbd8", "#d5f5e3"], kind: "boxes" },
    { cols: ["#ffffff", "#aed6f1", "#f9e79f", "#e8daef"], kind: "boxes" },
    { cols: ["#784212", "#1b4f72", "#7b241c", "#145a32"], kind: "bottles" },
    { cols: ["#fdfefe", "#f2f3f4", "#d0ece7", "#fdebd0"], kind: "boxes" },
  ],
  sweets: [
    { cols: ["#f9e79f", "#fadbd8", "#fdebd0", "#e8daef"], kind: "boxes" },
    { cols: ["#d68910", "#ca6f1e", "#b9770e", "#f0b27a"], kind: "packets" },
    { cols: ["#c8ccd0", "#b3b6b7", "#c8ccd0"], kind: "steel" },
    { cols: ["#f4d03f", "#e67e22", "#dc7633", "#f5cba7"], kind: "jars" },
  ],
  flowers: [
    { cols: ["#7d3c98", "#c0392b", "#1abc9c", "#2e86c1"], kind: "packets" },
    { cols: ["#f5b041", "#f0f3f4", "#e59866"], kind: "boxes" },
    { cols: ["#a04000", "#ba4a00", "#873600"], kind: "jars" },
    { cols: ["#d4ac0d", "#b7950b", "#c0392b", "#a93226"], kind: "tins" },
  ],
  // phone boxes, chargers and covers in blister packs, earphones on cards
  mobile: [
    { cols: ["#fdfefe", "#f2f3f4", "#17202a", "#d6eaf8"], kind: "boxes" },
    { cols: ["#e74c3c", "#2e86c1", "#f1c40f", "#17202a", "#8e44ad"], kind: "packets" },
    { cols: ["#fdfefe", "#d0d3d4", "#212f3d"], kind: "boxes" },
    { cols: ["#1abc9c", "#e67e22", "#2e86c1", "#c0392b"], kind: "packets" },
  ],
  dairy: [
    { cols: ["#f7dc6f", "#f4d03f", "#f1c40f"], kind: "tins" },
    { cols: ["#fdfefe", "#d6eaf8", "#aed6f1"], kind: "boxes" },
    { cols: ["#f9e79f", "#fcf3cf", "#fdfefe"], kind: "jars" },
    { cols: ["#2e86c1", "#5dade2", "#fdfefe"], kind: "packets" },
  ],
  // paint tins, boxes of bulbs and locks, tools hanging, coils of wire
  hardware: [
    { cols: ["#c0392b", "#2e86c1", "#f4d03f", "#27ae60", "#fdfefe"], kind: "tins" },
    { cols: ["#e67e22", "#fdfefe", "#2e4053", "#f1c40f"], kind: "boxes" },
    { cols: ["#7f8c8d", "#95a5a6", "#566573", "#b3b6b7"], kind: "steel" },
    { cols: ["#c0392b", "#1f618d", "#f39c12", "#1e8449"], kind: "packets" },
  ],
  chai: [
    { cols: ["#c8ccd0", "#b3b6b7", "#d5d8dc"], kind: "steel" },
    { cols: ["#d68910", "#b9770e", "#f5cba7"], kind: "jars" },
    { cols: ["#c0392b", "#f1c40f", "#27ae60", "#e67e22"], kind: "packets" },
    { cols: ["#c8ccd0", "#d5d8dc"], kind: "steel" },
  ],
};

/** Four shelves of goods for a shop (painted once per kind of shop and shared). */
function paintGoods(kind: ShopKind) {
  return (ctx: CanvasRenderingContext2D, W: number, H: number) => {
    const R = rng(kind.length * 977 + kind.charCodeAt(0));
    ctx.fillStyle = "#3a3330";
    ctx.fillRect(0, 0, W, H);
    const rows = GOODS[kind];
    const rh = H / rows.length;
    rows.forEach((row, ri) => {
      // (row 0 is the top shelf)
      const y0 = ri * rh;
      const base = y0 + rh - 3;
      let x = 2 + R() * 4;
      while (x < W - 6) {
        const col = row.cols[Math.floor(R() * row.cols.length)];
        let w = 0;
        let h = 0;
        ctx.fillStyle = col;
        switch (row.kind) {
          case "packets": {
            w = 7 + R() * 7;
            h = rh * (0.55 + R() * 0.3);
            ctx.fillRect(x, base - h, w, h);
            ctx.fillStyle = "rgba(255,255,255,0.75)";
            ctx.fillRect(x + 1, base - h * 0.62, w - 2, h * 0.18);
            ctx.fillStyle = "rgba(0,0,0,0.25)";
            ctx.fillRect(x, base - h, w, 2);
            break;
          }
          case "boxes": {
            w = 8 + R() * 10;
            h = rh * (0.35 + R() * 0.3);
            const stack = 1 + Math.floor(R() * 2);
            for (let k = 0; k < stack; k++) {
              ctx.fillStyle = col;
              ctx.fillRect(x, base - h * (k + 1), w, h - 1);
              ctx.fillStyle = "rgba(0,0,0,0.3)";
              ctx.fillRect(x + w * 0.15, base - h * (k + 0.6), w * 0.7, 1.5);
            }
            h *= stack;
            break;
          }
          case "tins": {
            w = 9 + R() * 4;
            h = rh * (0.5 + R() * 0.25);
            ctx.fillRect(x, base - h, w, h);
            ctx.fillStyle = "rgba(255,255,255,0.35)";
            ctx.fillRect(x + 2, base - h, 2, h);
            ctx.fillStyle = "#7f8c8d";
            ctx.fillRect(x, base - h - 2, w, 2);
            break;
          }
          case "bottles": {
            w = 5 + R() * 2;
            h = rh * (0.6 + R() * 0.25);
            ctx.fillRect(x, base - h * 0.7, w, h * 0.7);
            ctx.fillRect(x + w * 0.3, base - h, w * 0.4, h * 0.3);
            ctx.fillStyle = "rgba(255,255,255,0.4)";
            ctx.fillRect(x + 1, base - h * 0.55, 1.5, h * 0.4);
            break;
          }
          case "jars": {
            w = 11 + R() * 4;
            h = rh * (0.55 + R() * 0.2);
            ctx.fillStyle = "rgba(220,235,240,0.55)";
            ctx.fillRect(x, base - h, w, h);
            ctx.fillStyle = col;
            ctx.fillRect(x + 1, base - h * 0.75, w - 2, h * 0.75);
            ctx.fillStyle = "#c0392b";
            ctx.fillRect(x - 1, base - h - 3, w + 2, 3);
            break;
          }
          case "steel": {
            w = 10 + R() * 8;
            h = rh * (0.3 + R() * 0.45);
            ctx.fillRect(x, base - h, w, h);
            ctx.fillStyle = "rgba(255,255,255,0.5)";
            ctx.fillRect(x + w * 0.2, base - h, 2, h);
            ctx.fillStyle = "rgba(0,0,0,0.25)";
            ctx.fillRect(x, base - h, w, 1.5);
            break;
          }
          case "cloth": {
            // folded stacks: bands of colour
            w = 14 + R() * 6;
            const n = 3 + Math.floor(R() * 4);
            const bh = (rh * 0.8) / 7;
            for (let k = 0; k < n; k++) {
              ctx.fillStyle = row.cols[Math.floor(R() * row.cols.length)];
              ctx.fillRect(x, base - bh * (k + 1), w, bh - 0.8);
              ctx.fillStyle = "rgba(0,0,0,0.2)";
              ctx.fillRect(x, base - bh * (k + 1), w, 0.8);
            }
            h = bh * n;
            break;
          }
        }
        x += w + 1 + R() * 2.5;
      }
    });
  };
}

/** Strips of sachets (shampoo, chips, mukhwas) hanging from a rod: a block of colour columns. */
function paintStrips(kind: ShopKind) {
  return (ctx: CanvasRenderingContext2D, W: number, H: number) => {
    const R = rng(kind.charCodeAt(1) * 31);
    ctx.clearRect(0, 0, W, H);
    const cols = kind === "medical" ? ["#fdfefe", "#aed6f1", "#f9e79f"] : kind === "mobile" ? ["#17202a", "#e74c3c", "#2e86c1", "#f1c40f", "#8e44ad", "#fdfefe"] : ["#c0392b", "#1f618d", "#f39c12", "#7d3c98", "#16a085"];
    const n = 7;
    const cw = W / n;
    for (let i = 0; i < n; i++) {
      const col = cols[Math.floor(R() * cols.length)];
      const len = H * (0.55 + R() * 0.45);
      const each = 18 + R() * 6;
      for (let y = 4; y < len; y += each) {
        ctx.fillStyle = col;
        ctx.fillRect(i * cw + 2, y, cw - 4, each - 2);
        ctx.fillStyle = "rgba(255,255,255,0.7)";
        ctx.fillRect(i * cw + cw * 0.25, y + each * 0.3, cw * 0.5, each * 0.25);
      }
      ctx.fillStyle = "#555";
      ctx.fillRect(i * cw + cw / 2 - 1, 0, 2, 5);
    }
  };
}

/** A UPI standee: a printed card with a (made-up) code on it, the shop's name under. */
function paintQR(title: string) {
  return (ctx: CanvasRenderingContext2D, W: number, H: number) => {
    const R = rng(title.length * 131 + title.charCodeAt(0));
    ctx.fillStyle = "#f4f1ea";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#1d4f91";
    ctx.fillRect(0, 0, W, H * 0.16);
    ctx.fillStyle = "#fff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `bold ${Math.floor(H * 0.1)}px "Segoe UI", sans-serif`;
    ctx.fillText("UPI · Scan & Pay", W / 2, H * 0.08, W - 6);
    const n = 21;
    const cell = Math.floor(Math.min(W * 0.8, H * 0.6) / n);
    const ox = (W - cell * n) / 2;
    const oy = H * 0.2;
    ctx.fillStyle = "#111";
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const fin = (fx: number, fy: number) => x >= fx && x < fx + 7 && y >= fy && y < fy + 7;
        const inF = fin(0, 0) || fin(14, 0) || fin(0, 14);
        let on = R() > 0.5;
        if (inF) {
          const fx = x < 8 ? 0 : 14;
          const fy = y < 8 ? 0 : 14;
          const dx = x - fx, dy = y - fy;
          on = dx === 0 || dy === 0 || dx === 6 || dy === 6 || (dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4);
        }
        if (on) ctx.fillRect(ox + x * cell, oy + y * cell, cell, cell);
      }
    ctx.fillStyle = "#333";
    ctx.font = `bold ${Math.floor(H * 0.08)}px "Segoe UI", sans-serif`;
    ctx.fillText(title, W / 2, H * 0.9, W - 6);
  };
}

/** The shrine's picture: a gilt frame, the glow of a lamp, शुभ लाभ either side of a kalash. */
function paintShrine(ctx: CanvasRenderingContext2D, W: number, H: number) {
  const g = ctx.createRadialGradient(W / 2, H * 0.45, 2, W / 2, H * 0.45, W * 0.6);
  g.addColorStop(0, "#fff3c4");
  g.addColorStop(0.5, "#f5b041");
  g.addColorStop(1, "#a93226");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = "#d4ac0d";
  ctx.lineWidth = Math.max(3, W * 0.06);
  ctx.strokeRect(2, 2, W - 4, H - 4);
  // a kalash with mango leaves and a coconut
  ctx.fillStyle = "#b9770e";
  ctx.beginPath();
  ctx.ellipse(W / 2, H * 0.62, W * 0.16, H * 0.14, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#27ae60";
  for (const a of [-0.6, -0.2, 0.2, 0.6]) {
    ctx.beginPath();
    ctx.ellipse(W / 2 + a * W * 0.22, H * 0.44, W * 0.05, H * 0.08, a, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = "#784212";
  ctx.beginPath();
  ctx.arc(W / 2, H * 0.38, W * 0.08, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#922b21";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `bold ${Math.floor(H * 0.12)}px "Nirmala UI", sans-serif`;
  ctx.fillText("॥ श्री ॥", W / 2, H * 0.14, W - 8);
  ctx.font = `bold ${Math.floor(H * 0.1)}px "Nirmala UI", sans-serif`;
  ctx.fillText("शुभ", W * 0.2, H * 0.62);
  ctx.fillText("लाभ", W * 0.8, H * 0.62);
  ctx.fillRect(W * 0.3, H * 0.86, W * 0.4, 3);
}

/** The shutter's corrugated steel: horizontal ribs (painted once, shared by all the shutters: Bazaar.ts). */
export function paintShutter(ctx: CanvasRenderingContext2D, W: number, H: number) {
  ctx.fillStyle = "#8e979c";
  ctx.fillRect(0, 0, W, H);
  const n = 26;
  for (let i = 0; i < n; i++) {
    const y = (i / n) * H;
    ctx.fillStyle = i % 2 ? "#a7b0b5" : "#7c858a";
    ctx.fillRect(0, y, W, H / n - 1);
    ctx.fillStyle = "rgba(0,0,0,0.25)";
    ctx.fillRect(0, y + H / n - 1, W, 1);
  }
  // rust and grime low down, a lock plate at the foot
  ctx.fillStyle = "rgba(120,70,40,0.25)";
  ctx.fillRect(0, H * 0.85, W, H * 0.15);
  ctx.fillStyle = "#5d6468";
  ctx.fillRect(W / 2 - W * 0.04, H * 0.92, W * 0.08, H * 0.05);
}

// ---------------------------------------------------------------- one shop

/** What sits where the sacks are, shop by shop. */
function floorStock(s: ShopDef, k: ReturnType<typeof kit>, low: boolean) {
  const sv = sackV(s);
  const { bx, cy } = k;
  switch (s.id) {
    case "kirana": {
      // three jute sacks with their mouths rolled down: tuver (finished: the empty one), mag, khand; a steel scoop
      const tops = ["#6b4f2a", "#7dbb3f", "#f4f1ea"];
      for (let i = 0; i < 3; i++) {
        const v = sv + (i - 1) * 0.28;
        cy("#c8a96e", 0.3, 0.34, 0.5, 0.9, 0, v, 8);
        cy("#b39256", 0.36, 0.36, 0.07, 0.9, 0.46, v, 8);
        cy(tops[i], 0.28, 0.28, 0.02, 0.9, i === 0 ? 0.3 : 0.5, v, 8);
      }
      if (!low) {
        const sc = cy("#c8ccd0", 0.09, 0.07, 0.12, 0.88, 0.5, sv, 6);
        sc.rotation.z = 0.4;
      }
      return;
    }
    case "flowers": {
      // two wide baskets heaped with marigold and rose petals
      for (const [i, col] of [[0, "#f39c12"], [1, "#c0392b"]] as const) {
        const v = sv + (i ? 0.25 : -0.22);
        cy("#a0703c", 0.48, 0.36, 0.28, 0.9, 0, v, 10);
        cy(col, 0.3, 0.44, 0.1, 0.9, 0.26, v, 10);
      }
      return;
    }
    case "sweets": {
      // big steel dabbas of namkeen and a carton of boxes
      cy("#c8ccd0", 0.4, 0.4, 0.55, 0.85, 0, sv - 0.22, 10);
      cy("#b3b6b7", 0.42, 0.42, 0.04, 0.85, 0.55, sv - 0.22, 10);
      bx("#c9a66b", 0.45, 0.4, 0.4, 0.9, 0, sv + 0.25);
      return;
    }
    case "dairy": {
      // the big steel milk cans (dahi in the one at the front)
      for (let i = 0; i < 3; i++) {
        const v = sv + (i - 1) * 0.3;
        cy("#c8ccd0", 0.26, 0.3, 0.55, 0.85, 0, v, 10);
        cy("#b3b6b7", 0.16, 0.24, 0.1, 0.85, 0.55, v, 10);
      }
      return;
    }
    case "hardware": {
      // paint tins stacked (the one in front is where he takes a dabbo from), a bundle of PVC pipe on its side
      const cols = ["#c0392b", "#2e86c1", "#fdfefe", "#f4d03f", "#27ae60"];
      for (let i = 0; i < 5; i++) {
        const v = sv - 0.28 + (i % 3) * 0.28;
        const y = i < 3 ? 0 : 0.3;
        cy(cols[i], 0.24, 0.24, 0.29, 0.85 + (i < 3 ? 0 : 0.0), y, i < 3 ? v : v + 0.14, 10);
        cy("#b3b6b7", 0.245, 0.245, 0.012, 0.85, y + 0.29, i < 3 ? v : v + 0.14, 10);
      }
      for (let i = 0; i < (low ? 2 : 5); i++) {
        const m = cy("#ecf0f1", 0.05, 0.05, 1.3, 0.45 + (i % 3) * 0.055, 0.03 + Math.floor(i / 3) * 0.05, sv, 6);
        m.rotation.x = Math.PI / 2;
        m.position.y = 0.035 + Math.floor(i / 3) * 0.05;
      }
      return;
    }
    case "chai": {
      // the gas cylinder and the water matka
      cy("#c0392b", 0.3, 0.3, 0.6, 0.85, 0, sv - 0.2, 10);
      cy("#a0522d", 0.25, 0.4, 0.38, 0.85, 0, sv + 0.28, 8);
      return;
    }
    default: {
      // cartons (medical, pan)
      bx("#c9a66b", 0.5, 0.42, 0.45, 0.9, 0, sv - 0.2);
      bx("#d4b483", 0.45, 0.32, 0.4, 0.9, 0.42, sv - 0.2);
      bx("#c9a66b", 0.45, 0.38, 0.35, 0.9, 0, sv + 0.28);
    }
  }
}

// ---------------------------------------------------------------- the stock on the shelves

/** One coloured piece of stock (a box, or a cylinder lying on its base), in the shop's frame. */
type Piece = { kind: "box" | "cyl"; col: string; du: number; h: number; dv: number; u: number; y: number; v: number };

/**
 * The shelves filled for real: a front row of packets, cartons, tins, bottles, jars or steel dabbas on each shelf (the
 * painted wall of goods stays behind as the back rows), with labels, lids and caps, a gap here and there where
 * something sold. Every shop's stock becomes one vertex-coloured mesh with the inside's glowing material, so the whole
 * street's shelves are one draw.
 */
function shelfStock(s: ShopDef, from: number, to: number): Piece[] {
  const R = rng(Math.round(-s.z * 131) + s.w);
  const out: Piece[] = [];
  const rows = GOODS[s.id];
  const levels = [0.45, 0.95, 1.45, 1.95];
  const room = [0.46, 0.46, 0.46, 0.42];
  const front = SHELF_D - 0.035;
  levels.forEach((y0, li) => {
    const row = rows[rows.length - 1 - li]; // the painted rows run top shelf first
    const y = y0 + 0.0125;
    const hMax = room[li];
    const col = () => row.cols[Math.floor(R() * row.cols.length)];
    let v = from + 0.04 + R() * 0.05;
    while (v < to - 0.08) {
      // a gap where something sold (and the odd bigger gap the keeper hasn't refilled)
      if (R() < 0.07) {
        v += 0.12 + R() * 0.2;
        continue;
      }
      const c = col();
      switch (row.kind) {
        case "packets": {
          // a facing of 2-4 identical packets, one behind the other, a label band across each
          const w = 0.09 + R() * 0.07;
          const h = Math.min(hMax - 0.04, 0.16 + R() * 0.16);
          const d = 0.045 + R() * 0.03;
          const n = 2 + Math.floor(R() * 2);
          for (let k = 0; k < n; k++) out.push({ kind: "box", col: c, du: d, h: h - k * 0.004, dv: w, u: front - d / 2 - k * (d + 0.012), y, v: v + w / 2 });
          out.push({ kind: "box", col: R() < 0.5 ? "#fdfefe" : "#f7dc6f", du: 0.004, h: h * 0.22, dv: w * 0.86, u: front + 0.002, y: y + h * 0.45, v: v + w / 2 });
          v += w + 0.012;
          break;
        }
        case "boxes": {
          // cartons stacked two or three high
          const w = 0.1 + R() * 0.12;
          const h = 0.08 + R() * 0.07;
          const d = 0.14 + R() * 0.12;
          const n = Math.max(1, Math.min(Math.floor((hMax - 0.03) / h), 1 + Math.floor(R() * 3)));
          for (let k = 0; k < n; k++) out.push({ kind: "box", col: k && R() < 0.3 ? col() : c, du: d, h: h - 0.004, dv: w, u: front - d / 2, y: y + k * h, v: v + w / 2 });
          if (R() < 0.6) out.push({ kind: "box", col: "#fdfefe", du: 0.004, h: h * 0.3, dv: w * 0.5, u: front + 0.002, y: y + h * 0.35, v: v + w / 2 });
          v += w + 0.008;
          break;
        }
        case "tins": {
          // a pyramid of tins: a row of two, one on top (or one tall stack)
          const dm = 0.075 + R() * 0.05;
          const h = 0.09 + R() * 0.07;
          const lid = R() < 0.5 ? "#c9a227" : "#b3b6b7";
          const stack = Math.max(1, Math.min(Math.floor((hMax - 0.02) / h), 1 + Math.floor(R() * 3)));
          for (let k = 0; k < stack; k++) {
            out.push({ kind: "cyl", col: c, du: dm, h: h - 0.012, dv: dm, u: front - dm / 2, y: y + k * h, v: v + dm / 2 });
            out.push({ kind: "cyl", col: lid, du: dm * 0.98, h: 0.012, dv: dm, u: front - dm / 2, y: y + k * h + h - 0.012, v: v + dm / 2 });
          }
          v += dm + 0.01;
          break;
        }
        case "bottles": {
          // bottles: body and cap (the painted rows behind are the rest)
          const dm = 0.055 + R() * 0.025;
          const h = Math.min(hMax - 0.06, 0.17 + R() * 0.1);
          const cap = R() < 0.5 ? "#fdfefe" : "#c0392b";
          out.push({ kind: "cyl", col: c, du: dm, h: h * 0.86, dv: dm, u: front - dm / 2, y, v: v + dm / 2 });
          out.push({ kind: "cyl", col: cap, du: dm * 0.45, h: h * 0.14, dv: dm * 0.45, u: front - dm / 2, y: y + h * 0.86, v: v + dm / 2 });
          v += dm + 0.012;
          break;
        }
        case "jars": {
          // big plastic barnis of loose goods with red or yellow lids
          const dm = 0.12 + R() * 0.05;
          const h = Math.min(hMax - 0.05, 0.18 + R() * 0.08);
          out.push({ kind: "cyl", col: c, du: dm, h, dv: dm, u: front - dm / 2, y, v: v + dm / 2 });
          out.push({ kind: "cyl", col: R() < 0.5 ? "#c0392b" : "#f1c40f", du: dm * 0.9, h: 0.03, dv: dm * 0.9, u: front - dm / 2, y: y + h, v: v + dm / 2 });
          v += dm + 0.02;
          break;
        }
        case "steel": {
          // steel dabbas and vessels, nested or lidded
          const dm = 0.16 + R() * 0.12;
          const h = Math.min(hMax - 0.04, 0.12 + R() * 0.14);
          out.push({ kind: "cyl", col: c, du: dm, h, dv: dm, u: front - dm / 2 - 0.01, y, v: v + dm / 2 });
          out.push({ kind: "cyl", col: "#d5d8dc", du: dm * 0.96, h: 0.015, dv: dm * 0.96, u: front - dm / 2 - 0.01, y: y + h, v: v + dm / 2 });
          if (R() < 0.4) out.push({ kind: "cyl", col: "#e5e8e8", du: dm * 0.3, h: 0.025, dv: dm * 0.3, u: front - dm / 2 - 0.01, y: y + h + 0.015, v: v + dm / 2 });
          v += dm + 0.02;
          break;
        }
        default: {
          // folded cloth (bolts lying flat, stacked)
          const w = 0.22 + R() * 0.1;
          for (let k = 0; k < 4; k++) out.push({ kind: "box", col: k ? col() : c, du: 0.3, h: 0.055, dv: w, u: front - 0.15, y: y + k * 0.06, v: v + w / 2 });
          v += w + 0.02;
        }
      }
    }
  });
  return out;
}

/** The pieces as one vertex-coloured mesh (the top a shade lighter, so the shelves read in the tube's light). */
function stockMesh(scene: Scene, s: ShopDef, pieces: Piece[]): Mesh | null {
  const parts: Mesh[] = [];
  const shade = (hex: string, k: number) => {
    const c = Color3.FromHexString(hex);
    return new Color4(Math.min(1, c.r * k), Math.min(1, c.g * k), Math.min(1, c.b * k), 1);
  };
  for (const p of pieces) {
    const side = shade(p.col, 1);
    const topc = shade(p.col, 1.18);
    const m =
      p.kind === "box"
        ? MeshBuilder.CreateBox("stock", { width: p.du, height: p.h, depth: p.dv, faceColors: [side, side, side, side, topc, side] }, scene)
        : MeshBuilder.CreateCylinder("stock", { diameter: p.du, height: p.h, tessellation: p.du > 0.14 ? 8 : 6, faceColors: [side, side, topc] }, scene);
    m.position.set(s.side * (11 - p.u), p.y + p.h / 2, s.z + p.v);
    parts.push(m);
  }
  if (!parts.length) return null;
  const merged = Mesh.MergeMeshes(parts, true, true);
  if (!merged) return null;
  merged.name = `shopStock_${s.id}`;
  merged.material = shopGlowMats(scene).stock;
  merged.isPickable = false;
  return merged;
}

/** A calendar on the side wall (every Indian shop has one from the wholesaler: a saffron Om, the year's months). */
function paintCalendar(ctx: CanvasRenderingContext2D, W: number, H: number) {
  ctx.fillStyle = "#fdf2e9";
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#c0392b";
  ctx.fillRect(0, 0, W, H * 0.12);
  const g = ctx.createRadialGradient(W / 2, H * 0.33, 2, W / 2, H * 0.33, W * 0.38);
  g.addColorStop(0, "#f9e79f");
  g.addColorStop(1, "#e67e22");
  ctx.fillStyle = g;
  ctx.fillRect(W * 0.08, H * 0.14, W * 0.84, H * 0.4);
  ctx.fillStyle = "#922b21";
  ctx.font = `bold ${Math.round(H * 0.2)}px serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("ॐ", W / 2, H * 0.34);
  ctx.fillStyle = "#fdfefe";
  ctx.font = `bold ${Math.round(H * 0.07)}px sans-serif`;
  ctx.fillText("શુભ લાભ 2027", W / 2, H * 0.06);
  ctx.fillStyle = "#566573";
  for (let r = 0; r < 5; r++) for (let c = 0; c < 7; c++) ctx.fillRect(W * 0.1 + c * W * 0.115, H * 0.6 + r * H * 0.07, W * 0.08, H * 0.04);
  ctx.fillStyle = "#c0392b";
  ctx.fillRect(W * 0.1, H * 0.6, W * 0.08, H * 0.32);
}

/** One shop: the room, the shelves, the counter and its things, the shrine, the board and the chajja. */
function buildShop(scene: Scene, s: ShopDef, low: boolean, cast: (m: AbstractMesh) => void) {
  const k = kit(scene, s);
  const { bx, cy, at, yaw } = k;
  const [c0, c1] = counterSpan(s);
  const mid = serveV(s);
  const [, s1] = stripSpan(s);
  const inner = s.w / 2 - WALL; // the side walls' inner faces
  const wood = "#6e4a30";
  const steel = "#a5adb2";

  // ---- the room
  const glow = shopGlowMats(scene);
  bx("#a89a84", ROOM_D, 0.03, s.w - 0.1, ROOM_D / 2, 0, 0, { name: "shopFloor" }).material = glow.floor;
  for (const sg of [-1, 1]) cast(bx(s.col, ROOM_D + 0.05, 3.05, WALL, (ROOM_D + 0.05) / 2, 0, sg * (s.w / 2 - WALL / 2), { physics: true }));
  bx("#d9d2c3", ROOM_D + 0.2, 0.14, s.w, (ROOM_D + 0.2) / 2, 3.02, 0).material = glow.ceil;
  // the shutter's drum and its guide rails (the shutter itself rolls in Bazaar.ts)
  cast(bx("#7f8a90", 0.3, 0.32, s.w - 0.35, ROOM_D + 0.03, 2.7, 0));
  for (const sg of [-1, 1]) bx("#5f686d", 0.07, 2.7, 0.07, ROOM_D + 0.01, 0, sg * (inner - 0.04));
  // the board above, three languages, and the tin chajja over the counter line
  bx("#3b3b3b", 0.08, 1.12, s.w - 0.2, ROOM_D + 0.12, 3.16, 0);
  sign(scene, s.title.filter(Boolean) as string[], s.w - 0.4, 1.02, at(ROOM_D + 0.17, 3.72, 0), yaw, s.awning);
  const ch = MeshBuilder.CreateBox("chajja", { width: 1.05, height: 0.04, depth: s.w + 0.1 }, scene);
  ch.position = at(ROOM_D + 0.62, 3.0, 0);
  ch.rotation.z = s.side * 0.2;
  ch.material = mat(scene, s.awning);
  cast(ch);

  // ---- the steel shelves on the back wall, stacked with the shop's goods
  const fridge = s.items.some((i) => i.at === "fridge");
  const shelfTo = fridge ? s1 - 0.5 : inner;
  const sw = shelfTo + inner;
  const sc = (shelfTo - inner) / 2;
  for (const y of [0.45, 0.95, 1.45, 1.95, 2.4]) bx("#b7bec2", SHELF_D, 0.025, sw, SHELF_D / 2, y, sc).material = glow.steel;
  for (let v = -inner + 0.03; v <= shelfTo + 0.01; v += Math.max(0.9, sw / Math.ceil(sw / 1.2))) bx(steel, 0.04, 2.45, 0.04, SHELF_D - 0.02, 0, Math.min(v, shelfTo - 0.03)).material = glow.steel;
  // a shelf's front lip (the price strip), so the rows stand on something
  if (!low) for (const y of [0.45, 0.95, 1.45, 1.95]) bx("#f4f6f7", 0.012, 0.035, sw, SHELF_D, y - 0.005, sc).material = glow.steel;
  const goods = atlasPlane(scene, "shopGoods", sw, 1.95, 160, paintGoods(s.id), `goods|${s.id}`);
  goods.position = at(0.06, 0.45 + 1.95 / 2, sc);
  goods.rotation.y = yaw;
  goods.material = interiorAtlas(scene, goods.material!);
  // the front rows for real (phones keep the painted wall: it reads the same from the street)
  if (!low) stockMesh(scene, s, shelfStock(s, -inner, shelfTo));
  // the stock on top of the shelves: spare cartons up to the slab
  if (!low) {
    const R = rng(Math.round(-s.z * 17));
    for (let v = -inner + 0.15; v < shelfTo - 0.35; v += 0.45 + R() * 0.35) bx(R() < 0.5 ? "#c9a66b" : "#d4b483", 0.36, 0.22 + R() * 0.22, 0.32 + R() * 0.12, 0.21, 2.425, v);
  }
  // the fridge at the flap end (cold drinks, milk pouches)
  if (fridge) {
    const fv = s1 - 0.05;
    cast(bx("#eef2f3", 0.55, 1.75, 0.72, 0.29, 0, fv));
    const door = atlasPlane(scene, "fridgeDoor", 0.6, 1.3, 128, (ctx, W, H) => {
      ctx.fillStyle = "#cfe8f0";
      ctx.fillRect(0, 0, W, H);
      const cols = s.id === "dairy" ? ["#2e86c1", "#fdfefe", "#5dade2"] : ["#c0392b", "#f39c12", "#27ae60", "#1f618d"];
      const R = rng(s.id.length * 17);
      for (let r = 0; r < 4; r++)
        for (let c = 0; c < 6; c++) {
          ctx.fillStyle = cols[Math.floor(R() * cols.length)];
          const x = 4 + c * ((W - 8) / 6);
          const y = 6 + r * ((H - 12) / 4);
          ctx.fillRect(x + 1, y + (H / 4) * 0.25, (W - 8) / 6 - 3, (H / 4) * 0.65);
        }
      ctx.strokeStyle = "#95a5a6";
      ctx.lineWidth = 4;
      ctx.strokeRect(2, 2, W - 4, H - 4);
    }, `fridge|${s.id}`);
    door.position = at(0.575, 0.95, fv);
    door.rotation.y = yaw;
  }

  // ---- what stands where the sacks are
  floorStock(s, k, low);

  // ---- the counter across the front: glass for sweets and medicines, steel for chai and milk, wood elsewhere
  const cl = c1 - c0;
  const cm = (c0 + c1) / 2;
  const cu = (COUNTER.u0 + COUNTER.u1) / 2;
  const cd = COUNTER.u1 - COUNTER.u0;
  const glass = s.id === "sweets" || s.id === "medical" || s.id === "mobile";
  const body = s.id === "chai" || s.id === "dairy" ? "#b8bec3" : wood;
  if (glass) {
    bx(wood, cd, 0.45, cl, cu, 0, cm, { physics: true }).scaling.y = 1;
    bx("#efe6d6", cd + 0.02, 0.03, cl + 0.02, cu, 0.45, cm);
    // trays of sweets (or rows of medicine boxes) behind the glass
    const cols = s.id === "sweets" ? ["#c58b3a", "#efe0b9", "#e67e22", "#f4d03f", "#a04000", "#f5cba7"] : s.id === "mobile" ? ["#17202a", "#1c2833", "#212f3d", "#17202a"] : ["#fdfefe", "#d6eaf8", "#fadbd8", "#d5f5e3"];
    const n = Math.max(3, Math.floor(cl / 0.55));
    for (let i = 0; i < n; i++) {
      const v = c0 + (cl / n) * (i + 0.5);
      bx("#c8ccd0", cd - 0.18, 0.02, cl / n - 0.1, cu, 0.5, v);
      bx(cols[i % cols.length], cd - 0.26, 0.06, cl / n - 0.2, cu, 0.52, v);
      if (!low && s.id === "sweets") bx(cols[(i + 2) % cols.length], cd - 0.3, 0.06, cl / n - 0.24, cu, 0.66, v);
    }
    const gl = bx("#cfe8f0", cd, 0.48, cl, cu, 0.47, cm, { name: "shopGlass" });
    gl.material = mat(scene, "#cfe8f0", { alpha: 0.28, spec: 0.6 });
    bx("#7f8c8d", cd + 0.02, 0.02, cl + 0.02, cu, COUNTER.h - 0.02, cm);
  } else {
    bx(body, cd, COUNTER.h - 0.04, cl, cu, 0, cm, { physics: true });
    bx(s.id === "chai" ? "#9aa1a6" : "#d9c7a5", cd + 0.06, 0.04, cl + 0.04, cu + 0.02, COUNTER.h - 0.04, cm);
    // a painted panel on the street face
    bx(s.awning, 0.02, 0.5, cl - 0.3, COUNTER.u1 + 0.01, 0.25, cm);
  }
  // the galla (cash drawer) under the top, on the keeper's side
  bx("#4a3426", 0.02, 0.14, 0.42, COUNTER.u0 - 0.01, COUNTER.h - 0.24, mid + 0.6);
  bx("#c9a227", 0.03, 0.02, 0.1, COUNTER.u0 - 0.025, COUNTER.h - 0.17, mid + 0.6);

  // ---- on the counter: scale, register, calculator, the UPI standee
  const top = COUNTER.h;
  if (s.scale === "digital") {
    bx("#d5d8dc", 0.24, 0.05, 0.22, COUNTER.u0 + 0.3, top, mid - 0.35);
    bx("#c8ccd0", 0.2, 0.01, 0.2, COUNTER.u0 + 0.3, top + 0.05, mid - 0.35);
    bx("#1e8449", 0.02, 0.035, 0.12, COUNTER.u0 + 0.42, top + 0.01, mid - 0.35).material = mat(scene, "#2ecc71", { emissive: 0.6 });
  } else if (s.scale === "taraazu") {
    // the brass taraazu on its stand: a post, the beam, two pans
    bx("#3b3b3b", 0.03, 0.42, 0.03, COUNTER.u0 + 0.3, top, mid - 0.35);
    bx("#3b3b3b", 0.02, 0.02, 0.34, COUNTER.u0 + 0.3, top + 0.4, mid - 0.35);
    for (const sg of [-1, 1]) {
      cy("#b88a2e", 0.15, 0.1, 0.02, COUNTER.u0 + 0.3, top + 0.12, mid - 0.35 + sg * 0.16, 10);
      bx("#3b3b3b", 0.004, 0.27, 0.004, COUNTER.u0 + 0.3, top + 0.14, mid - 0.35 + sg * 0.16);
    }
  }
  bx("#922b21", 0.2, 0.03, 0.27, COUNTER.u0 + 0.2, top, mid - 0.68); // the register (khata), red cloth binding
  bx("#f4f1ea", 0.17, 0.005, 0.24, COUNTER.u0 + 0.2, top + 0.03, mid - 0.68);
  bx("#2c3e50", 0.1, 0.02, 0.15, COUNTER.u0 + 0.22, top, mid + 0.35); // the calculator
  bx("#a3e4d7", 0.06, 0.003, 0.05, COUNTER.u0 + 0.2, top + 0.02, mid + 0.38).material = mat(scene, "#a3e4d7", { emissive: 0.4 });
  const qr = atlasPlane(scene, "upiCard", 0.16, 0.22, 96, paintQR(s.title[0]), `qr|${s.id}`);
  qr.position = at(COUNTER.u1 - 0.12, top + 0.13, mid + 0.62);
  qr.rotation.y = yaw;
  bx("#3b3b3b", 0.04, 0.02, 0.1, COUNTER.u1 - 0.12, top, mid + 0.62);

  // ---- jars of loose goods along the counter top (kirana, sweets, chai; nails and screws at the hardware shop)
  if (s.id === "kirana" || s.id === "hardware" || s.id === "sweets" || s.id === "chai") {
    const fills = s.id === "kirana" ? ["#8b5a2b", "#d4ac0d", "#e67e22", "#7dbb3f", "#c0392b"] : s.id === "hardware" ? ["#7f8c8d", "#566573", "#a6acaf", "#b7950b"] : ["#d68910", "#c58b3a", "#f5cba7"];
    const n = s.id === "kirana" ? 5 : 3;
    for (let i = 0; i < n; i++) {
      const v = mid - 0.7 - i * 0.2;
      if (v < c0 + 0.12) break;
      cy(fills[i % fills.length], 0.11, 0.11, 0.13, COUNTER.u0 + 0.28, top, v, 8);
      if (!low) {
        const jar = cy("#d6eaf8", 0.14, 0.14, 0.18, COUNTER.u0 + 0.28, top, v, 8);
        jar.material = mat(scene, "#d6eaf8", { alpha: 0.3, spec: 0.7 });
      }
      cy("#c0392b", 0.12, 0.12, 0.025, COUNTER.u0 + 0.28, top + 0.18, v, 8);
    }
  }
  // ---- the chai counter: stove, kettle, a tray of glasses
  if (s.id === "chai") {
    bx("#2c2c2c", 0.3, 0.08, 0.4, COUNTER.u0 + 0.25, top, mid + 0.3);
    cy("#b0b0b0", 0.18, 0.26, 0.24, COUNTER.u0 + 0.25, top + 0.08, mid + 0.3, 10);
    bx("#c8ccd0", 0.22, 0.015, 0.3, COUNTER.u0 + 0.3, top, mid - 0.2);
    for (let i = 0; i < 6; i++) cy("#d6eaf8", 0.055, 0.045, 0.08, COUNTER.u0 + 0.24 + (i % 2) * 0.1, top + 0.015, mid - 0.32 + Math.floor(i / 2) * 0.11, 6);
    // the steel tub of water the glasses are rinsed in
    cy("#b3b6b7", 0.27, 0.22, 0.1, TUB.u, top, mid + TUB.dv, 12);
    cy("#7fb3d5", 0.25, 0.25, 0.005, TUB.u, top + 0.085, mid + TUB.dv, 12);
  }
  // ---- the flower counter: loose marigolds and roses heaped, garlands hanging from the rod
  if (s.id === "flowers") {
    for (let i = 0; i < (low ? 4 : 8); i++) sphere(scene, i % 3 ? "#f39c12" : i % 2 ? "#f1c40f" : "#c0392b", 0.22, k.X(COUNTER.u0 + 0.25 + (i % 2) * 0.12), top + 0.06, k.Z(mid + 0.25 + Math.floor(i / 2) * 0.12), 5).scaling.y = 0.5;
    bx("#3b3b3b", 0.02, 0.02, 1.0, 1.25, 1.96, mid + 0.95);
    // the little brass lota of water for the garlands
    cy("#b88a2e", 0.06, 0.085, 0.1, LOTA.u, top, mid + LOTA.dv, 8);
    cy("#b88a2e", 0.07, 0.05, 0.025, LOTA.u, top + 0.1, mid + LOTA.dv, 8);
    for (let i = 0; i < 4; i++) {
      const g = MeshBuilder.CreateTorus("garland", { diameter: 0.26, thickness: 0.06, tessellation: low ? 8 : 12 }, scene);
      g.position = at(1.25, 1.82, mid + 0.55 + i * 0.25);
      g.rotation.set(Math.PI / 2, 0, Math.PI / 2);
      g.scaling.set(1, 1, 1.25);
      g.material = mat(scene, i % 2 ? "#f1c40f" : "#f39c12");
    }
  }
  // ---- the mobile shop: two phones and a repair mat on the glass, a "Recharge" card, a rack of covers by the front
  if (s.id === "mobile") {
    bx("#1b2631", 0.22, 0.004, 0.3, COUNTER.u0 + 0.2, top, mid - 0.25);
    for (let i = 0; i < 2; i++) bx("#17202a", 0.07, 0.01, 0.145, COUNTER.u0 + 0.12 + i * 0.12, top + 0.004, mid - 0.25, { name: "phone" });
    bx("#2e86c1", 0.01, 0.16, 0.24, COUNTER.u1 - 0.05, top + 0.08, mid - 0.7);
    bx("#555", 0.02, 1.0, 0.02, ROOM_D - 0.1, 1.0, c0 + 0.15);
    const cols = ["#17202a", "#e74c3c", "#2e86c1", "#f1c40f", "#8e44ad"];
    for (let i = 0; i < (low ? 3 : 8); i++) bx(cols[i % cols.length], 0.01, 0.15, 0.075, ROOM_D - 0.1, 0.65 + Math.floor(i / 2) * 0.17, c0 + 0.09 + (i % 2) * 0.12);
  }
  // ---- the hardware shop: buckets and a coil of rope hanging at the front, a hand saw on the wall
  if (s.id === "hardware") {
    bx("#555", 0.02, 0.02, 1.2, ROOM_D - 0.08, 2.46, c0 + 0.7);
    for (let i = 0; i < 3; i++) cy(["#2e86c1", "#c0392b", "#27ae60"][i], 0.26, 0.2, 0.24, ROOM_D - 0.1, 2.12, c0 + 0.3 + i * 0.36, 10);
    if (!low) {
      const rope = MeshBuilder.CreateTorus("rope", { diameter: 0.3, thickness: 0.05, tessellation: 10 }, scene);
      rope.position = at(ROOM_D - 0.12, 1.7, c0 + 1.25);
      rope.rotation.z = Math.PI / 2;
      rope.material = mat(scene, "#c9a66b");
    }
  }

  // ---- strips of sachets hanging at the front, over the wall end of the counter
  if (s.id === "kirana" || s.id === "mobile" || s.id === "medical") {
    bx("#555", 0.02, 0.02, 1.25, ROOM_D - 0.06, 2.46, c0 + 0.75);
    const st = atlasPlane(scene, "pouchStrips", 1.2, 0.8, 96, paintStrips(s.id), `strips|${s.id}`);
    st.position = at(ROOM_D - 0.06, 2.04, c0 + 0.75);
    st.rotation.y = yaw;
  }

  // ---- the shrine on the side wall by the flap: a little wooden mandir, the picture, a diya; the switchboard under
  const shv = inner - 0.13;
  bx("#7b4a2a", 0.42, 0.03, 0.26, 0.9, 1.84, shv);
  bx("#b03a2e", 0.34, 0.4, 0.04, 0.9, 1.87, inner - 0.02);
  const pic = atlasPlane(scene, "shrinePic", 0.26, 0.32, 96, paintShrine, "shrine");
  pic.position = at(0.9, 2.07, inner - 0.045);
  pic.rotation.y = s.side < 0 ? Math.PI : 0;
  cy("#b88a2e", 0.06, 0.04, 0.025, 0.8, 1.87, shv, 6);
  cy("#3b3b3b", 0.025, 0.035, 0.05, 1.02, 1.87, shv, 6); // the agarbatti stand
  if (!low) for (let i = 0; i < 5; i++) sphere(scene, i % 2 ? "#f39c12" : "#f1c40f", 0.05, k.X(0.74 + i * 0.08), 2.27 - Math.sin((i / 4) * Math.PI) * 0.06, k.Z(inner - 0.05), 4);
  bx("#f2f3f4", 0.2, 0.13, 0.02, 0.7, 1.39, inner - 0.01); // switchboard
  // a calendar on the back wall by the shrine (every shop has one)
  if (!low) bx("#f9e79f", 0.01, 0.42, 0.3, 0.02, 2.48, inner - 0.45);
  // and the wholesaler's calendar on the other side wall, over the sacks
  const cal = atlasPlane(scene, "calendar", 0.34, 0.5, 96, paintCalendar, "calendar");
  cal.position = at(1.05, 1.95, -inner + 0.012);
  cal.rotation.y = s.side < 0 ? Math.PI : 0;

  // ---- the patla the crates stand on by day (the crates themselves are carried: Bazaar.ts)
  if (s.crates) {
    const co = crateOut(s);
    bx(wood, CRATE.u1 - CRATE.u0, 0.06, CRATE.len + 0.04, co.u, 0, co.v);
  }

  // ---- the toran across the top of the shutter line: mango leaves and marigolds on a string
  if (!low) {
    const leaves: Mesh[] = [];
    const flowers: Mesh[] = [];
    for (let v = -inner + 0.1, i = 0; v < inner - 0.05; v += 0.16, i++) {
      if (i % 2) {
        const l = MeshBuilder.CreateBox("toranLeaf", { width: 0.012, height: 0.15, depth: 0.06 }, scene);
        l.position = at(ROOM_D + 0.2, 2.5, v);
        leaves.push(l);
      } else {
        const f = MeshBuilder.CreateSphere("toranFlower", { diameter: 0.07, segments: 3 }, scene);
        f.position = at(ROOM_D + 0.2, 2.53, v);
        flowers.push(f);
      }
    }
    const lm = Mesh.MergeMeshes(leaves, true);
    if (lm) lm.material = mat(scene, "#3f7f2a");
    const fm = Mesh.MergeMeshes(flowers, true);
    if (fm) fm.material = mat(scene, "#f39c12");
  }
}

/** The narrow house between two shops with its stair door (or a plain wall where the gap has none). */
function buildGap(scene: Scene, side: -1 | 1, z0: number, z1: number, door: number | null, cast: (m: AbstractMesh) => void) {
  const w = z1 - z0;
  const zc = (z0 + z1) / 2;
  cast(box(scene, GAP_COL, 8, 6.2, w, side * 15, 0, zc, { physics: true }));
  box(scene, "#efe8da", 8.3, 0.3, w + 0.1, side * 15, 6.2, zc);
  if (door === null) return;
  const x = side * 11;
  const yaw = side < 0 ? Math.PI / 2 : -Math.PI / 2;
  // the doorway: a dark stair beyond an open grille door, a stone step, a frame; the name board above
  box(scene, "#1b130d", 0.04, 2.15, 1.0, x - side * 0.02, 0, door);
  box(scene, "#5b3a24", 0.08, 2.3, 0.1, x - side * 0.03, 0, door - 0.55);
  box(scene, "#5b3a24", 0.08, 2.3, 0.1, x - side * 0.03, 0, door + 0.55);
  box(scene, "#5b3a24", 0.08, 0.12, 1.2, x - side * 0.03, 2.2, door);
  box(scene, "#b3a796", 0.3, 0.08, 1.2, x - side * 0.15, 0, door);
  sign(scene, ["Upar · ઉપર", "Shanti Niwas"], 1.1, 0.42, new Vector3(x - side * 0.06, 2.65, door), yaw, "#1f618d");
  if (w > 2.4) box(scene, "#4a6b8a", 0.05, 1.0, 0.9, x - side * 0.03, 3.8, door); // a window above
}

/**
 * The market street's eight shops (bazaar.SHOPS), dressed, and the houses with stair doors between them.
 * Call where District built the old shop fronts; returns nothing that moves.
 */
export function buildShopFronts(scene: Scene, low: boolean, cast: (m: AbstractMesh) => void) {
  for (const s of SHOPS) buildShop(scene, s, low, cast);
  // the gaps between neighbouring shops, side by side
  for (const side of [-1, 1] as const) {
    const row = SHOPS.filter((s) => s.side === side).sort((a, b) => b.z - a.z);
    for (let i = 0; i + 1 < row.length; i++) {
      const z1 = row[i].z - row[i].w / 2;
      const z0 = row[i + 1].z + row[i + 1].w / 2;
      if (z1 - z0 < 0.3) continue;
      const door = DOORS.find((d) => d.side === side && d.z > z0 && d.z < z1);
      buildGap(scene, side, z0, z1, door ? door.z : null, cast);
    }
  }
}

/** Spots by the stair doors where a pair of clay pots can stand out of everyone's way (beside the doorway, inside
 *  the gap, against the face). */
export function potSpots(): { x: number; z: number }[] {
  const out: { x: number; z: number }[] = [];
  for (const side of [-1, 1] as const) {
    const row = SHOPS.filter((s) => s.side === side).sort((a, b) => b.z - a.z);
    for (let i = 0; i + 1 < row.length; i++) {
      const z1 = row[i].z - row[i].w / 2;
      const z0 = row[i + 1].z + row[i + 1].w / 2;
      if (z1 - z0 < 0.9) continue;
      const door = DOORS.find((d) => d.side === side && d.z > z0 && d.z < z1);
      const zs = door ? [door.z - 1.1, door.z + 1.1] : [(z0 + z1) / 2];
      for (const z of zs) {
        if (z - 0.42 < z0 || z + 0.42 > z1) continue;
        for (const u of [0.55, 1.3]) out.push({ x: side * (11 - u), z });
      }
    }
  }
  return out;
}
