import { Color3, Mesh, MeshBuilder, Scene, StandardMaterial, TransformNode, Vector3, VertexBuffer, VertexData } from "@babylonjs/core";
import { mat, sign } from "../core/helpers";
import { rigidMerge } from "../core/rigidMerge";
import { AUTO_DIM, type Cabin, autoCabin, carCabin } from "./Cabin";
import { buildLamps, type LampBox, type Lamps } from "./Lamps";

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
   *  (centre height/forward, tilt back from vertical) or an auto's (or a two-wheeler's) handlebar; `floor`: where his
   *  feet rest (default 0.41 m under the pelvis). */
  seat?: { x: number; y: number; z: number; grip: "wheel" | "bar"; gy: number; gz: number; tilt: number; radius: number; floor?: number; astride?: boolean };
  /** Doors that open: a pivot (a bone in the merged body) turned about y to `open` radians; k = how open now (0..1). */
  doors?: { pivot: TransformNode; open: number; k: number }[];
  /** Lamps that light (brake, indicators, headlamps). */
  lamps?: Lamps;
  /** Seats people really get into (the S.T. bus, the auto, the car's back seat). */
  cabin?: Cabin;
  /** Other places a (cheap, stand-in) passenger may sit: pelvis (x, y, z), the floor under the feet, and which way. */
  places?: { x: number; y: number; z: number; floor: number; yaw?: number; pillion?: boolean }[];
}

let vMat: StandardMaterial | null = null;
/** Glossy vertex-colour material shared by every vehicle (paint and glass catch the sun). */
export function vehicleMat(scene: Scene) {
  if (vMat && vMat.getScene() === scene) return vMat;
  vMat = new StandardMaterial("vehicleMat", scene);
  vMat.diffuseColor = Color3.White();
  vMat.specularColor = new Color3(0.5, 0.5, 0.5);
  vMat.specularPower = 72;
  return vMat;
}

export const C = (h: string) => Color3.FromHexString(h);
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
/** `cut`: a segment (from section `cut` to the next) whose left side, sill to window, is taken out of the shell as a
 *  door of its own (metadata.door: its panel with a dark lining inside, hinged at its front edge; the window above it
 *  open, rolled down). */
export function loftBody(scene: Scene, secs: Sec[], paint: Color3, clad: boolean, cut = -1) {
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
  const DI: number[] = []; // the cut door's faces (grid vertex indices)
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
      if (i === cut && a >= nR - 1 && band >= 1 && band <= 5) {
        // the door: its panel, and nothing in the window (rolled down)
        if (band <= 4) DI.push(i * W + a, (i + 1) * W + a + 1, i * W + a + 1, i * W + a, (i + 1) * W + a, (i + 1) * W + a + 1);
        continue;
      }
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
  const door = DI.length ? doorPanel(scene, gp, gn, DI, secs[cut + 1].z, paint) : null;
  const gd = new VertexData();
  gd.positions = P;
  gd.normals = N;
  gd.indices = GI;
  if (!GI.length) {
    m.metadata = { keepColours: true, door };
    return m;
  }
  const glass = new Mesh("carGlass", scene);
  gd.applyToMesh(glass);
  glass.material = glassMat(scene);
  glass.isPickable = false;
  m.metadata = { keepColours: true, glass, door };
  return m;
}

/** The door cut from a loft: its faces (paint shaded as the shell's), a dark lining 2 cm inside them facing in, all
 *  about the hinge at its front edge, placed there (a mover for rigidMerge). */
function doorPanel(scene: Scene, gp: number[], gn: number[], DI: number[], hingeZ: number, paint: Color3) {
  let hx = 0, hy = 0;
  for (const v of DI) {
    hx = Math.min(hx, gp[v * 3]);
    hy += gp[v * 3 + 1] / DI.length;
  }
  const P: number[] = [];
  const N: number[] = [];
  const Cc: number[] = [];
  const I: number[] = [];
  const LIN = C("#3a332e");
  for (let f = 0; f < DI.length; f += 3) {
    for (const inside of [false, true]) {
      const tri = inside ? [DI[f], DI[f + 2], DI[f + 1]] : [DI[f], DI[f + 1], DI[f + 2]];
      for (const v of tri) {
        const nx = gn[v * 3], ny = gn[v * 3 + 1], nz = gn[v * 3 + 2];
        const o = inside ? -0.02 : 0;
        P.push(gp[v * 3] + nx * o - hx, gp[v * 3 + 1] + ny * o, gp[v * 3 + 2] + nz * o - hingeZ);
        N.push(inside ? -nx : nx, inside ? -ny : ny, inside ? -nz : nz);
        const c = inside ? LIN : paint.scale(0.9 + 0.16 * Math.max(-0.4, ny));
        Cc.push(Math.min(1, c.r), Math.min(1, c.g), Math.min(1, c.b), 1);
        I.push(I.length);
      }
    }
  }
  void hy;
  const vd = new VertexData();
  vd.positions = P;
  vd.normals = N;
  vd.colors = Cc;
  vd.uvs = new Array((P.length / 3) * 2).fill(0);
  vd.indices = I;
  const d = new Mesh("carDoor", scene);
  vd.applyToMesh(d);
  d.metadata = { keepColours: true };
  d.position.set(hx, 0, hingeZ);
  return d;
}

let gMat: StandardMaterial | null = null;
/** Tinted, glossy, see-through glass shared by every car. */
export function glassMat(scene: Scene) {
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

export function part(m: Mesh, root: TransformNode, hex: string, x: number, y: number, z: number, emissive = 0) {
  m.material = mat(m.getScene(), hex, emissive ? { emissive } : {});
  m.position.set(x, y, z);
  m.parent = root;
  return m;
}
export const boxP = (scene: Scene, root: TransformNode, hex: string, w: number, h: number, d: number, x: number, y: number, z: number, emissive = 0) =>
  part(MeshBuilder.CreateBox("p", { width: w, height: h, depth: d }, scene), root, hex, x, y, z, emissive);

/** Geometry made relative to `pivot` and the mesh placed there (rigidMerge turns a mover about its position). */
export function rebase(m: Mesh, pivot: Vector3) {
  const pos = m.getVerticesData(VertexBuffer.PositionKind)!;
  for (let i = 0; i < pos.length; i += 3) {
    pos[i] -= pivot.x;
    pos[i + 1] -= pivot.y;
    pos[i + 2] -= pivot.z;
  }
  m.updateVerticesData(VertexBuffer.PositionKind, pos);
  m.refreshBoundingInfo();
  m.position.copyFrom(pivot);
}

export function paintMesh(m: Mesh, c: Color3) {
  const n = m.getTotalVertices();
  const cols = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) cols.set([c.r, c.g, c.b, 1], i * 4);
  m.setVerticesData(VertexBuffer.ColorKind, cols);
}

/** Tyre + alloy/steel rim + hub as one coloured mesh, centred on its axle (a mover for rigidMerge). */
export function wheel(scene: Scene, root: TransformNode, x: number, z: number, r: number, w: number, rimHex = "#b9bdc1", tess = 16) {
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
export function arch(scene: Scene, root: TransformNode, x: number, z: number, r: number) {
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

export interface CarOpts {
  /** Number plate text, and a taxi's yellow plate instead of a private car's white one. */
  plate?: string;
  taxi?: boolean;
  /** Fewer small parts (phones). */
  low?: boolean;
}

export function car(scene: Scene, body: CarBody, colour: string, name = "car", opts: CarOpts = {}): VehicleModel {
  const d = DESIGNS[body]();
  const root = new TransformNode(name, scene);
  const paint = C(colour);
  // the rear door on the kerb (left) side is a door of its own: it opens to let someone in or out
  const cutAt = d.secs.findIndex((s) => s.kind === "roof");
  const shell = loftBody(scene, d.secs, paint, d.clad, cutAt);
  shell.parent = root;
  const front = d.secs[d.secs.length - 1];
  const back = d.secs[0];
  const zf = front.z;
  const zb = back.z;
  const nose = d.secs[d.secs.length - 3];
  const hw = Math.max(...d.secs.map((s) => s.hw));
  const B = (hex: string, w: number, h: number, dd: number, x: number, y: number, z: number, em = 0) => boxP(scene, root, hex, w, h, dd, x, y, z, em);

  // ---- front: grille, lamps, bumper lip, plate
  const gy = front.top - 0.07; // grille just under the bonnet edge
  B("#121314", front.hw * 1.15, 0.1, 0.06, 0, gy, zf - 0.01);
  B("#3a3d40", front.hw * 1.1, 0.015, 0.07, 0, gy + 0.03, zf);
  B("#1a1a1a", front.hw * 1.7, 0.09, 0.1, 0, front.yb + 0.02, zf - 0.02);
  for (const s of [-1, 1]) {
    // swept headlamp: chrome-backed lens + LED strip
    const hl = B("#aeb9c1", 0.36, 0.09, 0.3, s * (nose.hw - 0.22), nose.top - 0.06, zf - 0.2);
    hl.rotation.y = s * 0.42;
    const drl = B("#fffbe8", 0.24, 0.02, 0.3, s * (nose.hw - 0.22), nose.top - 0.1, zf - 0.19, 0.9);
    drl.rotation.y = s * 0.42;
    B("#d6d9db", 0.1, 0.06, 0.04, s * (front.hw - 0.12), front.yb + 0.1, zf - 0.02); // fog lamp
    B("#d9811e", 0.08, 0.04, 0.05, s * (nose.hw - 0.05), nose.top - 0.11, zf - 0.32); // indicator
  }

  // ---- rear: wrap-around tail lamps, bumper, reflectors, exhaust
  const ty = back.top - 0.12;
  for (const s of [-1, 1]) {
    const tl = B("#b0151a", 0.3, 0.16, 0.12, s * (back.hw - 0.16), ty, zb + 0.03, 0.35);
    tl.rotation.y = -s * 0.3;
    B("#f0f0f0", 0.08, 0.05, 0.02, s * (back.hw - 0.1), ty - 0.03, zb - 0.02);
    B("#8c0d10", 0.07, 0.04, 0.02, s * (back.hw - 0.08), back.yb + 0.08, zb - 0.02, 0.2);
  }
  B("#1a1a1a", back.hw * 1.8, 0.1, 0.1, 0, back.yb + 0.02, zb + 0.02);
  const ex = part(MeshBuilder.CreateCylinder("exhaust", { diameter: 0.07, height: 0.18, tessellation: 6 }, scene), root, "#6b6f73", back.hw - 0.3, back.yb - 0.04, zb + 0.05);
  ex.rotation.x = Math.PI / 2;

  // ---- sides: mirrors, handles, door seams, wheel arches
  const ws = d.secs.find((s) => s.kind === "windshield")!;
  const cowlZ = d.secs[d.secs.indexOf(ws) + 1].z;
  // tyres flush with the body side, the arch liner just behind them
  d.track = hw - 0.09;
  const pillar = d.secs.find((s) => s.kind === "pillar")!;
  const rearDoor = { z0: d.secs[cutAt].z, z1: d.secs[cutAt + 1].z };
  for (const s of [-1, 1]) {
    const mz = cowlZ - 0.22;
    B("#1b1b1b", 0.14, 0.05, 0.06, s * (hw + 0.04), ws.belt + 0.04, mz);
    B(colour, 0.08, 0.13, 0.19, s * (hw + 0.12), ws.belt + 0.1, mz);
    B("#9fa6ad", 0.01, 0.1, 0.15, s * (hw + 0.165), ws.belt + 0.1, mz - 0.01);
    // the handles (the kerb side's rear one rides on its door)
    B("#2b2b2b", 0.02, 0.035, 0.16, s * (hw + 0.005), pillar.belt - 0.12, pillar.z + 0.35);
    if (s > 0) B("#2b2b2b", 0.02, 0.035, 0.16, s * (hw + 0.005), pillar.belt - 0.12, pillar.z - 0.55);
    // door shut-lines
    for (const sz of [cowlZ - 0.05, pillar.z + 0.05, pillar.z - 0.85]) {
      if (s < 0 && sz < pillar.z) continue;
      B("#1f1f1f", 0.012, pillar.belt - pillar.yb - 0.12, 0.012, s * (hw + 0.002), pillar.yb + 0.08 + (pillar.belt - pillar.yb - 0.12) / 2, sz);
    }
    for (const wz of d.wheelZ) arch(scene, root, s * (hw - 0.002), wz, d.wheelR);
  }
  // wipers
  for (const x of [-0.25, 0.3]) {
    const wp = B("#111", 0.5, 0.015, 0.02, x, ws.belt + 0.02, cowlZ - 0.05);
    wp.rotation.z = 0.15;
  }
  // ---- cabin: a floor, door linings, front seats with their cushions, the back seat (cushion and back), the
  // dashboard; seen through the glass and through the open rear door. Merged into the body: no draw calls.
  const firstRoof = d.secs[cutAt];
  const belt = ws.belt;
  const inW = Math.min(...d.secs.filter((s) => GLASSY.includes(s.kind)).map((s) => s.hw)) - 0.05;
  const floor = ws.yb + 0.04;
  const z0 = firstRoof.z - 0.3;
  const z1 = cowlZ - 0.05;
  const span = (hex: string, x0: number, y0: number, za: number, x1: number, y1: number, zb2: number) =>
    B(hex, Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(zb2 - za), (x0 + x1) / 2, (y0 + y1) / 2, (za + zb2) / 2);
  span("#2a2522", -inW, floor - 0.04, z0, inW, floor, z1);
  span("#26211e", inW, floor, z0, inW + 0.03, belt - 0.03, z1);
  span("#26211e", -inW - 0.03, floor, rearDoor.z1, -inW, belt - 0.03, z1);
  span("#26211e", -inW - 0.03, floor, z0, -inW, belt - 0.03, rearDoor.z0);
  span("#2a2522", -inW, floor, z0 - 0.02, inW, belt + 0.02, z0); // behind the back seat
  const seatCol = "#4a3f37";
  const seatZ = ws.z - 0.22; // where the driver sits (see `seat` below)
  const cushTop = floor + 0.18;
  for (const sx of [-0.36, 0.36]) {
    span(seatCol, sx - 0.24, floor + 0.08, seatZ - 0.3, sx + 0.24, cushTop + 0.02, seatZ + 0.14);
    const bk = B(seatCol, 0.48, 0.55, 0.1, sx, cushTop + 0.3, seatZ - 0.34);
    bk.rotation.x = -0.14;
    B(seatCol, 0.26, 0.15, 0.08, sx, cushTop + 0.66, seatZ - 0.42);
  }
  const rearCz = rearDoor.z0 + 0.33;
  const rearHalf = Math.min(firstRoof.rw - 0.04, inW - 0.02);
  span(seatCol, -rearHalf, cushTop - 0.12, rearCz - 0.23, rearHalf, cushTop, rearCz + 0.23);
  span("#2f2824", -rearHalf + 0.05, floor, rearCz - 0.12, rearHalf - 0.05, cushTop - 0.12, rearCz + 0.1);
  const rb = span(seatCol, -rearHalf, cushTop, rearCz - 0.35, rearHalf, cushTop + 0.55, rearCz - 0.23);
  rb.rotation.x = -0.1;
  if (!opts.low) for (const sx of [-0.38, 0.38]) B(seatCol, 0.24, 0.14, 0.08, sx, cushTop + 0.6, rearCz - 0.33);
  // dashboard under the windscreen, with the instrument hood on the driver's (right) side
  B("#1c1c1d", inW * 2, 0.16, 0.34, 0, belt + 0.02, ws.z + 0.36);
  B("#121213", 0.34, 0.07, 0.14, 0.36, belt + 0.12, ws.z + 0.26);
  if (!opts.low) B("#e8c25a", 0.05, 0.08, 0.02, 0, belt + 0.16, ws.z + 0.2); // a little Ganesha on the dash

  // roof: antenna, rails on the SUV
  const roof = d.secs.filter((s) => s.kind === "roof" || s.kind === "pillar");
  const roofTop = Math.max(...roof.map((s) => s.top));
  B("#111", 0.04, 0.06, 0.1, 0, roofTop + 0.03, roof[0].z + 0.15);
  if (d.rails) for (const s of [-1, 1]) B("#202124", 0.04, 0.05, Math.abs(ws.z - roof[0].z) - 0.1, s * (roof[0].rw - 0.12), roofTop + 0.02, (ws.z + roof[0].z) / 2);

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
  const doorMesh = (shell.metadata as { door?: Mesh | null })?.door ?? null;
  if (glass) glass.parent = root;
  const movers = [...wheels];
  if (doorMesh) {
    doorMesh.parent = root;
    // its handle rides on it
    const hd = MeshBuilder.CreateBox("handle", { width: 0.02, height: 0.035, depth: 0.16 }, scene);
    paintMesh(hd, C("#2b2b2b"));
    hd.parent = doorMesh;
    hd.position.set(-0.012, pillar.belt - 0.12, -(rearDoor.z1 - rearDoor.z0) + 0.2);
    const hinge = doorMesh.position.clone();
    const withHandle = Mesh.MergeMeshes([doorMesh, hd], true, true)!;
    withHandle.metadata = { keepColours: true };
    rebase(withHandle, hinge);
    withHandle.parent = root;
    movers.push(withHandle);
  }
  const merged = rigidMerge(scene, root, movers, glass ? [glass] : []);
  merged.mesh.material = vehicleMat(scene);

  // ---- number plates (white, a taxi's yellow), one merged mesh on the sign atlas
  const plate = opts.plate ?? "GJ 18 AB 1234";
  const pc = opts.taxi ? "#f4d03f" : "#f3f3ef";
  const plates = [
    sign(scene, [plate], 0.5, 0.12, new Vector3(0, front.yb + 0.13, zf + 0.045), Math.PI, pc, "#111111"),
    sign(scene, [plate], 0.5, 0.12, new Vector3(0, back.yb + 0.28, zb - 0.025), 0, pc, "#111111"),
  ];
  const pm = plates.every((p) => p.material === plates[0].material) ? Mesh.MergeMeshes(plates, true, true) : null;
  for (const p of pm ? [pm] : plates) {
    p.parent = root;
    p.isPickable = false;
  }

  // ---- lamps that light
  const lamps: LampBox[] = [];
  for (const s of [-1, 1]) {
    const g = s < 0 ? "left" : "right";
    lamps.push({ g: "brake", hex: "#ff2a1f", w: 0.31, h: 0.17, d: 0.02, x: s * (back.hw - 0.16), y: ty, z: zb - 0.04, ry: -s * 0.3 });
    lamps.push({ g, hex: "#ffb02e", w: 0.09, h: 0.05, d: 0.06, x: s * (nose.hw - 0.05), y: nose.top - 0.11, z: zf - 0.3 });
    lamps.push({ g, hex: "#ffb02e", w: 0.1, h: 0.05, d: 0.02, x: s * (back.hw - 0.1), y: ty + 0.05, z: zb - 0.05 });
    lamps.push({ g, hex: "#ffb02e", w: 0.02, h: 0.03, d: 0.07, x: s * (hw + 0.17), y: ws.belt + 0.1, z: cowlZ - 0.24 });
    lamps.push({ g: "head", hex: "#fffbe6", w: 0.34, h: 0.08, d: 0.04, x: s * (nose.hw - 0.22), y: nose.top - 0.06, z: zf - 0.05, ry: s * 0.42 });
  }
  const lit = buildLamps(scene, root, lamps);

  // right-hand drive: the driver sits on the right, a little behind the windscreen's foot
  const wsSec = d.secs.find((x) => x.kind === "windshield")!;
  const seat = { x: 0.36, y: cushTop + 0.1, z: seatZ - 0.08, grip: "wheel" as const, gy: cushTop + 0.42, gz: wsSec.z + 0.3, tilt: 0.45, radius: 0.18, floor };
  const places = [
    { x: -0.36, y: cushTop + 0.1, z: seatZ - 0.08, floor },
    { x: -0.38, y: cushTop + 0.1, z: rearCz - 0.06, floor },
    { x: 0.38, y: cushTop + 0.1, z: rearCz - 0.06, floor },
  ];
  return {
    root,
    wheels: merged.pivots.slice(0, 4),
    length: d.length,
    width: d.width,
    height: d.height,
    seat,
    places,
    // (hinged at its front edge, it swings out from the side)
    doors: doorMesh ? [{ pivot: merged.pivots[4], open: 1.15, k: 0 }] : [],
    lamps: lit,
    cabin: body === "sedan" ? carCabin() : undefined,
  };
}

/** Kept for older call sites. */
export function hatchback(scene: Scene, colour: string, name = "car"): VehicleModel {
  return car(scene, "hatchback", colour, name);
}

// ------------------------------------------------------------------------------------------ auto-rickshaw

/**
 * Auto-rickshaw: green CNG tub, yellow canvas hood, open sides, one front wheel. The cab has a low floor (30 cm) and
 * the bench across the back at sitting height, so a passenger sits on its end from the kerb and swings the legs in;
 * the fare meter by the driver, a mirror, "HORN OK PLEASE" painted on the back, a yellow commercial plate.
 */
export function autoRickshaw(scene: Scene, name = "auto", low = false): VehicleModel {
  const root = new TransformNode(name, scene);
  const green = "#1e7a3c";
  const yellow = "#f1c40f";
  const A = AUTO_DIM;
  const B = (hex: string, w: number, h: number, d: number, x: number, y: number, z: number, em = 0) => boxP(scene, root, hex, w, h, d, x, y, z, em);
  const span = (hex: string, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) =>
    B(hex, Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0), (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  // the tub (lofted: the rounded, pressed-steel look): the engine box behind the bench, the low floor pan of the
  // cab, and the front rising to the cowl
  const tub = loftBody(
    scene,
    [
      { z: -1.34, hw: 0.62, yb: 0.32, belt: 0.84, top: 0.84, rw: 0.5, kind: "tail" },
      { z: -1.24, hw: 0.68, yb: 0.3, belt: 0.86, top: 0.86, rw: 0.5, kind: "trunk" },
      { z: -1.1, hw: 0.68, yb: 0.26, belt: A.floor, top: A.floor, rw: 0.5, kind: "trunk" },
      { z: 0.45, hw: 0.66, yb: 0.26, belt: A.floor, top: A.floor, rw: 0.5, kind: "hood" },
      { z: 0.8, hw: 0.5, yb: 0.3, belt: 0.9, top: 0.9, rw: 0.4, kind: "hood" },
      { z: 1.2, hw: 0.32, yb: 0.38, belt: 1.02, top: 1.02, rw: 0.28, kind: "nose" },
      { z: 1.36, hw: 0.2, yb: 0.45, belt: 0.95, top: 0.95, rw: 0.18, kind: "nose" },
    ],
    C(green),
    false,
  );
  tub.parent = root;
  span("#2c2a27", -0.62, A.floor - 0.01, -1.08, 0.62, A.floor + 0.005, 0.42); // the floor's rubber mat
  // front cowl rising to the windscreen, with the single headlamp
  const cowl = part(MeshBuilder.CreateCylinder("cowl", { diameterTop: 0.5, diameterBottom: 0.78, height: 0.62, tessellation: 10 }, scene), root, green, 0, 1.25, 0.98);
  cowl.rotation.x = -0.32;
  B("#e8edf0", 0.2, 0.2, 0.08, 0, 1.12, 1.2);
  B("#fffbe8", 0.15, 0.15, 0.02, 0, 1.12, 1.245, 0.9);
  for (const s of [-1, 1]) B("#d9811e", 0.07, 0.05, 0.03, s * 0.25, 1.05, 1.18);
  // windscreen + frame, a sticker along its top
  const ws = B("#24313d", 1.08, 0.62, 0.02, 0, 1.6, 0.78);
  ws.rotation.x = -0.18;
  B("#111", 1.14, 0.04, 0.05, 0, 1.92, 0.74);
  // canvas hood: rounded roof shell over the cabin
  const hood = MeshBuilder.CreateCylinder("hood", { diameter: 1.48, height: 2.05, tessellation: low ? 10 : 18, arc: 0.5, enclose: false, sideOrientation: Mesh.DOUBLESIDE }, scene);
  hood.rotation.set(Math.PI / 2, 0, Math.PI / 2);
  hood.bakeCurrentTransformIntoVertices();
  hood.rotation.set(0, 0, 0);
  hood.scaling.set(1, 0.32, 1);
  part(hood, root, "#1b1b1b", 0, 1.9, -0.28);
  // yellow band and rear panel of the hood, its little back window
  B(yellow, 1.5, 0.16, 2.06, 0, 1.86, -0.28);
  B(yellow, 1.4, 0.9, 0.06, 0, 1.4, -1.3);
  B("#24313d", 0.6, 0.22, 0.02, 0, 1.6, -1.34);
  B("#111", 1.44, 0.04, 0.08, 0, 0.95, -1.3);
  // pillars, a grab rail high under the hood's edge, the rolled side curtains (open sides)
  for (const s of [-1, 1]) {
    B("#202020", 0.04, 1.5, 0.04, s * 0.66, 1.08, 0.7);
    B("#202020", 0.04, 1.0, 0.04, s * 0.68, 1.33, -1.25);
    B("#c9ccce", 0.025, 0.025, 1.0, s * 0.68, 1.72, -0.55);
    const roll = part(MeshBuilder.CreateCylinder("roll", { diameter: 0.1, height: 1.6, tessellation: 6 }, scene), root, "#2b2b2b", s * 0.72, 1.74, -0.3);
    roll.rotation.x = Math.PI / 2;
    // the mudguard over the rear wheel, low and tucked in
    span(green, s * 0.5, 0.44, -1.25, s * 0.72, 0.5, -0.65);
    // the floor's edge: a rubber strip along the pan
    span("#151515", s * 0.66, A.floor - 0.03, -1.08, s * 0.69, A.floor + 0.01, 0.42);
  }
  // the bench: cushion, its support, the back; the engine box behind it
  const bz0 = A.benchZ - A.cushD / 2, bz1 = A.benchZ + A.cushD / 2;
  span("#3b2a1e", -A.halfW, A.top - 0.12, bz0, A.halfW, A.top, bz1);
  span("#2a1f17", -A.halfW + 0.04, A.floor, bz0 + 0.04, A.halfW - 0.04, A.top - 0.12, bz1 - 0.12);
  span("#3b2a1e", -A.halfW, A.top, bz0 - 0.1, A.halfW, A.top + 0.5, bz0);
  span(green, -0.68, 0.3, -1.34, 0.68, 0.86, bz0 - 0.1);
  // the driver's saddle on its post, the handlebar, the fare meter on its arm by his left hand, a mirror
  span("#3b2a1e", -0.2, 0.73, 0.05, 0.2, 0.85, 0.45);
  span("#222", -0.05, A.floor, 0.18, 0.05, 0.73, 0.3);
  B("#222", 0.6, 0.04, 0.04, 0, 1.2, 0.68);
  if (!low) {
    span("#222", -0.42, 1.05, 0.55, -0.4, 1.3, 0.57);
    span("#1b1b1b", -0.5, 1.28, 0.5, -0.32, 1.42, 0.6);
    B("#ff5a2a", 0.12, 0.04, 0.005, -0.41, 1.37, 0.603, 0.6);
    span("#222", 0.3, 1.88, 0.66, 0.32, 1.98, 0.68);
    B("#a7b1b8", 0.16, 0.06, 0.01, 0.31, 1.86, 0.65);
  }
  // front fork + mudguard
  B("#222", 0.06, 0.6, 0.06, 0, 0.6, 1.25);
  B(green, 0.22, 0.05, 0.4, 0, 0.6, 1.26);
  for (const s of [-1, 1]) B("#8c1014", 0.12, 0.08, 0.03, s * 0.5, 0.78, -1.35);
  for (const s of [-1, 1]) B("#d9811e", 0.08, 0.06, 0.03, s * 0.5, 0.68, -1.35);

  const wheels = [wheel(scene, root, 0, 1.25, 0.25, 0.16, "#9aa0a6", 12), wheel(scene, root, -0.6, -0.95, 0.25, 0.16, "#9aa0a6", 12), wheel(scene, root, 0.6, -0.95, 0.25, 0.16, "#9aa0a6", 12)];
  const merged = rigidMerge(scene, root, wheels);
  merged.mesh.material = vehicleMat(scene);

  // lettering: the plate, "HORN OK PLEASE" painted on the back, a sticker on the windscreen
  const boards = [
    sign(scene, [plateFor(name, "AU")], 0.4, 0.12, new Vector3(0, 0.55, -1.36), 0, "#f4d03f", "#111111"),
    sign(scene, ["HORN OK PLEASE", "જય માતાજી"], 0.9, 0.28, new Vector3(0, 1.12, -1.337), 0, "#c0392b", "#fff2a8"),
    sign(scene, ["शुभ यात्रा · શુભ યાત્રા"], 0.62, 0.08, new Vector3(0, 1.85, 0.735), Math.PI, "#1b1b1b", "#ffd54f"),
  ];
  const lt = boards.every((b) => b.material === boards[0].material) ? Mesh.MergeMeshes(boards, true, true) : null;
  for (const b of lt ? [lt] : boards) {
    b.parent = root;
    b.isPickable = false;
  }
  const lamps: LampBox[] = [
    { g: "head", hex: "#fffbe6", w: 0.16, h: 0.16, d: 0.02, x: 0, y: 1.12, z: 1.26 },
    ...[-1, 1].flatMap((s): LampBox[] => [
      { g: "brake", hex: "#ff2a1f", w: 0.13, h: 0.09, d: 0.02, x: s * 0.5, y: 0.78, z: -1.375 },
      { g: s < 0 ? "left" : "right", hex: "#ffb02e", w: 0.08, h: 0.06, d: 0.03, x: s * 0.25, y: 1.05, z: 1.2 },
      { g: s < 0 ? "left" : "right", hex: "#ffb02e", w: 0.09, h: 0.07, d: 0.02, x: s * 0.5, y: 0.68, z: -1.375 },
    ]),
  ];
  const lit = buildLamps(scene, root, lamps);
  const cab = autoCabin();
  return {
    root,
    wheels: merged.pivots,
    length: 2.75,
    width: 1.42,
    height: 2.1,
    seat: { x: 0, y: 0.96, z: 0.22, grip: "bar", gy: 1.2, gz: 0.68, tilt: 0, radius: 0.27, floor: A.floor },
    places: cab.seats.map((st) => ({ x: st.x, y: st.top + 0.1, z: st.z, floor: st.floor })),
    lamps: lit,
    cabin: cab,
  };
}

/** A made-up Gujarat number for a vehicle, steady for its name: "GJ 18 AU 3392". */
export function plateFor(name: string, series: string) {
  let h = 7;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `GJ ${[1, 5, 18, 23, 27][h % 5].toString().padStart(2, "0")} ${series} ${1000 + (h % 9000)}`;
}
