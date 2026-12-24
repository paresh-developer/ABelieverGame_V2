import { Wind } from "./Wind";
import { Color3, DynamicTexture, Matrix, Mesh, MeshBuilder, Quaternion, Scene, StandardMaterial, Vector3 } from "@babylonjs/core";
import { atlasPlane, collider, rng } from "../core/helpers";
import { INNER, MARKET, OUTER, POI, RING, TEMPLE, WALK_W, inRect } from "./layout";

/** Trunk positions of the trees (filled by District while it builds). */
export const TREE_SPOTS: Vector3[] = [];

const GRASS = { x0: -42, x1: -26 };
const RIVER = { x0: -37.5, x1: -30.5 };

/** Height of the walkable surface at (x, z): sidewalks are kerbed 10 cm, roads 3 cm. */
export function groundY(x: number, z: number) {
  const ax = Math.abs(x);
  const m = Math.max(ax, Math.abs(z));
  const inMarket = z < -OUTER + 0.01 && z > MARKET.zEnd;
  if (inMarket && ax < MARKET.halfW) return 0.03;
  if (inMarket && ax <= MARKET.halfW + WALK_W) return 0.1;
  if (m >= INNER - WALK_W && m <= INNER) return 0.1;
  if (m > INNER && m < OUTER) return 0.03;
  if (m >= OUTER && m <= OUTER + WALK_W) return 0.1;
  if (m < INNER - WALK_W) return x > GRASS.x0 && x < GRASS.x1 ? 0.04 : 0.02;
  return 0;
}

interface Spot {
  x: number;
  z: number;
  /** direction of the kerb (radians), so drifts and litter line up with it */
  yaw: number;
}

type Litter = { mesh: Mesh; i: number; p: Vector3; gone: boolean };

/**
 * The lived-in street: dust drifts along the kerbs, oil stains, fallen leaves (and a few
 * drifting down), packets, bottles, paper cups and kulhad shards, dustbins, road signs and
 * hoardings. Everything is a thin instance (one draw per kind) and the temple compound is
 * kept swept clean. Litter can be picked up and put in a dustbin (Swachhta seva).
 */
export class StreetLife {
  readonly casters: Mesh[] = [];
  readonly bins: Vector3[] = [];
  private litter: Litter[] = [];
  private falling: { p: Vector3; v: number; ph: number; spin: number; yaw: number; tilt: number; floor: number }[] = [];
  private fallMesh: Mesh;
  private fallMat = new Float32Array(0);
  private R = rng(4242);
  private tmpM = new Matrix();
  private tmpQ = new Quaternion();
  private tmpS = new Vector3();

  constructor(
    private scene: Scene,
    low: boolean,
  ) {
    const R = this.R;
    const k = low ? 0.55 : 1; // phones: about half the clutter

    // ---------------------------------------------------------------- where things gather
    const gutters: Spot[] = [];
    const walks: Spot[] = [];
    // ring road: the inner and outer kerbs of all four sides
    for (const side of [0, 1, 2, 3]) {
      for (let t = -RING + 2; t < RING - 2; t += 0.5) {
        for (const [edge, out] of [
          [INNER, 1],
          [OUTER, -1],
        ] as const) {
          const off = edge + out * (0.15 + R() * 0.55);
          const w = (edge === INNER ? INNER - WALK_W : OUTER) + 0.3 + R() * (WALK_W - 0.6);
          const pt = (d: number) => (side === 0 ? { x: t, z: d } : side === 1 ? { x: t, z: -d } : side === 2 ? { x: d, z: t } : { x: -d, z: t });
          const yaw = side < 2 ? Math.PI / 2 : 0;
          gutters.push({ ...pt(off), yaw });
          walks.push({ ...pt(w), yaw });
        }
      }
    }
    // market street kerbs and sidewalks
    for (let z = -OUTER - 3; z > MARKET.zEnd + 2; z -= 0.5) {
      for (const s of [-1, 1]) {
        gutters.push({ x: s * (MARKET.halfW - 0.15 - R() * 0.5), z, yaw: 0 });
        walks.push({ x: s * (MARKET.halfW + 0.3 + R() * (WALK_W - 0.6)), z, yaw: 0 });
      }
    }
    const clean = (x: number, z: number) =>
      inRect(new Vector3(x, 0, z), TEMPLE.compound, 1.5) || (x > RIVER.x0 && x < RIVER.x1 && Math.abs(z) < INNER) || Math.hypot(x - POI.dadiStart.x, z + RING) < 3.2;
    const pick = (list: Spot[]) => {
      for (let n = 0; n < 20; n++) {
        const s = list[Math.floor(R() * list.length)];
        if (!clean(s.x, s.z)) return s;
      }
      return list[0];
    };

    // ---------------------------------------------------------------- dust and stains (soft decals)
    const decal = this.instanced(MeshBuilder.CreateGround("dustDecal", { width: 1, height: 1 }, scene), this.blobMaterial());
    const dustCols = ["#b59c74", "#a88f68", "#c2ab84", "#9c8564"].map((h) => Color3.FromHexString(h));
    const add = (m: Mesh, list: Matrix[], cols: number[], x: number, z: number, y: number, sx: number, sy: number, sz: number, yaw: number, c: Color3, rx = 0, rz = 0) => {
      list.push(Matrix.Compose(new Vector3(sx, sy, sz), Quaternion.FromEulerAngles(rx, yaw, rz), new Vector3(x, y, z)));
      cols.push(c.r, c.g, c.b, 1);
      void m;
    };
    {
      const ms: Matrix[] = [];
      const cs: number[] = [];
      for (let i = 0; i < 150 * k; i++) {
        const s = pick(gutters); // sand drifts hug the kerb
        add(decal, ms, cs, s.x, s.z, groundY(s.x, s.z) + 0.004, 0.7 + R() * 0.9, 1, 2 + R() * 3.5, s.yaw + (R() - 0.5) * 0.15, dustCols[Math.floor(R() * 4)]);
      }
      for (let i = 0; i < 70 * k; i++) {
        const s = pick(walks); // trodden dirt on the footpaths
        add(decal, ms, cs, s.x, s.z, groundY(s.x, s.z) + 0.004, 0.8 + R() * 1.4, 1, 0.8 + R() * 1.6, R() * 6.3, dustCols[Math.floor(R() * 4)].scale(0.95));
      }
      for (let i = 0; i < 60 * k; i++) {
        // oil and tyre stains in the lanes
        const side = Math.floor(R() * 4);
        const t = (R() * 2 - 1) * (RING - 4);
        const d = RING + (R() > 0.5 ? 2.2 : -2.2) + (R() - 0.5) * 0.8;
        const x = side === 0 ? t : side === 1 ? t : side === 2 ? d : -d;
        const z = side === 0 ? d : side === 1 ? -d : t;
        const c = new Color3(0.17, 0.16, 0.17).scale(0.9 + R() * 0.25);
        add(decal, ms, cs, x, z, 0.034, 0.4 + R() * 0.8, 1, 0.5 + R() * 1.2, R() * 6.3, c);
      }
      for (let i = 0; i < 45 * k; i++) {
        // the market street is dustier
        // on the footpaths, or as a darker grime where the road meets the kerb
        const s = R() > 0.5 ? 1 : -1;
        const onWalk = R() > 0.35;
        const x = s * (onWalk ? MARKET.halfW + 0.4 + R() * (WALK_W - 0.8) : MARKET.halfW - 0.5 - R() * 0.9);
        const z = -OUTER - 2 - R() * (-MARKET.zEnd - OUTER - 4);
        const c = dustCols[Math.floor(R() * 4)].scale(onWalk ? 1 : 0.72);
        add(decal, ms, cs, x, z, groundY(x, z) + 0.004, 0.8 + R() * 1.2, 1, 1 + R() * 2.5, onWalk ? R() * 6.3 : (R() - 0.5) * 0.3, c);
      }
      this.commit(decal, ms, cs);
    }

    // ---------------------------------------------------------------- fallen leaves
    const leafShape = () => {
      const m = MeshBuilder.CreateDisc("leaf", { radius: 0.5, tessellation: 6 }, scene);
      m.bakeTransformIntoVertices(Matrix.RotationX(Math.PI / 2));
      return m;
    };
    const leafMat = this.flatMat("leafMat", true);
    const leaves = this.instanced(leafShape(), leafMat);
    const leafCols = ["#c9a33b", "#8a5a2b", "#6b8e23", "#b86b25", "#a67c3d", "#7a6a2a"].map((h) => Color3.FromHexString(h));
    {
      const ms: Matrix[] = [];
      const cs: number[] = [];
      const leaf = (x: number, z: number) => {
        if (clean(x, z)) return;
        const sz = 0.07 + R() * 0.06;
        add(leaves, ms, cs, x, z, groundY(x, z) + 0.006 + R() * 0.004, sz * 0.6, 1, sz, R() * 6.3, leafCols[Math.floor(R() * leafCols.length)], (R() - 0.5) * 0.3, (R() - 0.5) * 0.3);
      };
      for (const t of TREE_SPOTS) {
        for (let i = 0; i < 46 * k; i++) {
          const a = R() * 6.3;
          const r = 0.5 + Math.sqrt(R()) * 4.2;
          leaf(t.x + Math.sin(a) * r, t.z + Math.cos(a) * r);
        }
      }
      for (let i = 0; i < 420 * k; i++) {
        const s = pick(gutters);
        leaf(s.x + (R() - 0.5) * 0.3, s.z + (R() - 0.5) * 0.3);
      }
      for (let i = 0; i < 160 * k; i++) {
        const s = pick(walks);
        leaf(s.x, s.z);
      }
      this.commit(leaves, ms, cs);
    }

    // ---------------------------------------------------------------- litter
    const plastic = this.flatMat("litterMat", false, 0.45);
    const packet = this.instanced(MeshBuilder.CreateBox("packet", { width: 0.16, height: 0.022, depth: 0.11 }, scene), plastic);
    const bottleM = MeshBuilder.CreateCylinder("bottle", { diameter: 0.065, height: 0.22, tessellation: 6 }, scene);
    bottleM.bakeTransformIntoVertices(Matrix.RotationZ(Math.PI / 2).multiply(Matrix.Translation(0, 0.03, 0)));
    const bottle = this.instanced(bottleM, plastic);
    const cupM = MeshBuilder.CreateCylinder("cup", { diameterTop: 0.075, diameterBottom: 0.05, height: 0.085, tessellation: 7 }, scene);
    cupM.bakeTransformIntoVertices(Matrix.RotationZ(Math.PI / 2).multiply(Matrix.Translation(0, 0.032, 0)));
    const cup = this.instanced(cupM, plastic);
    const paper = this.instanced(MeshBuilder.CreateBox("paper", { width: 0.32, height: 0.006, depth: 0.23 }, scene), plastic);
    const packCols = ["#f1c40f", "#e74c3c", "#2e86c1", "#27ae60", "#8e44ad", "#d5d8dc", "#e67e22"].map((h) => Color3.FromHexString(h));
    const bottleCols = ["#d6eaf8", "#a9dfbf", "#f4f6f6", "#7b5e3c", "#aed6f1"].map((h) => Color3.FromHexString(h));
    const lists = new Map<Mesh, { ms: Matrix[]; cs: number[] }>([packet, bottle, cup, paper].map((m) => [m, { ms: [], cs: [] }]));
    const drop = (m: Mesh, x: number, z: number, c: Color3) => {
      if (clean(x, z)) return;
      const L = lists.get(m)!;
      const y = groundY(x, z) + (m === paper ? 0.004 : m === packet ? 0.012 : 0);
      const tilt = m === packet || m === paper ? (R() - 0.5) * 0.25 : 0;
      add(m, L.ms, L.cs, x, z, y, 1, 1, 1, R() * 6.3, c, tilt, tilt);
      this.litter.push({ mesh: m, i: L.ms.length - 1, p: new Vector3(x, y, z), gone: false });
    };
    const scatter = (n: number, list: Spot[]) => {
      for (let i = 0; i < n * k; i++) {
        const s = pick(list);
        const r = R();
        if (r < 0.42) drop(packet, s.x, s.z, packCols[Math.floor(R() * packCols.length)]);
        else if (r < 0.67) drop(bottle, s.x, s.z, bottleCols[Math.floor(R() * bottleCols.length)]);
        else if (r < 0.85) drop(cup, s.x, s.z, R() > 0.4 ? Color3.FromHexString("#f2f3f4") : Color3.FromHexString("#b5562d"));
        else drop(paper, s.x, s.z, Color3.FromHexString(R() > 0.5 ? "#e5e1d6" : "#cfc9b8"));
      }
    };
    scatter(110, gutters);
    scatter(40, walks);
    // kulhad shards and paper cups by the chai stall
    for (let i = 0; i < 16; i++) drop(cup, POI.chai.x + 2.2 + R() * 2.2, POI.chai.z - 2.2 + R() * 4.4, Color3.FromHexString(R() > 0.3 ? "#b5562d" : "#f2f3f4"));
    for (const [m, L] of lists) this.commit(m, L.ms, L.cs);

    // ---------------------------------------------------------------- dustbins (dry + wet), Swachh Ratnapur
    const binSpots: [number, number, number][] = [
      // [x, z, yaw the bins face: towards the road]
      [-6.5, -(INNER - 1.2), Math.PI],
      [6.5, -(INNER - 1.2), Math.PI],
      [-(MARKET.halfW + 0.8), -66, Math.PI / 2],
      [MARKET.halfW + 0.8, -80, -Math.PI / 2],
      [-(MARKET.halfW + 0.8), -90, Math.PI / 2],
      [20, -(OUTER + 0.9), 0],
      [-(INNER - 1.2), -20, -Math.PI / 2],
      [INNER - 1.2, 18, Math.PI / 2],
      [-14, INNER - 1.2, 0],
      [30, OUTER + 0.9, Math.PI],
    ];
    const binBody = MeshBuilder.CreateCylinder("binBody", { diameterTop: 0.52, diameterBottom: 0.42, height: 0.78, tessellation: 10 }, scene);
    binBody.bakeTransformIntoVertices(Matrix.Translation(0, 0.39 + 0.12, 0));
    const bins = this.instanced(binBody, this.flatMat("binMat", false, 0.25));
    const lidM = MeshBuilder.CreateCylinder("binLid", { diameter: 0.56, height: 0.07, tessellation: 10 }, scene);
    lidM.bakeTransformIntoVertices(Matrix.Translation(0, 0.93, 0));
    const lids = this.instanced(lidM, bins.material as StandardMaterial);
    const frameM = MeshBuilder.CreateBox("binFrame", { width: 1.5, height: 0.06, depth: 0.06 }, scene);
    frameM.bakeTransformIntoVertices(Matrix.Translation(0, 0.7, -0.3));
    const frames = this.instanced(frameM, bins.material as StandardMaterial);
    {
      const bm: Matrix[] = [];
      const bc: number[] = [];
      const lm: Matrix[] = [];
      const lc: number[] = [];
      const fm: Matrix[] = [];
      const fc: number[] = [];
      const labels: Mesh[] = [];
      for (const [x, z, yaw] of binSpots) {
        const y = groundY(x, z);
        const right = new Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
        for (const [s, col, lid] of [
          [-1, "#1e8449", "#145a32"],
          [1, "#1f5fa8", "#123c6b"],
        ] as const) {
          const p = new Vector3(x, y, z).addInPlace(right.scale(s * 0.33));
          add(bins, bm, bc, p.x, p.z, y, 1, 1, 1, yaw, Color3.FromHexString(col));
          add(lids, lm, lc, p.x, p.z, y, 1, 1, 1, yaw, Color3.FromHexString(lid));
        }
        add(frames, fm, fc, x, z, y, 1, 1, 1, yaw, Color3.FromHexString("#7f8c8d"));
        this.bins.push(new Vector3(x, y, z));
        collider(scene, 1.4, 1, 0.6, x, y, z, 0, yaw);
        // label plate on the frame: dry | wet, in Hindi and Gujarati
        const lab = atlasPlane(scene, "binLabel", 1.3, 0.26, 64, (c, W, H) => {
          c.fillStyle = "#1e8449";
          c.fillRect(0, 0, W / 2, H);
          c.fillStyle = "#1f5fa8";
          c.fillRect(W / 2, 0, W / 2, H);
          c.fillStyle = "#fff";
          c.textAlign = "center";
          c.textBaseline = "middle";
          c.font = `bold ${Math.floor(H * 0.42)}px "Nirmala UI", "Segoe UI", sans-serif`;
          c.fillText("गीला · ભીનો", W / 4, H * 0.5);
          c.fillText("सूखा · સૂકો", (3 * W) / 4, H * 0.5);
        }, "binLabel");
        lab.position.set(x, y + 1.08, z).addInPlace(new Vector3(Math.sin(yaw), 0, Math.cos(yaw)).scale(-0.31));
        lab.rotation.y = yaw + Math.PI;
        labels.push(lab);
        // a bit of overflow, as always
        for (let i = 0; i < 3; i++) {
          const a = R() * 6.3;
          drop(R() > 0.5 ? packet : cup, x + Math.sin(a) * (0.5 + R() * 0.4), z + Math.cos(a) * (0.5 + R() * 0.4), packCols[Math.floor(R() * packCols.length)]);
        }
      }
      this.commit(bins, bm, bc);
      this.commit(lids, lm, lc);
      this.commit(frames, fm, fc);
      // the overflow litter was added after the litter commit: re-commit those lists
      for (const [m, L] of lists) this.commit(m, L.ms, L.cs);
      this.mergeLabels(labels, "binLabels");
      this.casters.push(bins);
    }

    // ---------------------------------------------------------------- road signs and hoardings
    this.signs();

    // ---------------------------------------------------------------- leaves drifting down
    this.fallMesh = this.instanced(leafShape(), leafMat);
    this.fallMesh.name = "fallingLeaves";
    const n = low ? 6 : 14;
    this.fallMat = new Float32Array(16 * n);
    for (let i = 0; i < n; i++) this.falling.push({ p: new Vector3(0, -10, 0), v: 0, ph: 0, spin: 0, yaw: 0, tilt: 0, floor: 0 });
    const fc: number[] = [];
    for (let i = 0; i < n; i++) {
      const c = leafCols[i % leafCols.length];
      fc.push(c.r, c.g, c.b, 1);
    }
    this.fallMesh.thinInstanceSetBuffer("matrix", this.fallMat, 16, false);
    this.fallMesh.thinInstanceSetBuffer("color", new Float32Array(fc), 4);
    this.fallMesh.alwaysSelectAsActiveMesh = true;
  }

  // ------------------------------------------------------------------ signs
  private signs() {
    const scene = this.scene;
    const R = this.R;
    const poleMat = this.flatMat("poleMat", false, 0.3);
    const poles = this.instanced(MeshBuilder.CreateCylinder("signPole", { diameter: 0.08, height: 1, tessellation: 6 }, scene), poleMat);
    const pm: Matrix[] = [];
    const pc: number[] = [];
    const grey = Color3.FromHexString("#7b8a8b");
    const pole = (x: number, z: number, h: number, d = 1) => {
      pm.push(Matrix.Compose(new Vector3(d, h, d), Quaternion.Identity(), new Vector3(x, groundY(x, z) + h / 2, z)));
      pc.push(grey.r, grey.g, grey.b, 1);
    };
    const planes: Mesh[] = [];
    const board = (lines: [string, number, string][], bg: string, w: number, h: number, x: number, z: number, y: number, yaw: number, border = "#fff") => {
      const texH = Math.max(48, Math.min(256, Math.round((512 * h) / w)));
      const p = atlasPlane(scene, "roadSign", w, h, texH, (c, W, H) => {
        c.fillStyle = bg;
        c.fillRect(0, 0, W, H);
        const b = Math.max(2, Math.round(W / 84));
        c.strokeStyle = border;
        c.lineWidth = b;
        c.strokeRect(b + 1, b + 1, W - 2 * b - 2, H - 2 * b - 2);
        c.textAlign = "center";
        c.textBaseline = "middle";
        let yy = 0;
        const total = lines.reduce((a, l) => a + l[1], 0);
        for (const [txt, size, col] of lines) {
          const lh = (size / total) * (H - 20);
          c.fillStyle = col;
          c.font = `bold ${Math.floor(lh * 0.74)}px "Nirmala UI", "Segoe UI", sans-serif`;
          c.fillText(txt, W / 2, 10 + yy + lh / 2, W - 28);
          yy += lh;
        }
      }, `board|${bg}|${border}|${lines.map((l) => l.join(",")).join("|")}`);
      p.position.set(x, groundY(x, z) + y, z);
      p.rotation.y = yaw;
      planes.push(p);
      return p;
    };
    const W = "#ffffff";
    const Y = "#ffe08a";

    // no-horn signs at both approaches to the mandir: the game really does count honks here
    for (const x of [-9, 9]) {
      const z = -(INNER - 0.6);
      pole(x, z, 2.6);
      board([["🔇 हॉर्न न बजाएं", 3, W], ["No Horn · Mandir Zone", 2, Y]], "#b03a2e", 1.3, 0.75, x, z, 2.25, Math.PI);
    }
    // speed limit near the market mouth and on the north road
    for (const [x, z, yaw] of [
      [MARKET.halfW + 1.2, -(OUTER + 1.4), Math.PI],
      [-20, OUTER + 1.2, 0],
    ] as const) {
      pole(x, z, 2.6);
      board([["30", 4, "#111"], ["km/h · ગતિ મર્યાદા", 2, "#111"]], "#fdfefe", 0.8, 0.95, x, z, 2.1, yaw, "#c0392b");
    }
    // direction signs (green, like highway boards)
    const dirs: [string[], number, number, number][] = [
      [["← Bazaar · બજાર", "Mandir · मंदिर ↑"], 7, -(OUTER + 1.2), Math.PI],
      [["Ratna Ghat · ઘાટ →", "← Bus Stop"], -(INNER - 0.6), -36, -Math.PI / 2],
      [["Mandir Chowk ↓", "Ratnapur Station 3 km ↑"], 36, OUTER + 1.2, 0],
    ];
    for (const [l, x, z, yaw] of dirs) {
      pole(x - 0.8 * Math.cos(yaw), z + 0.8 * Math.sin(yaw), 3.2);
      pole(x + 0.8 * Math.cos(yaw), z - 0.8 * Math.sin(yaw), 3.2);
      board([[l[0], 1, W], [l[1], 1, W]], "#196f3d", 2.0, 0.8, x, z, 2.75, yaw);
    }
    // Swachh Ratnapur reminder by the market
    // (by the kerb: the forecourt behind is the bazaar's walking lanes)
    pole(-(MARKET.halfW + 0.35), -64, 2.4);
    board([["स्वच्छ रत्नपुर", 3, "#1e8449"], ["Keep Ratnapur clean · use the dustbin", 2, "#333"]], "#fdfefe", 1.5, 0.7, -(MARKET.halfW + 0.35), -64, 2.1, Math.PI / 2, "#1e8449");

    // hoardings on tall frames at the ring's corners, facing the road
    const ads: [[string, number, string][], string][] = [
      [[["Navratri Garba Mahotsav", 3, "#fff3c4"], ["નવરાત્રી ગરબા · 9 રાત", 2, "#ffffff"], ["Ratnapur Ground · Pass ₹200", 1.6, "#ffe08a"]], "#8e1b4e"],
      [[["Shree Ganesh Sweets", 3, "#7b241c"], ["since 1962 · શુદ્ધ ઘી", 2, "#4a235a"], ["Kaju Katli · Pedha · Jalebi", 1.6, "#7b241c"]], "#f9e79f"],
      [[["Vidya Coaching Classes", 3, "#ffffff"], ["JEE · NEET · Board 2027", 2, "#f9e79f"], ["Admission open · प्रवेश जारी", 1.6, "#ffffff"]], "#1a5276"],
      [[["Jai Mataji Tiles & Marble", 3, "#212f3d"], ["ટાઇલ્સ · માર્બલ · ગ્રેનાઇટ", 2, "#7e5109"], ["Rajkot Highway", 1.6, "#212f3d"]], "#f0f3f4"],
    ];
    const backMat = this.flatMat("hoardBack", false, 0.1);
    const backs = this.instanced(MeshBuilder.CreateBox("hoardBack", { width: 1, height: 1, depth: 1 }, scene), backMat);
    const bm: Matrix[] = [];
    const bc: number[] = [];
    const dark = Color3.FromHexString("#3b3b3b");
    const corners: [number, number, number][] = [
      // on the outer footpath corners, angled to face the junction
      [OUTER + 1.4, OUTER + 1.4, Math.PI + Math.PI / 4],
      [-(OUTER + 1.4), OUTER + 1.4, Math.PI - Math.PI / 4],
      [OUTER + 1.4, -(OUTER + 1.4), -Math.PI / 4],
      [-(OUTER + 1.4), -(OUTER + 1.4), Math.PI / 4],
    ];
    corners.forEach(([x, z, yaw], i) => {
      const r = new Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
      for (const s of [-1.6, 1.6]) pole(x + r.x * s, z + r.z * s, 7.6, 2.2);
      const f = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
      bm.push(Matrix.Compose(new Vector3(5.8, 2.9, 0.2), Quaternion.FromEulerAngles(0, yaw, 0), new Vector3(x - f.x * 0.12, 6.2, z - f.z * 0.12)));
      bc.push(dark.r, dark.g, dark.b, 1);
      const [lines, bg] = ads[i % ads.length];
      const p = board(lines, bg, 5.6, 2.7, x, z, 6.2, yaw + Math.PI, "#222");
      p.position.y = 6.2;
      void R;
    });
    this.commit(backs, bm, bc);
    this.commit(poles, pm, pc);
    this.casters.push(backs, poles);
    this.mergeLabels(planes, "roadSigns");
  }

  // ------------------------------------------------------------------ litter pickup
  /** Nearest litter still lying around (within maxD of p), or null. */
  nearestLitter(p: Vector3, maxD = 1.4) {
    let best: Litter | null = null;
    let bd = maxD * maxD;
    for (const l of this.litter) {
      if (l.gone) continue;
      const dx = l.p.x - p.x;
      const dz = l.p.z - p.z;
      const d = dx * dx + dz * dz;
      if (d < bd) {
        bd = d;
        best = l;
      }
    }
    return best;
  }

  pickUp(l: { mesh: Mesh; i: number; gone: boolean }) {
    l.gone = true;
    l.mesh.thinInstanceSetMatrixAt(l.i, Matrix.Scaling(0, 0, 0));
  }

  nearestBin(p: Vector3) {
    let best = this.bins[0];
    let bd = Infinity;
    for (const b of this.bins) {
      const d = Vector3.DistanceSquared(b, p);
      if (d < bd) {
        bd = d;
        best = b;
      }
    }
    return best;
  }

  // ------------------------------------------------------------------ falling leaves
  update(dt: number, focus: Vector3) {
    const R = this.R;
    let any = false;
    this.falling.forEach((f, i) => {
      if (f.p.y <= f.floor) {
        // respawn: from a nearby tree's canopy if there is one, else blown in on the wind
        const near = TREE_SPOTS.filter((t) => Math.abs(t.x - focus.x) < 26 && Math.abs(t.z - focus.z) < 26);
        let x: number;
        let z: number;
        let y: number;
        if (near.length && R() < 0.8) {
          const t = near[Math.floor(R() * near.length)];
          const a = R() * 6.3;
          const r = R() * 2;
          x = t.x + Math.sin(a) * r;
          z = t.z + Math.cos(a) * r;
          y = 3 + R() * 2.5;
        } else {
          const a = R() * 6.3;
          const r = 6 + R() * 14;
          x = focus.x + Math.sin(a) * r;
          z = focus.z + Math.cos(a) * r;
          y = 4 + R() * 4;
        }
        f.p.set(x, y + R() * 1.5, z);
        f.v = 0.45 + R() * 0.35;
        f.ph = R() * 6.3;
        f.spin = (R() - 0.5) * 5;
        f.yaw = R() * 6.3;
        f.floor = groundY(x, z) + 0.006;
      }
      f.ph += dt * 2.4;
      f.yaw += f.spin * dt;
      // fall with a side-to-side flutter and a steady breeze from the west
      f.p.y = Math.max(f.floor, f.p.y - f.v * dt * (0.75 + 0.5 * Math.abs(Math.sin(f.ph))));
      const air = f.p.y > f.floor ? 0.3 + Wind.gust * 2.2 : 0;
      f.p.x += (Math.cos(f.ph) * 0.55 + Wind.dirX * air) * dt;
      f.p.z += (Math.sin(f.ph * 0.7) * 0.3 + Wind.dirZ * air) * dt;
      f.tilt = f.p.y > f.floor ? Math.sin(f.ph) * 0.7 : 0;
      Quaternion.FromEulerAnglesToRef(f.tilt, f.yaw, f.tilt * 0.5, this.tmpQ);
      this.tmpS.set(0.07, 1, 0.11);
      Matrix.ComposeToRef(this.tmpS, this.tmpQ, f.p, this.tmpM);
      this.tmpM.copyToArray(this.fallMat, i * 16);
      any = true;
    });
    if (any) this.fallMesh.thinInstanceBufferUpdated("matrix");
  }

  // ------------------------------------------------------------------ helpers
  private instanced(m: Mesh, material: StandardMaterial) {
    m.material = material;
    m.isPickable = false;
    m.receiveShadows = true;
    return m;
  }

  private commit(m: Mesh, ms: Matrix[], cs: number[]) {
    const buf = new Float32Array(ms.length * 16);
    ms.forEach((x, i) => x.copyToArray(buf, i * 16));
    m.thinInstanceSetBuffer("matrix", buf, 16, true);
    m.thinInstanceSetBuffer("color", new Float32Array(cs), 4, true);
    if (!ms.length) m.setEnabled(false);
  }

  private mergeLabels(planes: Mesh[], name: string) {
    // the boards can fall on more than one atlas page (one material each): merge each page's on its
    // own, or a merged mesh shows every board with the first page's picture at its place
    const byMat = new Map<unknown, Mesh[]>();
    for (const p of planes) byMat.set(p.material, [...(byMat.get(p.material) ?? []), p]);
    for (const group of byMat.values()) {
      const merged = Mesh.MergeMeshes(group, true, true);
      if (!merged) continue;
      merged.name = name;
      merged.freezeWorldMatrix();
      merged.isPickable = false;
      merged.receiveShadows = true;
    }
  }

  private flatMat(name: string, twoSided: boolean, spec = 0) {
    const m = new StandardMaterial(name, this.scene);
    m.diffuseColor = Color3.White(); // tinted per instance
    m.specularColor = new Color3(spec, spec, spec);
    m.specularPower = 48;
    m.backFaceCulling = !twoSided;
    return m;
  }

  /** Soft, ragged blob used for dust drifts and stains (64 x 64, tinted per instance). */
  private blobMaterial() {
    const S = 64;
    const tex = new DynamicTexture("dustBlob", { width: S, height: S }, this.scene, true);
    const c = tex.getContext() as unknown as CanvasRenderingContext2D;
    const img = c.createImageData(S, S);
    const R = rng(7);
    const bumps = Array.from({ length: 7 }, () => [R() * 6.3, 0.08 + R() * 0.12, 1 + Math.floor(R() * 4)]);
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const dx = (x + 0.5) / S - 0.5;
        const dy = (y + 0.5) / S - 0.5;
        const a = Math.atan2(dy, dx);
        let edge = 0.42;
        for (const [ph, amp, f] of bumps) edge += Math.sin(a * f + ph) * amp * 0.25;
        const r = Math.hypot(dx, dy) / edge;
        const grain = 0.75 + R() * 0.25;
        const al = Math.max(0, 1 - r) ** 1.4 * grain;
        const o = (y * S + x) * 4;
        img.data[o] = img.data[o + 1] = img.data[o + 2] = 255;
        img.data[o + 3] = Math.round(al * 200);
      }
    }
    c.putImageData(img, 0, 0);
    tex.update();
    tex.hasAlpha = true;
    const m = this.flatMat("dustMat", false);
    m.diffuseTexture = tex;
    m.useAlphaFromDiffuseTexture = true;
    m.zOffset = -2;
    return m;
  }
}
