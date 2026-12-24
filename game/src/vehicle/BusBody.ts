import { Color3, Mesh, MeshBuilder, Scene, StandardMaterial, TransformNode, Vector3 } from "@babylonjs/core";
import { sign } from "../core/helpers";
import { rigidMerge } from "../core/rigidMerge";
import { BUS_DIM, busCabin, busDoor } from "./Cabin";
import { buildLamps, type LampBox } from "./Lamps";
import { C, arch, boxP, paintMesh, vehicleMat, wheel, type VehicleModel } from "./VehicleModels";

/** How a bus is painted and lettered (the body is the same for all). */
export interface BusLivery {
  /** Main paint (lower panels, pillars, roof, back wall). */
  body: string;
  /** The band under the windows. */
  band: string;
  /** Number plate colour (yellow: commercial). */
  plate: string;
  plateText: string;
  /** Lettered boards: front (above the windscreen), back, and the two sides. */
  front: string[];
  back: string[];
  side: string[];
  board: string;
  ink: string;
  /** Seat rexine. */
  seat: string;
  length?: number;
  /** A carrier on the roof for bags and bundles, with the ladder up the back (the S.T. bus). */
  carrier?: boolean;
}

let busGlass: StandardMaterial | null = null;
/** The windscreen and the back window: clear enough to see the driver and the passengers through. */
function busGlassMat(scene: Scene) {
  if (busGlass && busGlass.getScene() === scene) return busGlass;
  busGlass = new StandardMaterial("busGlassMat", scene);
  busGlass.diffuseColor = new Color3(0.2, 0.27, 0.3);
  busGlass.emissiveColor = new Color3(0.05, 0.07, 0.08);
  busGlass.specularColor = new Color3(0.9, 0.9, 0.9);
  busGlass.specularPower = 96;
  busGlass.alpha = 0.42;
  busGlass.backFaceCulling = false;
  return busGlass;
}

/**
 * A bus you can see into: a hollow body on its chassis, open windows with their bars (most S.T. and school buses run
 * with the windows slid open), 2+2 seats in rows with grab bars and a five-seat bench across the back, the driver's
 * cab with its partition, a door well with three steps and a hand pole, a two-leaf door that folds open, and on the
 * outside the destination boards in Gujarati and English, number plates, mirrors on their arms, bumpers, a roof
 * carrier with its ladder (S.T.), and a painted "HORN PLEASE" panel on the back. The body is ONE merged draw (the door
 * leaves are bones in it), the windscreen and back window one see-through draw, every board and plate one draw on the
 * sign atlas, and the lamps one draw that is only made while a lamp is lit. `low`: fewer small parts (no carrier,
 * racks or ceiling rails; plain seats).
 */
export function busModel(scene: Scene, name: string, liv: BusLivery, low = false): VehicleModel {
  const root = new TransformNode(name, scene);
  const D = BUS_DIM;
  // the windscreen's top (the destination board above it), the back window's bottom and top
  const SCREEN = D.roof - 0.25, BACK0 = 1.8, BACK1 = D.roof - 0.16;
  const Y = liv.body;
  const BR = liv.band;
  const L = liv.length ?? 8.4;
  const W = D.W;
  const hl = L / 2;
  const hw = D.hw;
  const door = busDoor(L);
  const cabin = busCabin(L);
  const B = (hex: string, w: number, h: number, d: number, x: number, y: number, z: number) => boxP(scene, root, hex, w, h, d, x, y, z);
  /** a box from (x0,y0,z0) to (x1,y1,z1) */
  const span = (hex: string, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) =>
    B(hex, Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0), (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  const INNER = "#d8d0bb";
  const FLOOR = "#3c3b39";
  const METAL = "#2a2b2d";
  const CHROME = "#b9bec2";

  // ---- chassis and floor
  span("#1c1c1c", -hw + 0.18, 0.36, -hl + 0.3, hw - 0.18, D.floor - 0.1, hl - 0.4);
  span(FLOOR, -D.wall, D.floor - 0.08, -hl + 0.04, D.wall, D.floor, hl - 0.06);
  span("#55534f", -D.aisle + 0.04, D.floor, -hl + 0.7, D.aisle - 0.04, D.floor + 0.006, hl - 1.3); // the aisle's mat

  // ---- the sides: skirt, band, inner lining; the left side is open at the door
  for (const s of [-1, 1]) {
    const pieces: [number, number][] = s > 0 ? [[-hl, hl]] : [[-hl, door.z0], [door.z1, hl]];
    for (const [z0, z1] of pieces) {
      span(Y, s * (hw - 0.05), 0.38, z0, s * hw, 1.37, z1);
      span(BR, s * (hw - 0.04), 1.37, z0, s * (hw + 0.01), D.sill, z1);
      span(INNER, s * D.wall, D.floor, z0 + 0.02, s * (D.wall + 0.03), D.sill, z1 - 0.02);
      // the window frame's rubber along the sill, and the rail along the top
      span("#1d1d1d", s * (hw - 0.05), D.sill, z0, s * (hw + 0.005), D.sill + 0.03, z1);
      span(Y, s * (hw - 0.05), D.roof - 0.09, z0, s * hw, D.roof, z1);
    }
    // pillars between the windows (and the door frame on the left)
    const n = Math.round(L) + 1;
    for (let k = 0; k < n; k++) {
      const z = -hl + 0.12 + k * ((L - 0.24) / (n - 1));
      if (s < 0 && z > door.z0 - 0.08 && z < door.z1 + 0.08) continue;
      span(Y, s * (hw - 0.05), D.sill, z - 0.06, s * hw, D.roof - 0.09, z + 0.06);
    }
    if (s < 0) for (const z of [door.z0, door.z1]) span(Y, -hw, 0.38, z - 0.05, -hw + 0.07, D.roof, z + 0.05);
    // two bars across each window (chrome)
    for (const y of [D.sill + 0.3, D.sill + 0.68]) {
      const runs: [number, number][] = s > 0 ? [[-hl + 0.1, hl - 0.1]] : [[-hl + 0.1, door.z0 - 0.05], [door.z1 + 0.05, hl - 0.1]];
      for (const [z0, z1] of runs) span(CHROME, s * (hw - 0.025), y - 0.012, z0, s * (hw + 0.005), y + 0.012, z1);
    }
    // wheel arches (dark) on the skirt
    for (const z of [hl - 1.5, -hl + 1.8]) arch(scene, root, s * (hw + 0.006), z, 0.48);
  }

  // ---- roof (paint outside, the ceiling inside), crown, hatch
  span(Y, -hw, D.roof, -hl, hw, D.roof + 0.12, hl);
  span(Y, -hw + 0.08, D.roof + 0.12, -hl + 0.15, hw - 0.08, D.roof + 0.22, hl - 0.15);
  span("#ece8de", -D.wall, D.roof - 0.025, -hl + 0.05, D.wall, D.roof, hl - 0.06);
  span("#d9d9d4", -0.45, D.roof + 0.22, -1.5, 0.45, D.roof + 0.32, -0.1);

  // ---- front: lower panel, windscreen frame, board box, grille, lamps, bumper, wipers, mirrors
  span(Y, -hw, 0.38, hl - 0.06, hw, D.sill, hl);
  span("#1d1d1d", -hw, D.sill, hl - 0.06, hw, D.sill + 0.04, hl + 0.005);
  span(Y, -hw, SCREEN, hl - 0.06, hw, D.roof, hl);
  span(Y, -0.04, D.sill, hl - 0.05, 0.04, SCREEN, hl); // the windscreen's centre pillar
  for (const s of [-1, 1]) span(Y, s * (hw - 0.12), D.sill, hl - 0.06, s * hw, SCREEN, hl);
  B("#2b2b2b", 1.0, 0.34, 0.03, 0, 0.78, hl + 0.01); // grille
  for (let k = 0; k < 4; k++) B("#151515", 0.92, 0.025, 0.035, 0, 0.67 + k * 0.075, hl + 0.015);
  for (const s of [-1, 1]) {
    B("#e8edf0", 0.3, 0.22, 0.04, s * 0.78, 0.8, hl + 0.01); // headlamp housings
    B("#fffbe8", 0.22, 0.16, 0.03, s * 0.78, 0.8, hl + 0.025);
    B("#d9811e", 0.12, 0.08, 0.03, s * 1.0, 0.98, hl + 0.015); // indicators (unlit)
  }
  B("#1b1b1b", W + 0.08, 0.2, 0.16, 0, 0.32, hl + 0.07); // bumper
  B("#8a8f94", W - 0.3, 0.03, 0.03, 0, 0.42, hl + 0.15);
  for (const x of [-0.5, 0.5]) {
    const wp = B("#111", 0.7, 0.02, 0.025, x, D.sill + 0.08, hl + 0.03);
    wp.rotation.z = x < 0 ? 0.25 : -0.25;
  }
  for (const s of [-1, 1]) {
    // mirror on a long arm forward of the front corner, the glass looking back
    span(METAL, s * (hw - 0.02), 2.22, hl - 0.12, s * (hw + 0.24), 2.25, hl - 0.09);
    span(METAL, s * (hw + 0.22), 1.9, hl - 0.12, s * (hw + 0.25), 2.25, hl - 0.09);
    B("#151515", 0.06, 0.32, 0.2, s * (hw + 0.26), 1.82, hl - 0.06);
    B("#a7b1b8", 0.01, 0.28, 0.16, s * (hw + 0.23), 1.82, hl - 0.06);
  }

  // ---- back: wall round the window, lamps, bumper, ladder
  span(Y, -hw, 0.38, -hl, hw, BACK0, -hl + 0.04);
  span(Y, -hw, BACK1, -hl, hw, D.roof, -hl + 0.04);
  for (const s of [-1, 1]) span(Y, s * 0.82, BACK0, -hl, s * hw, BACK1, -hl + 0.04);
  span(INNER, -D.wall, D.floor, -hl + 0.04, D.wall, D.sill, -hl + 0.06);
  for (const s of [-1, 1]) {
    B("#8c1014", 0.2, 0.3, 0.03, s * 0.92, 0.86, -hl - 0.01); // brake/tail lamps (unlit)
    B("#d9811e", 0.2, 0.1, 0.03, s * 0.92, 1.08, -hl - 0.01);
    B("#e6e6e6", 0.08, 0.06, 0.03, s * 0.7, 0.86, -hl - 0.01);
  }
  B("#1b1b1b", W + 0.08, 0.2, 0.16, 0, 0.32, -hl - 0.07);
  if (liv.carrier && !low) {
    // the ladder up the back to the carrier, on the right
    for (const x of [0.62, 0.95]) span(CHROME, x - 0.015, 1.0, -hl - 0.08, x + 0.015, D.roof + 0.4, -hl - 0.05);
    for (let y = 1.15; y < D.roof + 0.4; y += 0.28) span(CHROME, 0.62, y - 0.012, -hl - 0.075, 0.95, y + 0.012, -hl - 0.055);
  }

  // ---- roof carrier (S.T.): two rails on posts with cross bars, a bundle and a tin trunk riding on it
  if (liv.carrier && !low) {
    const z0 = -hl + 0.4, z1 = hl - 1.8, y = D.roof + 0.5;
    for (const s of [-1, 1]) {
      span(CHROME, s * 0.95 - 0.02, y - 0.02, z0, s * 0.95 + 0.02, y + 0.02, z1);
      for (let z = z0; z <= z1 + 0.01; z += (z1 - z0) / 6) span(METAL, s * 0.95 - 0.02, D.roof + 0.22, z - 0.02, s * 0.95 + 0.02, y, z + 0.02);
    }
    for (let z = z0; z <= z1 + 0.01; z += 0.55) span(METAL, -0.95, D.roof + 0.34, z - 0.02, 0.95, D.roof + 0.37, z + 0.02);
    B("#7a5a3a", 0.8, 0.4, 0.7, -0.3, D.roof + 0.58, -hl + 1.4); // a bundle in sacking
    B("#3e5b7a", 0.7, 0.32, 0.5, 0.35, D.roof + 0.54, -hl + 2.4); // a tin trunk
    B("#a87b4a", 0.5, 0.3, 0.45, -0.25, D.roof + 0.53, 0.3);
  }

  // ---- the door well: three treads (yellow nosings), its inner wall, the hand pole and grab rail
  const st = cabin.steps!;
  const tread = (st.a1 - st.a0) / st.n;
  for (let k = 1; k < st.n; k++) {
    const x0 = st.a0 + (k - 1) * tread;
    const yTop = (D.floor * k) / st.n;
    span("#6f7376", x0, yTop - 0.06, st.z0 - 0.06, x0 + tread + (k === st.n - 1 ? 0.06 : 0), yTop, st.z1 + 0.06);
    span("#4a4d50", x0 + tread - 0.02, yTop, st.z0 - 0.06, x0 + tread, (D.floor * (k + 1)) / st.n, st.z1 + 0.06); // riser
    span("#e3b21b", x0, yTop - 0.005, st.z0 - 0.06, x0 + 0.04, yTop + 0.004, st.z1 + 0.06);
  }
  span("#4a4d50", st.a0 + tread - 0.02, 0.38, st.z0 - 0.06, st.a0 + tread, D.floor / st.n, st.z1 + 0.06);
  span(METAL, -hw + 0.02, 0.38, door.z0 - 0.02, st.a1, D.floor, door.z0 + 0.03); // the well's back wall
  span(METAL, -hw + 0.02, 0.38, door.z1 - 0.03, st.a1, D.floor, door.z1 + 0.02);
  span(CHROME, -hw + 0.1, D.floor - 0.2, door.z1 - 0.1, -hw + 0.13, D.roof - 0.05, door.z1 - 0.07); // the hand pole
  span(CHROME, -hw + 0.1, D.floor + 0.6, door.z0 + 0.05, -hw + 0.13, D.floor + 1.3, door.z0 + 0.08);

  // ---- inside: seats (rexine cushions and backs on steel frames, chrome grab bars), driver's cab, racks, rails
  for (const sd of cabin.solids) {
    const [x0, y0, z0] = sd.min, [x1, y1, z1] = sd.max;
    if (sd.name.startsWith("cushion") || sd.name === "rear cushion") span(liv.seat, x0, y0, z0, x1, y1, z1);
    else if (/^back [LR]/.test(sd.name) || sd.name === "rear back") {
      span(liv.seat, x0, y0, z0, x1, y1, z1);
      if (!low && sd.name !== "rear back") {
        // the grab bar along the top of the back, on the aisle side
        const ax = Math.abs(x0) < Math.abs(x1) ? x0 : x1;
        const s = Math.sign(x0 + x1);
        span(CHROME, ax + s * 0.02, y1 + 0.02, z0 - 0.02, ax + s * 0.3, y1 + 0.05, z0 + 0.01);
      }
    } else if (sd.name.startsWith("frame") || sd.name === "rear frame") span(METAL, x0, y0, z0, x1, y1, z1);
    else if (sd.name === "driver's partition") span("#6b6f73", x0, y0, z0, x1, y1, z1);
    else if (sd.name === "driver's seat") {
      span("#3b3b3b", x0 + 0.08, y0, z0 + 0.1, x1 - 0.08, y1 - 0.06, z1 - 0.1);
      span("#2f2f2f", x0 + 0.05, y1 - 0.08, z0 + 0.05, x1 - 0.05, y1, z1 - 0.05);
      span("#2f2f2f", x0 + 0.05, y1, z0 + 0.02, x1 - 0.05, y1 + 0.6, z0 + 0.1);
    }
  }
  span("#1c1c1d", -hw + 0.6, D.floor + 0.25, hl - 0.42, hw - 0.06, D.floor + 0.42, hl - 0.07); // dashboard
  span("#121213", 0.35, D.floor + 0.42, hl - 0.36, 0.85, D.floor + 0.5, hl - 0.2);
  if (!low) {
    for (const s of [-1, 1]) {
      // the luggage rack over each row of seats, and a rail along the ceiling to hold on to
      span(METAL, s * (D.wall - 0.34), D.roof - 0.22, -hl + 0.4, s * (D.wall - 0.02), D.roof - 0.2, hl - 1.7);
      span(CHROME, s * 0.25 - 0.012, D.roof - 0.17, -hl + 0.6, s * 0.25 + 0.012, D.roof - 0.145, hl - 1.3);
    }
    span("#f4f4f0", -0.05, D.roof - 0.05, -hl + 0.6, 0.05, D.roof - 0.025, hl - 1.3); // the tube light (unlit)
  }

  // ---- the door: two leaves folding open outwards, hinged at the frame's front and back edges
  const leaf = (hingeZ: number, dir: 1 | -1) => {
    const lw = (door.z1 - door.z0) / 2 - 0.01;
    const parts: Mesh[] = [];
    const add = (hex: string, w: number, h: number, d: number, x: number, y: number, z: number) => {
      const m = MeshBuilder.CreateBox("leaf", { width: w, height: h, depth: d }, scene);
      m.position.set(x, y, z);
      paintMesh(m, C(hex));
      parts.push(m);
    };
    // geometry about the hinge (x = the body side, z along the leaf)
    add(Y, 0.035, 1.05, lw, 0, 0.38 + 0.525 + 0.1, dir * lw / 2);
    add("#1f2a33", 0.03, D.roof - 0.13 - 1.48, lw - 0.1, 0.004, (1.48 + D.roof - 0.13) / 2, dir * lw / 2);
    add(Y, 0.035, 0.1, lw, 0, D.roof - 0.08, dir * lw / 2);
    add(CHROME, 0.05, 0.03, lw * 0.6, -0.03, 1.25, dir * lw / 2);
    const m = Mesh.MergeMeshes(parts, true, true)!;
    m.name = "doorLeaf";
    m.metadata = { keepColours: true };
    m.position.set(-hw + 0.03, 0, hingeZ);
    m.parent = root;
    return m;
  };
  const leaves = [leaf(door.z1, -1), leaf(door.z0, 1)];

  const wx = hw - 0.1;
  const wz = [hl - 1.5, -hl + 1.8];
  const wheels = [
    wheel(scene, root, -wx, wz[0], 0.48, 0.3, "#c9ccce", 14),
    wheel(scene, root, wx, wz[0], 0.48, 0.3, "#c9ccce", 14),
    wheel(scene, root, -wx, wz[1], 0.48, 0.3, "#c9ccce", 14),
    wheel(scene, root, wx, wz[1], 0.48, 0.3, "#c9ccce", 14),
  ];

  // see-through windscreen and back window (one draw, kept out of the merge)
  const g1 = MeshBuilder.CreatePlane("busGlass", { width: W - 0.26, height: SCREEN - D.sill - 0.04 }, scene);
  g1.position.set(0, (D.sill + SCREEN) / 2 + 0.02, hl + 0.004);
  const g2 = MeshBuilder.CreatePlane("busGlass", { width: 1.64, height: BACK1 - BACK0 - 0.04 }, scene);
  g2.position.set(0, (BACK0 + BACK1) / 2, -hl - 0.004);
  const glass = Mesh.MergeMeshes([g1, g2], true, true)!;
  glass.name = `${name}_glass`;
  glass.material = busGlassMat(scene);
  glass.isPickable = false;
  glass.parent = root;

  const merged = rigidMerge(scene, root, [...wheels, ...leaves], [glass]);
  merged.mesh.material = vehicleMat(scene);
  const doorPivots = merged.pivots.slice(4);

  // ---- lettering: boards, plates and the back's painted panel, one merged mesh on the sign atlas
  const boards = [
    sign(scene, liv.front, 1.9, 0.24, new Vector3(0, SCREEN + 0.13, hl + 0.006), Math.PI, liv.board, liv.ink),
    sign(scene, liv.back, 1.5, 0.36, new Vector3(0, 1.36, -hl - 0.006), 0, liv.board, liv.ink),
    sign(scene, liv.side, 3.4, 0.34, new Vector3(-(hw + 0.012), 1.12, -0.6), Math.PI / 2, liv.board, liv.ink),
    sign(scene, liv.side, 3.4, 0.34, new Vector3(hw + 0.012, 1.12, -0.6), -Math.PI / 2, liv.board, liv.ink),
    // the number plate, front and back (yellow: a commercial vehicle)
    sign(scene, [liv.plateText], 0.56, 0.13, new Vector3(0, 0.5, hl + 0.16), Math.PI, liv.plate, "#111111"),
    sign(scene, [liv.plateText], 0.56, 0.13, new Vector3(0, 0.55, -hl - 0.012), 0, liv.plate, "#111111"),
    // painted on the back, in the truck-art way: blow your horn, and (in Gujarati) drive slowly
    sign(scene, ["HORN PLEASE · OK", "ધીમે ચલાવો · हॉर्न दें"], 1.2, 0.3, new Vector3(0, 0.95, -hl - 0.008), 0, "#f2c230", "#a3161a"),
  ];
  const sameMat = boards.every((b) => b.material === boards[0].material);
  const lettering = sameMat ? Mesh.MergeMeshes(boards, true, true) : null;
  for (const b of lettering ? [lettering] : boards) {
    b.parent = root;
    b.isPickable = false;
  }

  // ---- lamps that light: brake, indicators (front, back, a repeater on each side), headlamps, roof markers, tube light
  const lamps: LampBox[] = [];
  for (const s of [-1, 1]) {
    lamps.push({ g: "brake", hex: "#ff2a1f", w: 0.21, h: 0.31, d: 0.02, x: s * 0.92, y: 0.86, z: -hl - 0.03 });
    const g = s < 0 ? "left" : "right";
    lamps.push({ g, hex: "#ffb02e", w: 0.13, h: 0.09, d: 0.02, x: s * 1.0, y: 0.98, z: hl + 0.03 });
    lamps.push({ g, hex: "#ffb02e", w: 0.21, h: 0.11, d: 0.02, x: s * 0.92, y: 1.08, z: -hl - 0.03 });
    lamps.push({ g, hex: "#ffb02e", w: 0.02, h: 0.06, d: 0.14, x: s * (hw + 0.012), y: 1.2, z: hl - 2.0 });
    lamps.push({ g: "head", hex: "#fffbe6", w: 0.23, h: 0.17, d: 0.02, x: s * 0.78, y: 0.8, z: hl + 0.045 });
    lamps.push({ g: "head", hex: "#ffb02e", w: 0.08, h: 0.05, d: 0.02, x: s * (hw - 0.12), y: D.roof + 0.06, z: hl + 0.01 });
    lamps.push({ g: "head", hex: "#ff3b2b", w: 0.08, h: 0.05, d: 0.02, x: s * (hw - 0.12), y: D.roof + 0.06, z: -hl - 0.01 });
  }
  if (!low) lamps.push({ g: "head", hex: "#eef6ff", w: 0.1, h: 0.02, d: hl * 2 - 1.95, x: 0, y: D.roof - 0.05, z: -0.35 });
  const lit = buildLamps(scene, root, lamps);

  return {
    root,
    wheels: merged.pivots.slice(0, 4),
    length: L,
    width: W,
    height: D.roof + 0.4,
    seat: { x: 0.62, y: D.floor + 0.53, z: hl - 1.22, grip: "wheel", gy: D.floor + 0.82, gz: hl - 0.62, tilt: 1.05, radius: 0.23, floor: D.floor },
    // the front leaf (hinged at the frame's front edge) folds forward, the back one back, both out from the side
    doors: doorPivots.map((p, i) => ({ pivot: p, open: i === 0 ? 2.75 : -2.75, k: 0 })),
    lamps: lit,
    cabin,
  };
}

/** The school bus: yellow with a brown band, "SCHOOL BUS / સ્કૂલ બસ" boards, the school's name along the sides. */
export function schoolBus(scene: Scene, name = "schoolBus", low = false): VehicleModel {
  return busModel(scene, name, {
    body: "#f1b40f",
    band: "#6e3b17",
    plate: "#f4d03f",
    plateText: "GJ 18 AT 2417",
    front: ["SCHOOL BUS · સ્કૂલ બસ"],
    back: ["SCHOOL BUS", "Ratnapur Vidyalaya"],
    side: ["RATNAPUR VIDYALAYA", "રત્નપુર વિદ્યાલય"],
    board: "#f1b40f",
    ink: "#3b1f0b",
    seat: "#7a4a24",
  }, low);
}

/**
 * The State Transport (S.T.) bus: the long red-and-cream intercity bus that stops at the bus stand on its way to
 * Ahmedabad, its destination on the board above the windscreen in Gujarati and English, a carrier on the roof.
 */
export function stBus(scene: Scene, name = "stBus", low = false): VehicleModel {
  return busModel(scene, name, {
    body: "#b3261e",
    band: "#efe6cf",
    plate: "#f4d03f",
    plateText: "GJ 18 Z 4721",
    front: ["અમદાવાદ · AHMEDABAD"],
    back: ["S.T. · એસ.ટી.", "GJ-RT · Ratnapur Depot"],
    side: ["RATNAPUR – AHMEDABAD", "રત્નપુર – અમદાવાદ · एक्सप्रेस"],
    board: "#1b1b1b",
    ink: "#ffd54f",
    seat: "#2f4a78",
    length: 10,
    carrier: true,
  }, low);
}
