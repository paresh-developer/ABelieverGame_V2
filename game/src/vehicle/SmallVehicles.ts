import { Mesh, MeshBuilder, Scene, TransformNode, Vector3 } from "@babylonjs/core";
import { sign } from "../core/helpers";
import { rigidMerge } from "../core/rigidMerge";
import { buildLamps, type LampBox } from "./Lamps";
import { C, boxP, loftBody, part, plateFor, vehicleMat, wheel, type VehicleModel } from "./VehicleModels";

/**
 * The town's two-wheelers and the school van, original designs in the spirit of everyday Indian traffic: a step-through
 * scooter, a commuter motorbike, and a boxy yellow van that takes children to school. Each body is one merged draw
 * (wheels are bones), plates on the sign atlas, lamps one draw only while lit.
 */

function lettering(scene: Scene, root: TransformNode, boards: Mesh[]) {
  const m = boards.every((b) => b.material === boards[0].material) ? Mesh.MergeMeshes(boards, true, true) : null;
  for (const b of m ? [m] : boards) {
    b.parent = root;
    b.isPickable = false;
  }
}

/** A scooter: front apron, floorboard, long seat over the engine cowl; the rider's feet on the floorboard. */
export function scooter(scene: Scene, colour: string, name = "scooter"): VehicleModel {
  const root = new TransformNode(name, scene);
  const B = (hex: string, w: number, h: number, d: number, x: number, y: number, z: number, em = 0) => boxP(scene, root, hex, w, h, d, x, y, z, em);
  // the apron and the leg shield, curving up to the handlebar
  const ap = B(colour, 0.42, 0.62, 0.08, 0, 0.62, 0.48);
  ap.rotation.x = -0.25;
  B("#1d1d1d", 0.36, 0.5, 0.02, 0, 0.62, 0.43).rotation.x = -0.25;
  B("#2a2a2a", 0.34, 0.05, 0.5, 0, 0.3, 0.12); // floorboard
  // the cowl over the engine, the seat on top, the grab rail behind
  const cowl = part(MeshBuilder.CreateCylinder("cowl", { diameterTop: 0.36, diameterBottom: 0.42, height: 0.72, tessellation: 10 }, scene), root, colour, 0, 0.52, -0.42);
  cowl.rotation.x = Math.PI / 2;
  cowl.scaling.set(1, 1, 0.8);
  B("#1b1b1b", 0.3, 0.09, 0.7, 0, 0.78, -0.36);
  B("#9aa0a6", 0.26, 0.03, 0.18, 0, 0.82, -0.78);
  // the head with its lamp and the handlebar, the mirrors on stalks
  B(colour, 0.3, 0.16, 0.2, 0, 1.0, 0.56);
  B("#fffbe8", 0.14, 0.09, 0.02, 0, 1.0, 0.67, 0.8);
  B("#222", 0.66, 0.035, 0.035, 0, 1.03, 0.52);
  for (const s of [-1, 1]) {
    B("#222", 0.015, 0.2, 0.015, s * 0.24, 1.14, 0.52);
    B("#1b1b1b", 0.1, 0.06, 0.02, s * 0.26, 1.25, 0.52);
    B("#d9811e", 0.05, 0.03, 0.03, s * 0.12, 0.96, 0.66);
  }
  B("#222", 0.06, 0.4, 0.06, 0, 0.45, 0.6); // the fork
  B(colour, 0.16, 0.05, 0.3, 0, 0.47, 0.62); // front mudguard
  B("#8c1014", 0.14, 0.06, 0.03, 0, 0.66, -0.8);
  const wheels = [wheel(scene, root, 0, 0.62, 0.24, 0.1, "#9aa0a6", 12), wheel(scene, root, 0, -0.58, 0.24, 0.1, "#9aa0a6", 12)];
  const merged = rigidMerge(scene, root, wheels);
  merged.mesh.material = vehicleMat(scene);
  lettering(scene, root, [sign(scene, [plateFor(name, "SC")], 0.24, 0.08, new Vector3(0, 0.56, -0.83), 0, "#f3f3ef", "#111111")]);
  const lamps: LampBox[] = [
    { g: "head", hex: "#fffbe6", w: 0.15, h: 0.1, d: 0.02, x: 0, y: 1.0, z: 0.685 },
    { g: "brake", hex: "#ff2a1f", w: 0.15, h: 0.07, d: 0.02, x: 0, y: 0.66, z: -0.82 },
    { g: "left", hex: "#ffb02e", w: 0.06, h: 0.04, d: 0.03, x: -0.12, y: 0.96, z: 0.68 },
    { g: "right", hex: "#ffb02e", w: 0.06, h: 0.04, d: 0.03, x: 0.12, y: 0.96, z: 0.68 },
  ];
  return {
    root,
    wheels: merged.pivots,
    length: 1.75,
    width: 0.72,
    height: 1.25,
    seat: { x: 0, y: 0.92, z: -0.22, grip: "bar", gy: 1.04, gz: 0.52, tilt: 0, radius: 0.28, floor: 0.32, astride: false },
    // the pillion behind: a woman rides side-saddle, her feet on the left foot-rest
    places: [{ x: 0, y: 0.92, z: -0.62, floor: 0.4, yaw: -Math.PI / 2, pillion: true }],
    lamps: buildLamps(scene, root, lamps),
  };
}

/** A commuter motorbike: tank, engine, long seat, round headlamp; the rider astride, feet on the pegs. */
export function motorbike(scene: Scene, colour: string, name = "bike"): VehicleModel {
  const root = new TransformNode(name, scene);
  const B = (hex: string, w: number, h: number, d: number, x: number, y: number, z: number, em = 0) => boxP(scene, root, hex, w, h, d, x, y, z, em);
  B(colour, 0.32, 0.2, 0.46, 0, 0.82, 0.22); // tank
  B("#1b1b1b", 0.28, 0.08, 0.72, 0, 0.78, -0.34); // seat
  B("#3a3d40", 0.26, 0.3, 0.42, 0, 0.45, 0.06); // engine
  B("#6b6f73", 0.2, 0.12, 0.2, 0, 0.32, 0.2);
  B(colour, 0.18, 0.18, 0.5, 0, 0.62, -0.58); // side panels and tail
  const ex = part(MeshBuilder.CreateCylinder("pipe", { diameter: 0.08, height: 0.75, tessellation: 8 }, scene), root, "#b9bec2", 0.16, 0.36, -0.36);
  ex.rotation.x = Math.PI / 2 - 0.12;
  // forks, the round headlamp in its nacelle, the bars, mirrors
  for (const s of [-1, 1]) B("#b9bec2", 0.03, 0.62, 0.03, s * 0.07, 0.62, 0.66);
  part(MeshBuilder.CreateCylinder("lampShell", { diameter: 0.2, height: 0.12, tessellation: 12 }, scene), root, "#1b1b1b", 0, 0.96, 0.78).rotation.x = Math.PI / 2;
  B("#222", 0.7, 0.03, 0.03, 0, 1.06, 0.6);
  for (const s of [-1, 1]) {
    B("#222", 0.015, 0.2, 0.015, s * 0.26, 1.16, 0.6);
    B("#1b1b1b", 0.1, 0.06, 0.02, s * 0.28, 1.27, 0.6);
    B("#d9811e", 0.06, 0.04, 0.04, s * 0.14, 0.92, 0.78);
    B("#d9811e", 0.06, 0.04, 0.04, s * 0.12, 0.7, -0.86);
  }
  B(colour, 0.14, 0.04, 0.34, 0, 0.62, 0.72); // front mudguard
  B("#8c1014", 0.12, 0.06, 0.03, 0, 0.72, -0.84);
  const wheels = [wheel(scene, root, 0, 0.72, 0.3, 0.1, "#b9bec2", 14), wheel(scene, root, 0, -0.68, 0.3, 0.12, "#b9bec2", 14)];
  const merged = rigidMerge(scene, root, wheels);
  merged.mesh.material = vehicleMat(scene);
  lettering(scene, root, [sign(scene, [plateFor(name, "MC")], 0.24, 0.08, new Vector3(0, 0.6, -0.86), 0, "#f3f3ef", "#111111")]);
  const lamps: LampBox[] = [
    { g: "head", hex: "#fffbe6", w: 0.15, h: 0.15, d: 0.02, x: 0, y: 0.96, z: 0.85 },
    { g: "brake", hex: "#ff2a1f", w: 0.13, h: 0.07, d: 0.02, x: 0, y: 0.72, z: -0.86 },
    { g: "left", hex: "#ffb02e", w: 0.07, h: 0.05, d: 0.05, x: -0.14, y: 0.92, z: 0.79 },
    { g: "left", hex: "#ffb02e", w: 0.07, h: 0.05, d: 0.05, x: -0.12, y: 0.7, z: -0.87 },
    { g: "right", hex: "#ffb02e", w: 0.07, h: 0.05, d: 0.05, x: 0.14, y: 0.92, z: 0.79 },
    { g: "right", hex: "#ffb02e", w: 0.07, h: 0.05, d: 0.05, x: 0.12, y: 0.7, z: -0.87 },
  ];
  return {
    root,
    wheels: merged.pivots,
    length: 2.0,
    width: 0.76,
    height: 1.25,
    seat: { x: 0, y: 0.9, z: -0.18, grip: "bar", gy: 1.07, gz: 0.6, tilt: 0, radius: 0.3, floor: 0.34, astride: true },
    places: [{ x: 0, y: 0.92, z: -0.58, floor: 0.36, pillion: true }],
    lamps: buildLamps(scene, root, lamps),
  };
}

/**
 * The school van: a boxy yellow van, "SCHOOL VAN · સ્કૂલ વાન" on a board on its roof, children on the benches inside
 * (seen through the glass), a yellow commercial plate.
 */
export function schoolVan(scene: Scene, name = "schoolVan", low = false): VehicleModel {
  const root = new TransformNode(name, scene);
  const yellow = C("#f2b90f");
  const shell = loftBody(
    scene,
    [
      { z: -1.8, hw: 0.72, yb: 0.3, belt: 0.95, top: 1.72, rw: 0.68, kind: "tail" },
      { z: -1.76, hw: 0.74, yb: 0.28, belt: 0.95, top: 1.78, rw: 0.7, kind: "rearglass" },
      { z: -1.7, hw: 0.75, yb: 0.28, belt: 0.95, top: 1.84, rw: 0.71, kind: "roof" },
      { z: 1.1, hw: 0.75, yb: 0.28, belt: 0.95, top: 1.84, rw: 0.71, kind: "roof" },
      { z: 1.22, hw: 0.75, yb: 0.28, belt: 0.95, top: 1.8, rw: 0.71, kind: "windshield" },
      { z: 1.55, hw: 0.74, yb: 0.3, belt: 0.92, top: 0.98, rw: 0.68, kind: "hood" },
      { z: 1.78, hw: 0.7, yb: 0.32, belt: 0.82, top: 0.82, rw: 0.6, kind: "nose" },
    ],
    yellow,
    false,
  );
  shell.parent = root;
  const B = (hex: string, w: number, h: number, d: number, x: number, y: number, z: number, em = 0) => boxP(scene, root, hex, w, h, d, x, y, z, em);
  // a brown band below the windows, bumpers, lamps (unlit), wheel arches by the wheels
  for (const s of [-1, 1]) {
    B("#6e3b17", 0.01, 0.1, 3.4, s * 0.755, 0.86, -0.1);
    B("#aeb9c1", 0.22, 0.12, 0.05, s * 0.5, 0.75, 1.78);
    B("#8c1014", 0.12, 0.22, 0.03, s * 0.62, 0.8, -1.81);
    B("#d9811e", 0.1, 0.05, 0.04, s * 0.62, 0.62, 1.78);
  }
  B("#1b1b1b", 1.5, 0.14, 0.12, 0, 0.36, 1.82);
  B("#1b1b1b", 1.5, 0.14, 0.12, 0, 0.36, -1.84);
  // inside: floor, the driver's seat and the benches for the children
  B("#2a2522", 1.4, 0.04, 3.0, 0, 0.36, -0.2);
  const benchCol = "#6b3a1f";
  for (const z of [-0.2, -1.15]) {
    B(benchCol, 1.36, 0.1, 0.4, 0, 0.62, z);
    B(benchCol, 1.36, 0.44, 0.08, 0, 0.88, z - 0.22);
  }
  B(benchCol, 0.5, 0.1, 0.42, 0.36, 0.62, 0.72);
  B(benchCol, 0.5, 0.5, 0.08, 0.36, 0.9, 0.5);
  B(benchCol, 0.5, 0.1, 0.42, -0.36, 0.62, 0.72);
  B("#1c1c1d", 1.4, 0.16, 0.3, 0, 1.0, 1.32);
  // a grille of bars across the side windows (the children can't lean out)
  if (!low) for (const s of [-1, 1]) for (const y of [1.2, 1.45]) B("#c9ccce", 0.02, 0.02, 2.5, s * 0.72, y, -0.4);
  // the board's stand on the roof
  B("#2a2b2d", 1.0, 0.1, 0.06, 0, 1.88, 1.1);
  const wheels = [
    wheel(scene, root, -0.66, 1.15, 0.28, 0.18),
    wheel(scene, root, 0.66, 1.15, 0.28, 0.18),
    wheel(scene, root, -0.66, -1.15, 0.28, 0.18),
    wheel(scene, root, 0.66, -1.15, 0.28, 0.18),
  ];
  const glass = (shell.metadata as { glass?: Mesh })?.glass;
  if (glass) glass.parent = root;
  const merged = rigidMerge(scene, root, wheels, glass ? [glass] : []);
  merged.mesh.material = vehicleMat(scene);
  lettering(scene, root, [
    sign(scene, ["SCHOOL VAN · સ્કૂલ વાન"], 1.2, 0.22, new Vector3(0, 2.0, 1.12), Math.PI, "#f2b90f", "#3b1f0b"),
    sign(scene, ["SCHOOL VAN · સ્કૂલ વાન"], 1.2, 0.22, new Vector3(0, 2.0, 1.08), 0, "#f2b90f", "#3b1f0b"),
    sign(scene, ["STUDENTS ON BOARD", "ધીમે ચલાવો"], 0.9, 0.24, new Vector3(0, 0.62, -1.82), 0, "#f2b90f", "#a3161a"),
    sign(scene, [plateFor(name, "AV")], 0.46, 0.11, new Vector3(0, 0.46, 1.89), Math.PI, "#f4d03f", "#111111"),
    sign(scene, [plateFor(name, "AV")], 0.46, 0.11, new Vector3(0, 0.46, -1.91), 0, "#f4d03f", "#111111"),
  ]);
  const lamps: LampBox[] = [];
  for (const s of [-1, 1]) {
    lamps.push({ g: "brake", hex: "#ff2a1f", w: 0.13, h: 0.23, d: 0.02, x: s * 0.62, y: 0.8, z: -1.83 });
    lamps.push({ g: s < 0 ? "left" : "right", hex: "#ffb02e", w: 0.11, h: 0.06, d: 0.03, x: s * 0.62, y: 0.62, z: 1.8 });
    lamps.push({ g: s < 0 ? "left" : "right", hex: "#ffb02e", w: 0.13, h: 0.06, d: 0.02, x: s * 0.62, y: 0.97, z: -1.83 });
    lamps.push({ g: "head", hex: "#fffbe6", w: 0.2, h: 0.1, d: 0.02, x: s * 0.5, y: 0.75, z: 1.81 });
  }
  return {
    root,
    wheels: merged.pivots,
    length: 3.7,
    width: 1.5,
    height: 2.1,
    seat: { x: 0.36, y: 0.72, z: 0.66, grip: "wheel", gy: 1.08, gz: 1.12, tilt: 0.7, radius: 0.18, floor: 0.38 },
    places: [
      { x: -0.36, y: 0.72, z: 0.66, floor: 0.38 },
      ...[-0.2, -1.15].flatMap((z) => [-0.45, 0, 0.45].map((x) => ({ x, y: 0.72, z: z + 0.02, floor: 0.38 }))),
    ],
    lamps: buildLamps(scene, root, lamps),
  };
}
