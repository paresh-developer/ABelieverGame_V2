import { Color3, Mesh, MeshBuilder, Scene, StandardMaterial, TransformNode, Vector3, VertexBuffer, VertexData } from "@babylonjs/core";
import { mat, sign } from "../core/helpers";
import { rigidMerge } from "../core/rigidMerge";

/**
 * Vehicles, original designs in the spirit of everyday Indian traffic: a small hatchback, a
 * compact sedan, a compact SUV and the auto-rickshaw. Pivot at ground centre, facing +Z.
 *
 * Car bodies are lofted shells (cross-sections along the length), coloured per panel: paint with
 * a sky sheen on top, tinted glass greenhouse, black seals and pillars, dark cladding. Details
 * (lights, grille, plates, mirrors, handles, seams, wipers, wheels with rims) are small parts.
 * Everything merges into ONE skinned mesh per vehicle (wheels are bones), so each is one draw.
 */
export interface VehicleModel {
  root: TransformNode;
  /** Wheel pivots: turn rotation.x to roll them. */
  wheels: TransformNode[];
  length: number;
  width: number;
  height: number;
  /** Where the driver sits (pelvis, vehicle-local) and what he holds: a steering wheel
   *  (centre height/forward, tilt back from vertical) or an auto's handlebar. */
  seat?: { x: number; y: number; z: number; grip: "wheel" | "bar"; gy: number; gz: number; tilt: number; radius: number };
}

let vMat: StandardMaterial | null = null;
/** Glossy vertex-colour material shared by every vehicle (paint and glass catch the sun). */
function vehicleMat(scene: Scene) {
  if (vMat && vMat.getScene() === scene) return vMat;
  vMat = new StandardMaterial("vehicleMat", scene);
  vMat.diffuseColor = Color3.White();
  vMat.specularColor = new Color3(0.5, 0.5, 0.5);
  vMat.specularPower = 72;
  return vMat;
}

const C = (h: string) => Color3.FromHexString(h);
const UNDER = C("#141414");
const SEAL = C("#18191b");
const CLAD = C("#2b2c2e");
const GLASS = C("#18222d");

// ------------------------------------------------------------------------------------------ loft

type Kind = "nose" | "hood" | "windshield" | "roof" | "pillar" | "rearglass" | "trunk" | "tail";

interface Sec {
  z: number;
  /** Body half width. */
  hw: number;
  /** Underside height. */
  yb: number;
  /** Beltline (where glass starts). */
  belt: number;
  /** Top of this section (roof, or hood/trunk surface). */
  top: number;
  /** Half width at the roof (tumblehome). */
  rw: number;
  /** Surface type from this section to the next. */
  kind: Kind;
}

const GLASSY: Kind[] = ["windshield", "roof", "pillar", "rearglass"];

function ringOf(s: Sec): [number, number][] {
  const gh = s.top - s.belt > 0.06;
  const r: [number, number][] = [
    [0, s.yb],
    [s.hw - 0.1, s.yb],
    [s.hw, s.yb + 0.12],
    [s.hw, Math.min(s.belt, s.top) - 0.06],
  ];
  if (gh) {
    r.push([s.hw - 0.015, s.belt], [s.rw, s.belt + 0.03], [s.rw - 0.07, s.top - 0.07], [s.rw - 0.2, s.top], [0, s.top + 0.015]);
  } else {
    r.push([s.hw - 0.015, s.top - 0.015], [s.hw - 0.06, s.top], [s.hw - 0.2, s.top + 0.01], [s.hw * 0.5, s.top + 0.02], [0, s.top + 0.02]);
  }
  return r;
}

/** Colour of ring band b (0 = underside … 7 = roof centre) on a panel of this kind. */
function bandColour(kind: Kind, b: number, paint: Color3, clad: boolean): ["paint" | "glass" | "flat", Color3] {
  if (b === 0) return ["flat", UNDER];
  if (b === 1) return clad ? ["flat", CLAD] : ["paint", paint.scale(0.82)];
  if (b === 2) return clad && (kind === "nose" || kind === "tail") ? ["flat", CLAD] : ["paint", paint.scale(0.93)];
  if (b === 3) return ["paint", paint];
  const glassy = GLASSY.includes(kind);
  if (b === 4) return glassy ? ["flat", SEAL] : ["paint", paint];
  if (b === 5) {
    if (kind === "roof" || kind === "windshield" || kind === "rearglass") return ["glass", GLASS];
    if (kind === "pillar") return ["flat", SEAL];
    return ["paint", paint];
  }
  if (kind === "windshield" || kind === "rearglass") return ["glass", GLASS];
  return ["paint", paint];
}

/** Build the lofted body: smooth normals from the shared grid, flat colour per panel. */
function loftBody(scene: Scene, secs: Sec[], paint: Color3, clad: boolean) {
  const rings = secs.map(ringOf);
  const nR = rings[0].length; // 9 per side
  // full ring: right side bottom→top, then left side top→bottom
  const full = (i: number) => {
    const r = rings[i];
    const pts: Vector3[] = r.map(([x, y]) => new Vector3(x, y, secs[i].z));
    for (let k = nR - 2; k >= 0; k--) pts.push(new Vector3(-r[k][0], r[k][1], secs[i].z));
    return pts;
  };
  const grid = secs.map((_, i) => full(i));
  const W = grid[0].length; // 17
  const gp: number[] = [];
  const gi: number[] = [];
  for (const row of grid) for (const p of row) gp.push(p.x, p.y, p.z);
  for (let i = 0; i < secs.length - 1; i++)
    for (let a = 0; a < W - 1; a++) {
      const v00 = i * W + a;
      const v01 = v00 + 1;
      const v10 = v00 + W;
      const v11 = v10 + 1;
      gi.push(v00, v11, v01, v00, v10, v11);
    }
  const gn: number[] = [];
  VertexData.ComputeNormals(gp, gi, gn);

  const P: number[] = [];
  const N: number[] = [];
  const Cc: number[] = [];
  const I: number[] = [];
  const GI: number[] = []; // glass: its own see-through mesh, so the driver shows inside
  const put = (gidx: number, col: Color3, look: "paint" | "glass" | "flat") => {
    const ny = gn[gidx * 3 + 1];
    let c = col;
    if (look === "paint") c = col.scale(0.9 + 0.16 * Math.max(-0.4, ny)); // sky sheen on top, darker sides low down
    if (look === "glass") c = col.add(new Color3(0.1, 0.13, 0.17).scale(Math.max(0, ny)));
    P.push(gp[gidx * 3], gp[gidx * 3 + 1], gp[gidx * 3 + 2]);
    N.push(gn[gidx * 3], gn[gidx * 3 + 1], gn[gidx * 3 + 2]);
    Cc.push(Math.min(1, c.r), Math.min(1, c.g), Math.min(1, c.b), 1);
    return P.length / 3 - 1;
  };
  for (let i = 0; i < secs.length - 1; i++) {
    for (let a = 0; a < W - 1; a++) {
      const band = a < nR - 1 ? a : W - 2 - a;
      const [look, col] = bandColour(secs[i].kind, band, paint, clad);
      const v00 = put(i * W + a, col, look);
      const v01 = put(i * W + a + 1, col, look);
      const v10 = put((i + 1) * W + a, col, look);
      const v11 = put((i + 1) * W + a + 1, col, look);
      (look === "glass" ? GI : I).push(v00, v11, v01, v00, v10, v11);
    }
  }
  // end caps (fans), facing -z at the tail and +z at the nose
  for (const [i, dir] of [
    [0, -1],
    [secs.length - 1, 1],
  ] as const) {
    const row = grid[i];
    const cy = row.reduce((s, p) => s + p.y, 0) / row.length;
    const centre = P.length / 3;
    const capCol = paint.scale(0.88);
    P.push(0, cy, secs[i].z);
    N.push(0, 0, dir);
    Cc.push(capCol.r, capCol.g, capCol.b, 1);
    const first = P.length / 3;
    for (const p of row) {
      P.push(p.x, p.y, p.z);
      N.push(0, 0, dir);
      const c = p.y < secs[i].yb + 0.12 ? UNDER : capCol;
      Cc.push(c.r, c.g, c.b, 1);
    }
    for (let k = 0; k < row.length - 1; k++) {
      if (dir > 0) I.push(centre, first + k + 1, first + k);
      else I.push(centre, first + k, first + k + 1);
    }
  }
  const vd = new VertexData();
  vd.positions = P;
  vd.normals = N;
  vd.colors = Cc;
  vd.uvs = new Array((P.length / 3) * 2).fill(0);
  vd.indices = I;
  const m = new Mesh("carShell", scene);
  vd.applyToMesh(m);
  const gd = new VertexData();
  gd.positions = P;
  gd.normals = N;
  gd.indices = GI;
  if (!GI.length) {
    m.metadata = { keepColours: true };
    return m;
  }
  const glass = new Mesh("carGlass", scene);
  gd.applyToMesh(glass);
  glass.material = glassMat(scene);
  glass.isPickable = false;
  m.metadata = { keepColours: true, glass };
  return m;
}

let gMat: StandardMaterial | null = null;
/** Tinted, glossy, see-through glass shared by every car. */
function glassMat(scene: Scene) {
  if (gMat && gMat.getScene() === scene) return gMat;
  gMat = new StandardMaterial("carGlassMat", scene);
  gMat.diffuseColor = new Color3(0.1, 0.15, 0.2);
  gMat.emissiveColor = new Color3(0.04, 0.06, 0.08); // sky reflected in it
  gMat.specularColor = new Color3(0.9, 0.9, 0.9);
  gMat.specularPower = 96;
  gMat.alpha = 0.8; // tinted: the cabin and the driver read through it, the far side barely
  gMat.backFaceCulling = false;
  return gMat;
}

// ------------------------------------------------------------------------------------------ parts

function part(m: Mesh, root: TransformNode, hex: string, x: number, y: number, z: number, emissive = 0) {
  m.material = mat(m.getScene(), hex, emissive ? { emissive } : {});
  m.position.set(x, y, z);
  m.parent = root;
  return m;
}
const boxP = (scene: Scene, root: TransformNode, hex: string, w: number, h: number, d: number, x: number, y: number, z: number, emissive = 0) =>
  part(MeshBuilder.CreateBox("p", { width: w, height: h, depth: d }, scene), root, hex, x, y, z, emissive);

function paintMesh(m: Mesh, c: Color3) {
  const n = m.getTotalVertices();
  const cols = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) cols.set([c.r, c.g, c.b, 1], i * 4);
  m.setVerticesData(VertexBuffer.ColorKind, cols);
}

/** Tyre + alloy/steel rim + hub as one coloured mesh, centred on its axle (a mover for rigidMerge). */
function wheel(scene: Scene, root: TransformNode, x: number, z: number, r: number, w: number, rimHex = "#b9bdc1", tess = 16) {
  const tyre = MeshBuilder.CreateCylinder("tyre", { diameter: r * 2, height: w, tessellation: tess }, scene);
  paintMesh(tyre, C("#1b1b1c"));
  const rim = MeshBuilder.CreateCylinder("rim", { diameter: r * 1.25, height: w + 0.012, tessellation: tess }, scene);
  paintMesh(rim, C(rimHex));
  const hub = MeshBuilder.CreateCylinder("hub", { diameter: r * 0.42, height: w + 0.03, tessellation: 8 }, scene);
  paintMesh(hub, C("#5d6166"));
  const parts = [tyre, rim, hub];
  // spokes read as dark slots on the rim face
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2;
    const s = MeshBuilder.CreateBox("slot", { width: w + 0.02, height: r * 0.16, depth: r * 0.34 }, scene);
    s.position.set(0, Math.cos(a) * r * 0.42, Math.sin(a) * r * 0.42);
    s.rotation.x = -a;
    paintMesh(s, C("#2d3034"));
    parts.push(s);
  }
  for (const p of [tyre, rim, hub]) p.rotation.z = Math.PI / 2;
  // slots were placed in the y-z plane, which is already the wheel face
  const m = Mesh.MergeMeshes(parts, true, true)!;
  m.name = "wheel";
  m.metadata = { keepColours: true };
  m.position.set(x, r, z);
  m.parent = root;
  return m;
}

/** A dark wheel-arch liner on the body side, so the wheel sits in a visible dark opening. */
function arch(scene: Scene, root: TransformNode, x: number, z: number, r: number) {
  const a = MeshBuilder.CreateCylinder("arch", { diameter: r * 2.5, height: 0.01, tessellation: 16 }, scene);
  a.rotation.z = Math.PI / 2;
  return part(a, root, "#0e0e0e", x, r, z);
}

// ------------------------------------------------------------------------------------------ cars

interface CarDesign {
  secs: Sec[];
  wheelZ: [number, number];
  wheelR: number;
  track: number;
  clad: boolean;
  rails?: boolean;
  length: number;
  width: number;
  height: number;
}

function hatchSecs(): Sec[] {
  // rear → front
  return [
    { z: -1.85, hw: 0.78, yb: 0.3, belt: 0.86, top: 0.86, rw: 0.6, kind: "tail" },
    { z: -1.8, hw: 0.82, yb: 0.28, belt: 0.95, top: 1.0, rw: 0.62, kind: "rearglass" },
    { z: -1.58, hw: 0.84, yb: 0.27, belt: 0.95, top: 1.44, rw: 0.66, kind: "roof" },
    { z: -0.62, hw: 0.84, yb: 0.27, belt: 0.95, top: 1.5, rw: 0.68, kind: "pillar" },
    { z: -0.52, hw: 0.84, yb: 0.27, belt: 0.95, top: 1.5, rw: 0.68, kind: "roof" },
    { z: 0.12, hw: 0.84, yb: 0.27, belt: 0.94, top: 1.48, rw: 0.67, kind: "windshield" },
    { z: 0.95, hw: 0.84, yb: 0.27, belt: 0.92, top: 0.92, rw: 0.66, kind: "hood" },
    { z: 1.6, hw: 0.82, yb: 0.28, belt: 0.82, top: 0.82, rw: 0.6, kind: "nose" },
    { z: 1.82, hw: 0.76, yb: 0.3, belt: 0.7, top: 0.7, rw: 0.55, kind: "nose" },
    { z: 1.87, hw: 0.7, yb: 0.32, belt: 0.6, top: 0.6, rw: 0.5, kind: "nose" },
  ];
}

function sedanSecs(): Sec[] {
  return [
    { z: -2.15, hw: 0.78, yb: 0.32, belt: 0.86, top: 0.86, rw: 0.6, kind: "tail" },
    { z: -2.08, hw: 0.82, yb: 0.3, belt: 0.92, top: 0.92, rw: 0.6, kind: "trunk" },
    { z: -1.55, hw: 0.84, yb: 0.28, belt: 0.95, top: 0.97, rw: 0.62, kind: "rearglass" },
    { z: -0.95, hw: 0.85, yb: 0.28, belt: 0.96, top: 1.42, rw: 0.67, kind: "roof" },
    { z: -0.15, hw: 0.85, yb: 0.28, belt: 0.96, top: 1.45, rw: 0.68, kind: "pillar" },
    { z: -0.05, hw: 0.85, yb: 0.28, belt: 0.96, top: 1.45, rw: 0.68, kind: "roof" },
    { z: 0.45, hw: 0.85, yb: 0.28, belt: 0.95, top: 1.43, rw: 0.67, kind: "windshield" },
    { z: 1.3, hw: 0.85, yb: 0.28, belt: 0.92, top: 0.92, rw: 0.65, kind: "hood" },
    { z: 1.95, hw: 0.82, yb: 0.3, belt: 0.8, top: 0.8, rw: 0.6, kind: "nose" },
    { z: 2.13, hw: 0.75, yb: 0.32, belt: 0.68, top: 0.68, rw: 0.55, kind: "nose" },
    { z: 2.18, hw: 0.68, yb: 0.34, belt: 0.58, top: 0.58, rw: 0.5, kind: "nose" },
  ];
}

function suvSecs(): Sec[] {
  return [
    { z: -1.98, hw: 0.82, yb: 0.38, belt: 1.02, top: 1.02, rw: 0.66, kind: "tail" },
    { z: -1.93, hw: 0.86, yb: 0.36, belt: 1.08, top: 1.2, rw: 0.7, kind: "rearglass" },
    { z: -1.8, hw: 0.88, yb: 0.35, belt: 1.08, top: 1.66, rw: 0.74, kind: "roof" },
    { z: -0.6, hw: 0.88, yb: 0.35, belt: 1.08, top: 1.7, rw: 0.75, kind: "pillar" },
    { z: -0.48, hw: 0.88, yb: 0.35, belt: 1.08, top: 1.7, rw: 0.75, kind: "roof" },
    { z: 0.38, hw: 0.88, yb: 0.35, belt: 1.07, top: 1.68, rw: 0.74, kind: "windshield" },
    { z: 1.05, hw: 0.88, yb: 0.35, belt: 1.06, top: 1.06, rw: 0.72, kind: "hood" },
    { z: 1.82, hw: 0.86, yb: 0.36, belt: 1.0, top: 1.0, rw: 0.68, kind: "nose" },
    { z: 1.97, hw: 0.82, yb: 0.38, belt: 0.86, top: 0.86, rw: 0.62, kind: "nose" },
    { z: 2.0, hw: 0.76, yb: 0.4, belt: 0.72, top: 0.72, rw: 0.58, kind: "nose" },
  ];
}

const DESIGNS = {
  hatchback: (): CarDesign => ({ secs: hatchSecs(), wheelZ: [-1.2, 1.2], wheelR: 0.3, track: 0.73, clad: false, length: 3.75, width: 1.7, height: 1.52 }),
  sedan: (): CarDesign => ({ secs: sedanSecs(), wheelZ: [-1.35, 1.32], wheelR: 0.31, track: 0.74, clad: false, length: 4.35, width: 1.72, height: 1.47 }),
  suv: (): CarDesign => ({ secs: suvSecs(), wheelZ: [-1.28, 1.3], wheelR: 0.35, track: 0.76, clad: true, rails: true, length: 4.0, width: 1.78, height: 1.75 }),
};
export type CarBody = keyof typeof DESIGNS;

export function car(scene: Scene, body: CarBody, colour: string, name = "car"): VehicleModel {
  const d = DESIGNS[body]();
  const root = new TransformNode(name, scene);
  const paint = C(colour);
  const shell = loftBody(scene, d.secs, paint, d.clad);
  shell.parent = root;
  const front = d.secs[d.secs.length - 1];
  const back = d.secs[0];
  const zf = front.z;
  const zb = back.z;
  const nose = d.secs[d.secs.length - 3];
  const hw = Math.max(...d.secs.map((s) => s.hw));

  // ---- front: grille, lamps, bumper lip, plate
  const gy = front.top - 0.07; // grille just under the bonnet edge
  boxP(scene, root, "#121314", front.hw * 1.15, 0.1, 0.06, 0, gy, zf - 0.01);
  boxP(scene, root, "#3a3d40", front.hw * 1.1, 0.015, 0.07, 0, gy + 0.03, zf);
  boxP(scene, root, "#1a1a1a", front.hw * 1.7, 0.09, 0.1, 0, front.yb + 0.02, zf - 0.02);
  for (const s of [-1, 1]) {
    // swept headlamp: chrome-backed lens + LED strip
    const hl = boxP(scene, root, "#aeb9c1", 0.36, 0.09, 0.3, s * (nose.hw - 0.22), nose.top - 0.06, zf - 0.2);
    hl.rotation.y = s * 0.42;
    const drl = boxP(scene, root, "#fffbe8", 0.24, 0.02, 0.3, s * (nose.hw - 0.22), nose.top - 0.1, zf - 0.19, 0.9);
    drl.rotation.y = s * 0.42;
    // fog lamp
    boxP(scene, root, "#d6d9db", 0.1, 0.06, 0.04, s * (front.hw - 0.12), front.yb + 0.1, zf - 0.02);
  }
  boxP(scene, root, "#f3f3ef", 0.5, 0.12, 0.02, 0, front.yb + 0.13, zf + 0.04);
  for (let k = 0; k < 4; k++) boxP(scene, root, "#2a2a2a", 0.07, 0.05, 0.01, -0.17 + k * 0.11, front.yb + 0.13, zf + 0.055);

  // ---- rear: wrap-around tail lamps, plate, bumper, reflectors, exhaust
  const ty = back.top - 0.12;
  for (const s of [-1, 1]) {
    const tl = boxP(scene, root, "#b0151a", 0.3, 0.16, 0.12, s * (back.hw - 0.16), ty, zb + 0.03, 0.35);
    tl.rotation.y = -s * 0.3;
    boxP(scene, root, "#f0f0f0", 0.08, 0.05, 0.02, s * (back.hw - 0.1), ty - 0.03, zb - 0.02);
    boxP(scene, root, "#8c0d10", 0.07, 0.04, 0.02, s * (back.hw - 0.08), back.yb + 0.08, zb - 0.02, 0.2);
  }
  boxP(scene, root, "#f3f3ef", 0.5, 0.12, 0.02, 0, back.yb + 0.28, zb - 0.02);
  for (let k = 0; k < 4; k++) boxP(scene, root, "#2a2a2a", 0.07, 0.05, 0.01, -0.17 + k * 0.11, back.yb + 0.28, zb - 0.035);
  boxP(scene, root, "#1a1a1a", back.hw * 1.8, 0.1, 0.1, 0, back.yb + 0.02, zb + 0.02);
  const ex = part(MeshBuilder.CreateCylinder("exhaust", { diameter: 0.07, height: 0.18, tessellation: 6 }, scene), root, "#6b6f73", back.hw - 0.3, back.yb - 0.04, zb + 0.05);
  ex.rotation.x = Math.PI / 2;

  // ---- sides: mirrors, handles, door seams, wheel arches
  const ws = d.secs.find((s) => s.kind === "windshield")!;
  const cowlZ = d.secs[d.secs.indexOf(ws) + 1].z;
  // tyres flush with the body side, the arch liner just behind them
  d.track = hw - 0.09;
  const pillar = d.secs.find((s) => s.kind === "pillar")!;
  for (const s of [-1, 1]) {
    const mz = cowlZ - 0.22;
    boxP(scene, root, "#1b1b1b", 0.14, 0.05, 0.06, s * (hw + 0.04), ws.belt + 0.04, mz);
    boxP(scene, root, colour, 0.08, 0.13, 0.19, s * (hw + 0.12), ws.belt + 0.1, mz);
    boxP(scene, root, "#9fa6ad", 0.01, 0.1, 0.15, s * (hw + 0.165), ws.belt + 0.1, mz - 0.01);
    for (const hz of [pillar.z + 0.35, pillar.z - 0.55]) boxP(scene, root, "#2b2b2b", 0.02, 0.035, 0.16, s * (hw + 0.005), pillar.belt - 0.12, hz);
    // door shut-lines
    for (const sz of [cowlZ - 0.05, pillar.z + 0.05, pillar.z - 0.85]) boxP(scene, root, "#1f1f1f", 0.012, pillar.belt - pillar.yb - 0.12, 0.012, s * (hw + 0.002), pillar.yb + 0.08 + (pillar.belt - pillar.yb - 0.12) / 2, sz);
    for (const wz of d.wheelZ) arch(scene, root, s * (hw - 0.002), wz, d.wheelR);
  }
  // wipers
  for (const x of [-0.25, 0.3]) {
    const wp = boxP(scene, root, "#111", 0.5, 0.015, 0.02, x, ws.belt + 0.02, cowlZ - 0.05);
    wp.rotation.z = 0.15;
  }
  // ---- cabin: without it the glass showed an empty shell (and the road through the far door).
  // Dark door linings and floor up to the beltline, front seats, a rear bench and the dashboard;
  // all merged into the body, so it costs no draw calls.
  {
    const firstRoof = d.secs.find((s) => s.kind === "roof")!;
    const belt = ws.belt;
    const yb = ws.yb;
    const inW = Math.min(...d.secs.filter((s) => GLASSY.includes(s.kind)).map((s) => s.hw)) - 0.05;
    const z0 = firstRoof.z - 0.08;
    const z1 = cowlZ - 0.05;
    boxP(scene, root, "#26211e", inW * 2, belt - yb - 0.1, z1 - z0, 0, (yb + 0.06 + belt - 0.04) / 2, (z0 + z1) / 2);
    const seatCol = "#4a3f37";
    const seatZ = ws.z - 0.22; // where the driver sits (see `seat` below)
    for (const sx of [-0.36, 0.36]) {
      const back = boxP(scene, root, seatCol, 0.48, 0.5, 0.1, sx, belt + 0.18, seatZ - 0.36);
      back.rotation.x = -0.14;
      boxP(scene, root, seatCol, 0.26, 0.15, 0.08, sx, belt + 0.52, seatZ - 0.42);
    }
    const rearZ = firstRoof.z + 0.2;
    const rearHalf = Math.min(firstRoof.rw - 0.06, inW - 0.04);
    const bench = boxP(scene, root, seatCol, rearHalf * 2, 0.46, 0.12, 0, belt + 0.16, rearZ);
    bench.rotation.x = -0.12;
    for (const sx of [-0.38, 0.38]) boxP(scene, root, seatCol, 0.24, 0.14, 0.08, sx, belt + 0.46, rearZ - 0.05);
    // dashboard under the windscreen, with the instrument hood on the driver's (right) side
    boxP(scene, root, "#1c1c1d", inW * 2, 0.16, 0.34, 0, belt + 0.02, ws.z + 0.36);
    boxP(scene, root, "#121213", 0.34, 0.07, 0.14, 0.36, belt + 0.12, ws.z + 0.26);
  }

  // roof: antenna, rails on the SUV
  const roof = d.secs.filter((s) => s.kind === "roof" || s.kind === "pillar");
  const roofTop = Math.max(...roof.map((s) => s.top));
  boxP(scene, root, "#111", 0.04, 0.06, 0.1, 0, roofTop + 0.03, roof[0].z + 0.15);
  if (d.rails) for (const s of [-1, 1]) boxP(scene, root, "#202124", 0.04, 0.05, Math.abs(ws.z - roof[0].z) - 0.1, s * (roof[0].rw - 0.12), roofTop + 0.02, (ws.z + roof[0].z) / 2);

  const wheels = [
    wheel(scene, root, -d.track, d.wheelZ[1], d.wheelR, 0.2),
    wheel(scene, root, d.track, d.wheelZ[1], d.wheelR, 0.2),
    wheel(scene, root, -d.track, d.wheelZ[0], d.wheelR, 0.2),
    wheel(scene, root, d.track, d.wheelZ[0], d.wheelR, 0.2),
  ];
  // the glass is its own see-through mesh, kept out of the merge. Take it from the shell BEFORE the
  // merge: merging disposes the shell, which wipes its metadata, and the glass was then left behind
  // at the world origin (no windows on any car; stray glass in the mandir courtyard).
  const glass = (shell.metadata as { glass?: Mesh })?.glass;
  if (glass) glass.parent = root;
  const merged = rigidMerge(scene, root, wheels, glass ? [glass] : []);
  merged.mesh.material = vehicleMat(scene);
  // right-hand drive: the driver sits on the right, a little behind the windscreen's foot
  const wsSec = d.secs.find((x) => x.kind === "windshield")!;
  const floor = wsSec.yb + 0.24;
  const seat = { x: 0.36, y: floor + 0.06, z: wsSec.z - 0.22, grip: "wheel" as const, gy: floor + 0.42, gz: wsSec.z + 0.3, tilt: 0.45, radius: 0.18 };
  return { root, wheels: merged.pivots, length: d.length, width: d.width, height: d.height, seat };
}

/** Kept for older call sites. */
export function hatchback(scene: Scene, colour: string, name = "car"): VehicleModel {
  return car(scene, "hatchback", colour, name);
}

// ------------------------------------------------------------------------------------------ auto-rickshaw

/** Auto-rickshaw: green CNG tub, yellow canvas hood, open sides, one front wheel. */
export function autoRickshaw(scene: Scene, name = "auto"): VehicleModel {
  const root = new TransformNode(name, scene);
  const green = "#1e7a3c";
  const yellow = "#f1c40f";
  // lower tub (lofted, so it has the rounded, pressed-steel look)
  const tub = loftBody(
    scene,
    [
      { z: -1.32, hw: 0.62, yb: 0.32, belt: 0.86, top: 0.86, rw: 0.5, kind: "tail" },
      { z: -1.2, hw: 0.68, yb: 0.3, belt: 0.92, top: 0.92, rw: 0.5, kind: "trunk" },
      { z: 0.45, hw: 0.66, yb: 0.3, belt: 0.82, top: 0.82, rw: 0.5, kind: "hood" },
      { z: 0.8, hw: 0.5, yb: 0.32, belt: 0.92, top: 0.92, rw: 0.4, kind: "hood" },
      { z: 1.2, hw: 0.32, yb: 0.38, belt: 1.02, top: 1.02, rw: 0.28, kind: "nose" },
      { z: 1.36, hw: 0.2, yb: 0.45, belt: 0.95, top: 0.95, rw: 0.18, kind: "nose" },
    ],
    C(green),
    false,
  );
  tub.parent = root;
  // front cowl rising to the windscreen, with the single headlamp
  const cowl = part(MeshBuilder.CreateCylinder("cowl", { diameterTop: 0.5, diameterBottom: 0.78, height: 0.62, tessellation: 10 }, scene), root, green, 0, 1.25, 0.98);
  cowl.rotation.x = -0.32;
  boxP(scene, root, "#e8edf0", 0.2, 0.2, 0.08, 0, 1.12, 1.2);
  boxP(scene, root, "#fffbe8", 0.15, 0.15, 0.02, 0, 1.12, 1.245, 0.9);
  for (const s of [-1, 1]) boxP(scene, root, "#f39c12", 0.07, 0.05, 0.03, s * 0.25, 1.05, 1.18, 0.5);
  // windscreen + frame
  const ws = boxP(scene, root, "#24313d", 1.08, 0.62, 0.02, 0, 1.6, 0.78);
  ws.rotation.x = -0.18;
  boxP(scene, root, "#111", 1.14, 0.04, 0.05, 0, 1.92, 0.74);
  // canvas hood: rounded roof shell over the cabin
  const hood = MeshBuilder.CreateCylinder("hood", { diameter: 1.48, height: 2.05, tessellation: 18, arc: 0.5, enclose: false, sideOrientation: Mesh.DOUBLESIDE }, scene);
  hood.rotation.set(Math.PI / 2, 0, Math.PI / 2);
  hood.bakeCurrentTransformIntoVertices();
  hood.rotation.set(0, 0, 0);
  hood.scaling.set(1, 0.32, 1);
  part(hood, root, "#1b1b1b", 0, 1.9, -0.28);
  // yellow band and rear panel of the hood
  boxP(scene, root, yellow, 1.5, 0.16, 2.06, 0, 1.86, -0.28);
  boxP(scene, root, yellow, 1.4, 0.9, 0.06, 0, 1.4, -1.3);
  boxP(scene, root, "#24313d", 0.6, 0.22, 0.02, 0, 1.6, -1.34);
  boxP(scene, root, "#111", 1.44, 0.04, 0.08, 0, 0.95, -1.3);
  // pillars and grab rails (open sides)
  for (const s of [-1, 1]) {
    boxP(scene, root, "#202020", 0.04, 1.0, 0.04, s * 0.66, 1.33, 0.7);
    boxP(scene, root, "#202020", 0.04, 1.0, 0.04, s * 0.68, 1.33, -1.25);
    boxP(scene, root, "#c9ccce", 0.025, 0.025, 1.0, s * 0.66, 1.25, -0.55);
    // rolled side curtain
    const roll = part(MeshBuilder.CreateCylinder("roll", { diameter: 0.1, height: 1.6, tessellation: 6 }, scene), root, "#2b2b2b", s * 0.72, 1.74, -0.3);
    roll.rotation.x = Math.PI / 2;
    // mudguard over rear wheel
    boxP(scene, root, green, 0.24, 0.05, 0.62, s * 0.6, 0.62, -0.85);
  }
  // seats: driver's saddle and the rear bench
  boxP(scene, root, "#3b2a1e", 0.42, 0.12, 0.42, 0, 1.0, 0.25);
  boxP(scene, root, "#3b2a1e", 1.22, 0.14, 0.5, 0, 0.98, -0.85);
  boxP(scene, root, "#3b2a1e", 1.22, 0.5, 0.1, 0, 1.25, -1.12);
  // handlebar
  boxP(scene, root, "#222", 0.6, 0.04, 0.04, 0, 1.2, 0.68);
  // front fork + mudguard
  boxP(scene, root, "#222", 0.06, 0.6, 0.06, 0, 0.6, 1.25);
  boxP(scene, root, green, 0.22, 0.05, 0.4, 0, 0.6, 1.26);
  // commercial (yellow) number plates
  boxP(scene, root, "#f4d03f", 0.36, 0.14, 0.02, 0, 0.62, -1.34);
  for (let k = 0; k < 3; k++) boxP(scene, root, "#222", 0.07, 0.06, 0.01, -0.09 + k * 0.09, 0.62, -1.355);
  for (const s of [-1, 1]) boxP(scene, root, "#b0151a", 0.12, 0.08, 0.03, s * 0.5, 0.8, -1.34, 0.35);

  const wheels = [wheel(scene, root, 0, 1.25, 0.25, 0.16, "#9aa0a6", 12), wheel(scene, root, -0.6, -0.85, 0.25, 0.16, "#9aa0a6", 12), wheel(scene, root, 0.6, -0.85, 0.25, 0.16, "#9aa0a6", 12)];
  const merged = rigidMerge(scene, root, wheels);
  merged.mesh.material = vehicleMat(scene);
  return { root, wheels: merged.pivots, length: 2.75, width: 1.42, height: 2.1, seat: { x: 0, y: 1.1, z: 0.2, grip: "bar", gy: 1.2, gz: 0.68, tilt: 0, radius: 0.27 } };
}

/**
 * The school bus: a long yellow bus with a brown band, a row of windows with bars, a big
 * windscreen, "SCHOOL BUS / સ્કૂલ બસ" boards front and back. Body is one merged draw; the
 * lettered boards share the sign atlas.
 */
/** How a bus is painted and lettered (the body is the same for all). */
interface BusLivery {
  /** Main paint (lower panels, pillars, roof, back wall). */
  body: string;
  /** The band under the windows. */
  band: string;
  /** Number plate colour (yellow: commercial). */
  plate: string;
  /** Lettered boards: front (above the windscreen), back, and the two sides. */
  front: [string, string];
  back: [string, string];
  side: [string, string];
  board: string;
  ink: string;
  length?: number;
}

export function schoolBus(scene: Scene, name = "schoolBus"): VehicleModel {
  return busModel(scene, name, {
    body: "#f1b40f",
    band: "#6e3b17",
    plate: "#f4d03f",
    front: ["SCHOOL BUS", "સ્કૂલ બસ · स्कूल बस"],
    back: ["SCHOOL BUS", "Ratnapur Vidyalaya"],
    side: ["RATNAPUR VIDYALAYA", "રત્નપુર વિદ્યાલય"],
    board: "#f1b40f",
    ink: "#3b1f0b",
  });
}

/**
 * The State Transport (S.T.) bus: the long red-and-cream intercity bus that stops at the bus stand
 * on its way to Ahmedabad, its destination on the board above the windscreen in Gujarati.
 */
export function stBus(scene: Scene, name = "stBus"): VehicleModel {
  return busModel(scene, name, {
    body: "#b3261e",
    band: "#efe6cf",
    plate: "#f4d03f",
    front: ["અમદાવાદ", "AHMEDABAD · अहमदाबाद"],
    back: ["S.T. · એસ.ટી.", "GJ-RT · Ratnapur Depot"],
    side: ["RATNAPUR – AHMEDABAD", "રત્નપુર – અમદાવાદ · एक्सप्रेस"],
    board: "#1b1b1b",
    ink: "#ffd54f",
    length: 10,
  });
}

function busModel(scene: Scene, name: string, liv: BusLivery): VehicleModel {
  const root = new TransformNode(name, scene);
  const Y = liv.body;
  const BR = liv.band;
  const L = liv.length ?? 8.4;
  const W = 2.3;
  const hl = L / 2;
  const hw = W / 2;
  // boxP places a box by its CENTRE. Layers, bottom to top: lower panel 0.38-1.37 (clear of the
  // road, so the wheels show below it), brown band 1.37-1.53, window band 1.53-2.45, roof 2.45-2.6.
  boxP(scene, root, Y, W, 0.99, L, 0, 0.875, 0);
  boxP(scene, root, BR, W + 0.02, 0.16, L + 0.02, 0, 1.45, 0);
  boxP(scene, root, Y, W, 0.15, L, 0, 2.525, 0);
  boxP(scene, root, Y, W - 0.12, 0.12, L - 0.2, 0, 2.66, 0); // roof crown
  boxP(scene, root, "#d9d9d4", 0.9, 0.12, 1.4, 0, 2.76, -0.8); // roof hatch
  // windows: dark glass with yellow pillars and bars, filling the band right up to the roof
  for (const s of [-1, 1]) {
    boxP(scene, root, "#1d2833", 0.02, 0.92, L - 0.2, s * (hw + 0.005), 1.99, 0);
    const pillars = Math.round(L) + 1;
    for (let k = 0; k < pillars; k++) boxP(scene, root, Y, 0.05, 0.92, 0.12, s * (hw + 0.02), 1.99, -hl + 0.2 + k * ((L - 0.4) / (pillars - 1)));
    for (const y of [1.8, 2.15]) boxP(scene, root, "#9aa0a6", 0.03, 0.025, L - 0.4, s * (hw + 0.03), y, 0);
    // front corner pillars, so the windscreen meets the side glass with no gap
    boxP(scene, root, Y, 0.14, 0.92, 0.12, s * (hw - 0.07), 1.99, hl - 0.06);
  }
  // wheels stand a little proud of the body sides, each in a dark arch
  const wx = hw - 0.1;
  const wz = [hl - 1.5, -hl + 1.8];
  for (const s of [-1, 1]) for (const z of wz) arch(scene, root, s * (hw + 0.006), z, 0.48);
  // front: windscreen, wiper, grille, lamps, bumper; door on the left (kerb) side
  boxP(scene, root, "#1d2833", W - 0.26, 0.9, 0.02, 0, 1.99, hl + 0.005);
  boxP(scene, root, "#111", W - 0.3, 0.04, 0.05, 0, 1.58, hl + 0.02);
  boxP(scene, root, "#2b2b2b", 1.0, 0.35, 0.03, 0, 0.75, hl + 0.01);
  for (const s of [-1, 1]) boxP(scene, root, "#fffbe8", 0.26, 0.18, 0.03, s * 0.8, 0.78, hl + 0.015, 0.9);
  boxP(scene, root, "#1b1b1b", W + 0.06, 0.2, 0.14, 0, 0.32, hl + 0.06);
  boxP(scene, root, "#1d2833", 0.02, 1.95, 0.8, -(hw + 0.006), 1.42, hl - 0.75); // door
  // back: yellow back wall with its window, lamps, bumper, plate
  boxP(scene, root, Y, W, 0.92, 0.04, 0, 1.99, -hl + 0.02);
  boxP(scene, root, "#1d2833", W - 0.5, 0.7, 0.02, 0, 1.97, -hl - 0.005);
  for (const s of [-1, 1]) boxP(scene, root, "#b0151a", 0.18, 0.28, 0.03, s * 0.92, 0.85, -hl - 0.01, 0.4);
  boxP(scene, root, "#1b1b1b", W + 0.06, 0.2, 0.14, 0, 0.32, -hl - 0.06);
  boxP(scene, root, liv.plate, 0.5, 0.16, 0.02, 0, 0.6, -hl - 0.02); // yellow commercial plate
  for (const s of [-1, 1]) boxP(scene, root, "#1b1b1b", 0.05, 0.4, 0.2, s * (hw + 0.1), 2.0, hl - 0.1); // mirrors
  const wheels = [
    wheel(scene, root, -wx, wz[0], 0.48, 0.3, "#c9ccce", 14),
    wheel(scene, root, wx, wz[0], 0.48, 0.3, "#c9ccce", 14),
    wheel(scene, root, -wx, wz[1], 0.48, 0.3, "#c9ccce", 14),
    wheel(scene, root, wx, wz[1], 0.48, 0.3, "#c9ccce", 14),
  ];
  const merged = rigidMerge(scene, root, wheels);
  merged.mesh.material = vehicleMat(scene);
  // the lettered boards (one merged mesh on the sign atlas)
  const boards = [
    // the front board stands on the roof, above the windscreen
    sign(scene, liv.front, 1.6, 0.42, new Vector3(0, 2.83, hl - 0.04), Math.PI, liv.board, liv.ink),
    sign(scene, liv.back, 1.6, 0.42, new Vector3(0, 1.2, -hl - 0.03), 0, liv.board, liv.ink),
    sign(scene, liv.side, 3.4, 0.36, new Vector3(-(hw + 0.03), 1.12, 0), Math.PI / 2, liv.board, liv.ink),
    sign(scene, liv.side, 3.4, 0.36, new Vector3(hw + 0.03, 1.12, 0), -Math.PI / 2, liv.board, liv.ink),
  ];
  const sameMat = boards.every((b) => b.material === boards[0].material);
  const lettering = sameMat ? Mesh.MergeMeshes(boards, true, true) : null;
  for (const b of lettering ? [lettering] : boards) {
    b.parent = root;
    b.isPickable = false;
  }
  return { root, wheels: merged.pivots, length: L, width: W, height: 3.05, seat: { x: 0.62, y: 1.0, z: hl - 1.25, grip: "wheel", gy: 1.38, gz: hl - 0.72, tilt: 1.05, radius: 0.23 } };
}
