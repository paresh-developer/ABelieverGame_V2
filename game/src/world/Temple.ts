import {
  AbstractMesh,
  Color3,
  Color4,
  Constants,
  Material,
  Mesh,
  MeshBuilder,
  ParticleSystem,
  PointLight,
  Quaternion,
  Scene,
  StandardMaterial,
  Texture,
  TransformNode,
  Vector3,
  VertexBuffer,
  VertexData,
} from "@babylonjs/core";
import { box, collider, cyl, mat, sign, sphere } from "../core/helpers";
import { Atmosphere } from "../core/Atmosphere";
import { FLOOR } from "../puja/place";
import { Grime } from "./Grime";
import { POI, TEMPLE } from "./layout";
import { buildShivaMurti } from "./ShivaMurti";
import { Stairs } from "./Stairs";
import { CARVE, carveAtlas, jala, marks, sanctumFloor, sanctumWall, softDot } from "./TempleArt";

/** The courtyard's marble slabs: their top over the ground (the benches there stand on them). */
export const COURTYARD_Y = 0.06;

/**
 * The Ratneshwar Mahadev mandir: a North Indian Nagara temple in the Solanki (Maru-Gurjara) manner
 * of Gujarat, built from primitives and procedural textures.
 *
 * Outside: a walled compound entered through a carved torana gate; a jagati plinth with its
 * moulding bands (khura, padma, gajathara elephants, ratna, kapota); stairs with elephants at
 * their foot; a pillared mandapa with kakshasana seat-backs and a pyramidal samvarana roof of
 * bell-tiers (ghanta) under a kalash; the garbhagriha's walls with base mouldings, niches and a
 * cornice; and a curvilinear shikhara with urushringas climbing its faces, karna-shringas at its
 * corners, a shukanasa over the mandapa, bhumi-amalakas, the ribbed amalaka, gold kalash and the
 * saffron dhvaja. Nandi faces the sanctum, a brass tortoise between them; a deepstambha (lit at
 * dusk), a shoe stand and water taps by the gate.
 *
 * Inside: the garbhagriha is three steps down from the mandapa, entered through a carved doorway
 * (three jamb bands, the inner one brass, a sindoor Ganesha on the lintel, dvarapalas either side,
 * the wooden doors standing open). Soot-dark walls with bhasma and kumkum marks, worn marble floor,
 * the Shivling on its jaladhari (ShivaMurti), a copper kalash dripping on it, brass samai lamps and
 * lamps in wall niches, incense smoke. Its surfaces carry their lamplight in vertex colours (baked
 * once, here), so the sanctum is warm and dim at any hour without adding lights a phone must pay for.
 *
 * At dusk the temple's stone takes a warm floodlit glow, the mandapa's hanging lamps light its
 * ceiling, and the deepstambha's lamps come on (one observer, a few colour uniforms).
 */
export interface TempleDeps {
  cast: (m: AbstractMesh) => AbstractMesh;
  diyas: Mesh[];
  lamps: PointLight[];
  grime: Grime;
  low: boolean;
}

/** Weathered stone colours (tinting pale textures). */
const SAND = "#d3b086";
const SAND_SHADE = "#b99670";
const SAND_DEEP = "#8f7254";
const MARBLE = "#e6ddcc";
const BASALT = "#46413c";

type Lamp = { p: Vector3; c: Color3; r: number; i: number };

export function buildTemple(scene: Scene, d: TempleDeps) {
  const { cast, diyas, lamps, grime, low } = d;
  const C = TEMPLE.compound;
  const P = TEMPLE.platform;
  const G = TEMPLE.garbha;
  const H = P.h;

  // ------------------------------------------------------------------ materials
  const glowMats: { m: StandardMaterial; c: Color3; base: number; k: number }[] = [];
  const stoneTex = grime.stoneTex;
  const own = (name: string, hex: string, tx?: Texture, spec = 0.04) => {
    const m = new StandardMaterial(name, scene);
    m.diffuseColor = Color3.FromHexString(hex);
    if (tx) m.diffuseTexture = tx;
    m.specularColor = new Color3(spec, spec, spec);
    return m;
  };
  /** Floodlit at dusk: the stone warms (emissive) as Atmosphere.dark rises. */
  const flood = (m: StandardMaterial, k = 1) => {
    glowMats.push({ m, c: new Color3(0.33, 0.21, 0.11), base: 0, k });
    return m;
  };
  const stone = flood(own("tStone", SAND, stoneTex));
  const stoneShade = flood(own("tStoneShade", SAND_SHADE, stoneTex));
  const stoneDeep = flood(own("tStoneDeep", SAND_DEEP, stoneTex), 0.7);
  const marble = flood(own("tMarble", MARBLE, stoneTex, 0.12), 0.8);
  const carveTex = carveAtlas(scene);
  const carve = flood(own("tCarve", SAND, carveTex));
  const carveMarble = flood(own("tCarveMarble", MARBLE, carveTex, 0.1), 0.8);
  const jalaTex = jala(scene);
  const jalaMat = flood(own("tJala", "#d2ab82", jalaTex), 1.1);
  const gold = own("tGold", "#d4a536", undefined, 0.7);
  gold.emissiveColor = new Color3(0.22, 0.15, 0.04);
  gold.specularPower = 48;
  const brass = own("tBrass", "#b98a2c", undefined, 0.6);
  brass.emissiveColor = new Color3(0.16, 0.1, 0.03);
  brass.specularPower = 56;
  const copper = own("tCopper", "#a8592f", undefined, 0.5);
  copper.emissiveColor = new Color3(0.14, 0.06, 0.03);
  const basalt = own("tBasalt", BASALT, undefined, 0.2);
  basalt.specularPower = 22;
  basalt.emissiveColor = new Color3(0.08, 0.072, 0.064);
  const wood = own("tWood", "#5a3a22", undefined, 0.08);
  const sindoor = own("tSindoor", "#e0521a", undefined, 0.2);
  sindoor.emissiveColor = new Color3(0.25, 0.08, 0.02);
  const flameMat = new StandardMaterial("tFlame", scene);
  flameMat.disableLighting = true;
  flameMat.emissiveColor = new Color3(1.9, 1.15, 0.35);
  flameMat.diffuseColor = Color3.Black();
  // the deepstambha's lamps: unseen by day (alpha 0), lit at dusk
  const stambhaFlame = flameMat.clone("tStambhaFlame");
  stambhaFlame.alpha = 0;

  // lamplit interiors (vertex-coloured: every mesh with these carries its baked light)
  const baked = new Set<Material>();
  const bakedMat = (name: string, hex: string, tx: Texture, emissive: Color3, spec = 0.05) => {
    const m = own(name, hex, tx, spec);
    m.emissiveColor = emissive;
    m.backFaceCulling = false;
    baked.add(m);
    return m;
  };
  const wallTex = sanctumWall(scene);
  const floorTex = sanctumFloor(scene);
  const inWall = bakedMat("tInWall", "#3c322a", wallTex, new Color3(0.52, 0.38, 0.27));
  const inFloor = bakedMat("tInFloor", "#6a6258", floorTex, new Color3(0.5, 0.44, 0.38), 0.3);
  inFloor.specularPower = 64;
  const inStone = bakedMat("tInStone", "#5a4a3a", stoneTex, new Color3(0.42, 0.31, 0.22));
  const marksTex = marks(scene);
  const inMarks = bakedMat("tInMarks", "#555555", marksTex, new Color3(0.7, 0.6, 0.52));
  inMarks.useAlphaFromDiffuseTexture = true;
  inMarks.transparencyMode = Material.MATERIAL_ALPHABLEND;
  inMarks.zOffset = -2;
  // the mandapa's ceiling: lit by its hanging lamps, more as the light outside fails
  const ceil = bakedMat("tCeil", SAND_SHADE, stoneTex, new Color3(0.3, 0.22, 0.15));
  const ceilCarve = bakedMat("tCeilCarve", SAND, carveTex, new Color3(0.3, 0.22, 0.15));
  for (const m of [ceil, ceilCarve]) glowMats.push({ m, c: new Color3(0.42, 0.29, 0.17), base: 0.28, k: 0.75 });

  // ------------------------------------------------------------------ mesh helpers
  /** Box by bottom centre, in a material, world UVs (stone tiles every `tile` m). */
  const B = (m: Material, w: number, h: number, dp: number, x: number, y: number, z: number, tile = 2) => {
    const b = box(scene, "#ffffff", w, h, dp, x, y, z);
    b.material = m;
    Grime.boxUV(b, tile);
    return b;
  };
  /** A carved band: a box whose side faces show one row of the carve atlas. */
  const band = (m: Material, row: number, w: number, h: number, dp: number, x: number, y: number, z: number, tile = 1.6) => {
    const b = box(scene, "#ffffff", w, h, dp, x, y, z);
    b.material = m;
    bandUV(b, row, tile);
    return b;
  };
  const C3 = (hex: string, m: Material, dT: number, dB: number, h: number, x: number, y: number, z: number, tess = 12) => {
    const c = cyl(scene, hex, dT, dB, h, x, y, z, tess);
    c.material = m;
    return c;
  };
  const lathe = (name: string, shape: [number, number][], m: Material, x: number, y: number, z: number, tess = 16) => {
    const l = MeshBuilder.CreateLathe(name, { shape: shape.map(([r, h]) => new Vector3(r, h, 0)), tessellation: tess, closed: true }, scene);
    l.position.set(x, y, z);
    l.material = m;
    return l;
  };
  const flame = (x: number, y: number, z: number, s = 1, flicker = true) => {
    const f = MeshBuilder.CreateSphere(flicker ? "diya" : "tFlameMesh", { diameter: 0.09 * s, segments: 4 }, scene);
    f.scaling.y = 1.5;
    f.position.set(x, y + 0.06 * s, z);
    f.material = flameMat;
    if (flicker) diyas.push(f);
    return f;
  };
  /** A small brass oil lamp (diya) with its flame. */
  const diyaLamp = (x: number, y: number, z: number, flicker = true) => {
    lathe("tDiya", [[0, 0], [0.05, 0.005], [0.075, 0.03], [0.07, 0.04], [0, 0.03]], brass, x, y, z, 10);
    flame(x, y + 0.02, z, 1, flicker);
  };

  // ================================================================== compound wall and gate
  const wallH = 1.5;
  const gh = TEMPLE.gateHalf;
  const sideW = (C.x1 - C.x0) / 2 - gh;
  const walls: [number, number, number, number][] = [
    [C.x1 - C.x0, 0.5, 0, C.z1],
    [0.5, C.z1 - C.z0, C.x0, (C.z0 + C.z1) / 2],
    [0.5, C.z1 - C.z0, C.x1, (C.z0 + C.z1) / 2],
    [sideW, 0.5, C.x0 + sideW / 2, C.z0],
    [sideW, 0.5, C.x1 - sideW / 2, C.z0],
  ];
  const capMat = own("tWallCap", "#b8743a", stoneTex);
  for (const [w, dp, x, z] of walls) {
    const m = B(stoneShade, w, wallH, dp, x, 0, z, 2);
    m.name = "templeWall";
    collider(scene, w, wallH, dp, x, 0, z);
    cast(m);
    B(capMat, w + 0.12, 0.14, dp + 0.18, x, wallH, z, 1.5);
  }

  // torana gate: carved pillars, a cusped arch, the beam with the temple's name, three spirelets
  for (const sx of [-1, 1]) {
    const x = sx * (gh + 0.45);
    collider(scene, 0.9, 5, 0.9, x, 0, C.z0);
    band(carve, CARVE.padma, 1.2, 0.5, 1.2, x, 0, C.z0, 1.2);
    cast(B(stone, 0.86, 3.8, 0.86, x, 0.5, C.z0, 1.5));
    for (const y of [1.3, 2.6]) band(carve, CARVE.ghanta, 0.94, 0.32, 0.94, x, y, C.z0, 1.2);
    band(carve, CARVE.ratna, 1.15, 0.3, 1.15, x, 4.3, C.z0, 1.2);
  }
  cast(B(stone, 2 * gh + 2.4, 1.2, 1.2, 0, 4.6, C.z0));
  band(carve, CARVE.gaja, 2 * gh + 2.5, 0.34, 1.26, 0, 4.6, C.z0, 1.4);
  band(carve, CARVE.ratna, 2 * gh + 2.9, 0.22, 1.45, 0, 5.8, C.z0, 1.2);
  sign(scene, ["શ્રી રત્નેશ્વર મહાદેવ", "Shri Ratneshwar Mahadev Mandir"], 6.6, 0.8, new Vector3(0, 5.39, C.z0 - 0.62), 0, "#7a2e08");
  // cusped (multi-lobed) arch under the beam
  {
    const lobes = 5;
    const x0 = -gh + 0.05;
    const lw = (2 * gh - 0.1) / lobes;
    const pts: Vector3[] = [];
    for (let i = 0; i < lobes; i++) {
      for (let k = 0; k <= 10; k++) {
        const a = (k / 10) * Math.PI;
        const dip = i === Math.floor(lobes / 2) ? 0.5 : 0.36;
        pts.push(new Vector3(x0 + i * lw + (1 - Math.cos(a)) * (lw / 2), 4.6 - Math.sin(a) * dip, C.z0 - 0.3));
      }
    }
    const arch = MeshBuilder.CreateTube("tArch", { path: pts, radius: 0.085, tessellation: 6 }, scene);
    arch.material = stoneShade;
    // marigold and mango-leaf toran, sagging a little below it
    for (let i = 0; i <= 20; i++) {
      const u = i / 20;
      const x = -gh + 0.2 + u * (2 * gh - 0.4);
      const y = 4.45 - Math.sin(u * Math.PI) * 0.32;
      sphere(scene, i % 2 ? "#e8890f" : "#f2b705", 0.17, x, y, C.z0 - 0.66, 4);
      if (i % 2 === 0) {
        const leaf = sphere(scene, "#3f7a2a", 0.2, x, y - 0.2, C.z0 - 0.66, 4);
        leaf.scaling.set(0.45, 1.4, 0.15);
      }
    }
  }
  for (const [x, s] of [
    [-3.6, 0.7],
    [0, 1],
    [3.6, 0.7],
  ] as [number, number][]) {
    cast(spire(scene, jalaMat, { cx: x, cz: C.z0, y0: 6.02, wx: 1.5 * s, wz: 1.2 * s, h: 2.4 * s, plan: PLAN_TRI, rings: low ? 5 : 7, a: 0.62, p: 1.4, tile: 0.9 }));
    const top = 6.02 + 2.4 * s;
    amalaka(scene, stoneShade, x, top, C.z0, 0.42 * s, 0.24 * s, low ? 10 : 14);
    lathe("tKalash", kalashShape(0.22 * s), gold, x, top + 0.22 * s, C.z0, 10);
  }

  // ================================================================== courtyard
  const pav = MeshBuilder.CreateBox("courtyard", { width: C.x1 - C.x0 - 0.6, height: 0.04, depth: C.z1 - C.z0 - 0.6 }, scene);
  pav.position.set(0, COURTYARD_Y - 0.02, (C.z0 + C.z1) / 2);
  pav.material = grime.courtyard; // worn marble slabs, petals, oil and kumkum
  Grime.planarUV(pav, 3);
  // solid, so whoever walks on the courtyard walks on its slabs (on the ground under them, Arjun's feet were 6 cm
  // into the marble)
  collider(scene, C.x1 - C.x0 - 0.6, COURTYARD_Y, C.z1 - C.z0 - 0.6, 0, 0, (C.z0 + C.z1) / 2).name = "courtyardFloor";

  // ================================================================== jagati (plinth) and stairs
  {
    // the garbhagriha's floor lies three steps down inside its walls: the plinth's solid is cut round it, and the
    // sanctum has its own floor and a ramp down its steps (one solid block, whoever went in walked 45 cm over the
    // floor, and Arjun sitting at the puja was pushed back up onto it)
    const ix = G.w / 2 - G.wall, iz0 = G.z0 + G.wall, iz1 = G.z1 - G.wall, fl = H - G.drop;
    collider(scene, P.x1 - P.x0, H, iz0 - P.z0, (P.x0 + P.x1) / 2, 0, (P.z0 + iz0) / 2).name = "templeJagati";
    collider(scene, P.x1 - P.x0, H, P.z1 - iz1, (P.x0 + P.x1) / 2, 0, (iz1 + P.z1) / 2).name = "templeJagati";
    collider(scene, -ix - P.x0, H, iz1 - iz0, (P.x0 - ix) / 2, 0, (iz0 + iz1) / 2).name = "templeJagati";
    collider(scene, P.x1 - ix, H, iz1 - iz0, (ix + P.x1) / 2, 0, (iz0 + iz1) / 2).name = "templeJagati";
    collider(scene, 2 * ix, fl, iz1 - iz0, 0, 0, (iz0 + iz1) / 2).name = "templeJagati";
    const run = 0.9, drop = H - fl, len = Math.hypot(run, drop), tilt = Math.atan2(drop, run);
    collider(scene, 2.4, 0.2, len, 0, (H + fl) / 2 - 0.1 / Math.cos(tilt) - 0.1, iz0 + run / 2, tilt).name = "templeRamp";
  }
  const stairHalf = 2.5;
  // moulding stack (bottom to top): [y0, height, outset, material, carve row or -1]
  const mould: [number, number, number, Material, number][] = [
    [0, 0.18, 0.18, stoneDeep, -1], // khura
    [0.18, 0.22, 0.12, carve, CARVE.padma], // kumbha with lotus petals
    [0.4, 0.08, 0.02, stoneShade, -1],
    [0.48, 0.3, 0.09, carve, CARVE.gaja], // gajathara
    [0.78, 0.1, 0.0, stoneShade, -1],
    [0.88, 0.18, 0.13, carve, CARVE.ratna], // kapota
    [1.06, 0.14, 0.05, stone, -1],
  ];
  const W = P.x1 - P.x0;
  const D = P.z1 - P.z0;
  const zc = (P.z0 + P.z1) / 2;
  for (const [y0, h, o, m, row] of mould) {
    const piece = (w: number, dp: number, x: number, z: number) => {
      const b = row >= 0 ? band(m, row, w, h, dp, x, y0, z) : B(m, w, h, dp, x, y0, z);
      cast(b);
    };
    const t = 0.4;
    piece(t, D + 2 * o, -(W / 2 + o - t / 2), zc); // west
    piece(t, D + 2 * o, W / 2 + o - t / 2, zc); // east
    piece(W + 2 * o - 2 * t, t, 0, P.z1 + o - t / 2); // back
    // the front is cut by the stairs
    const fw = W / 2 + o - t - stairHalf;
    piece(fw, t, -(stairHalf + fw / 2), P.z0 - o + t / 2);
    piece(fw, t, stairHalf + fw / 2, P.z0 - o + t / 2);
  }
  // the deck: worn marble slabs on the mandapa and the pradakshina path (not over the sanctum)
  const deck = (w: number, dp: number, x: number, z: number) => {
    const s = MeshBuilder.CreateBox("tDeck", { width: w, height: 0.06, depth: dp }, scene);
    s.position.set(x, H - 0.03, z);
    s.material = grime.courtyard;
    Grime.planarUV(s, 2.2);
  };
  deck(W, G.z0 + G.wall - P.z0, 0, (P.z0 + G.z0 + G.wall) / 2);
  deck(W, P.z1 - G.z1, 0, (G.z1 + P.z1) / 2);
  for (const sx of [-1, 1]) deck(W / 2 - G.w / 2, G.z1 - G.z0 - G.wall, sx * (G.w / 2 + (W / 2 - G.w / 2) / 2), (G.z0 + G.wall + G.z1) / 2);
  // marble stairs, with sloping balustrades and an elephant at each side of their foot: seven steps of 17 cm on
  // 34 cm treads (a comfortable temple stair; four 30 cm steps had people climbing as if up a ladder). The flight
  // is registered with Stairs so feet land on the treads (the physics walks a ramp over them).
  const steps = 7;
  const run = 2.4;
  const tread = run / steps;
  for (let i = 0; i < steps; i++) {
    const sh = (H / steps) * (i + 1);
    const z = P.z0 - tread * (steps - i) + tread / 2;
    B(marble, 2 * stairHalf, sh, tread, 0, 0, z, 1.2);
    for (const sx of [-1, 1]) cast(B(stoneShade, 0.45, sh + 0.45, tread, sx * (stairHalf + 0.22), 0, z, 1.2));
  }
  Stairs.add({ axis: "z", a0: P.z0 - run, a1: P.z0, c0: -stairHalf, c1: stairHalf, y0: 0, y1: H, n: steps });
  for (const sx of [-1, 1]) collider(scene, 0.45, H + 0.45, run, sx * (stairHalf + 0.22), 0, P.z0 - run / 2);
  const rampLen = run + 0.4;
  const angle = Math.atan2(H, rampLen);
  collider(scene, 2 * stairHalf, 0.2, Math.hypot(rampLen, H), 0, H / 2 - 0.15, P.z0 - rampLen / 2, -angle).name = "templeRamp";
  for (const sx of [-1, 1]) elephant(scene, stoneShade, sx * 3.45, 1.95, cast);

  // diyas along the platform edge
  for (let i = 0; i < 14; i++) {
    const side = i % 2 ? 1 : -1;
    const z = P.z0 + 0.5 + Math.floor(i / 2) * 2.2;
    const dm = MeshBuilder.CreateSphere("diya", { diameter: 0.16, segments: 4 }, scene);
    dm.scaling.y = 1.5;
    dm.position.set(side * (P.x1 - 0.3), H + 0.12, z);
    dm.material = mat(scene, "#ffb000", { emissive: 1 });
    diyas.push(dm);
    cyl(scene, "#8e4b1e", 0.22, 0.14, 0.08, side * (P.x1 - 0.3), H, z, 8);
  }

  // ================================================================== mandapa
  const mz0 = 5.5;
  const mz1 = 13;
  const mzs = [mz0, (mz0 * 2 + mz1) / 3, (mz0 + mz1 * 2) / 3, mz1];
  const mx = 4.6;
  const pillarH = 3.6;
  const beamY = H + pillarH;
  for (const x of [-mx, mx]) for (const z of mzs) pillar(x, z);
  function pillar(x: number, z: number) {
    collider(scene, 0.62, pillarH, 0.62, x, H, z);
    let y = H;
    const put = (m: Mesh, h: number) => {
      y += h;
      return m;
    };
    cast(put(band(carveMarble, CARVE.padma, 0.8, 0.35, 0.8, x, y, z, 0.9), 0.35)); // kumbhi
    cast(put(B(marble, 0.56, 1.0, 0.56, x, y, z, 1), 1.0)); // square shaft
    band(carveMarble, CARVE.ghanta, 0.6, 0.22, 0.6, x, y - 0.4, z, 0.9);
    cast(put(C3("#fff", marble, 0.54, 0.56, 0.85, x, y, z, 8), 0.85)); // octagonal
    put(C3("#fff", marble, 0.62, 0.62, 0.1, x, y, z, 16), 0.1);
    cast(put(C3("#fff", marble, 0.48, 0.52, 0.7, x, y, z, 16), 0.7)); // round
    put(C3("#fff", carveMarble, 0.66, 0.5, 0.15, x, y, z, 16), 0.15); // padma capital
    // bracket capital (bharana), crossed
    B(stone, 1.15, 0.25, 0.34, x, y, z, 1);
    put(B(stone, 0.34, 0.25, 1.15, x, y, z, 1), 0.25);
    put(B(stone, 0.72, 0.2, 0.72, x, y, z, 1), 0.2);
  }
  // beams on the pillars, and the roof deck
  for (const x of [-mx, mx]) cast(band(carve, CARVE.ratna, 0.55, 0.35, mz1 - mz0 + 0.55, x, beamY, (mz0 + mz1) / 2, 1.4));
  for (const z of [mz0, mz1]) band(carve, CARVE.ratna, 2 * mx + 0.55, 0.35, 0.55, 0, beamY, z, 1.4);
  const roofY = beamY + 0.35;
  const mcz = (mz0 + mz1) / 2;
  const rW = 10.6;
  const rD = mz1 - mz0 + 1.4;
  cast(B(stone, rW, 0.35, rD, 0, roofY, mcz));
  // chhajja: the sloping eave round the roof
  for (const [w, dp, x, z, ax, s] of [
    [rW + 1.6, 0.95, 0, mcz - rD / 2 - 0.35, "x", -1],
    [rW + 1.6, 0.95, 0, mcz + rD / 2 + 0.35, "x", 1],
    [0.95, rD, -rW / 2 - 0.35, mcz, "z", -1],
    [0.95, rD, rW / 2 + 0.35, mcz, "z", 1],
  ] as [number, number, number, number, "x" | "z", number][]) {
    const e = B(stoneShade, w, 0.09, dp, x, roofY + 0.05, z, 1.5);
    if (ax === "x") e.rotation.x = s * 0.42;
    else e.rotation.z = -s * 0.42;
    cast(e);
  }
  // samvarana: tiers of bell-rows climbing to a great ghanta and kalash
  band(carve, CARVE.ghanta, rW - 0.3, 0.45, rD - 0.3, 0, roofY + 0.35, mcz, 1.4);
  const tiers = low ? 5 : 6;
  let ty = roofY + 0.8;
  for (let i = 0; i < tiers; i++) {
    const f = 1 - i * 0.135;
    const tw = (rW - 1.2) * f;
    const td = (rD - 1.2) * f;
    cast(B(i % 2 ? stoneShade : stone, tw, 0.42, td, 0, ty, mcz, 1.5));
    B(stoneDeep, tw + 0.16, 0.08, td + 0.16, 0, ty + 0.34, mcz, 1.5);
    const gs = 0.36 * (1 - i * 0.08);
    const spots: [number, number][] = [];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) spots.push([(sx * tw) / 2, mcz + (sz * td) / 2]);
    if (!low) for (const s of [-1, 1]) spots.push([0, mcz + (s * td) / 2], [(s * tw) / 2, mcz]);
    for (const [gx, gz] of spots) lathe("tGhanta", ghantaShape(gs), stoneShade, gx, ty + 0.42, gz, 8);
    ty += 0.5;
  }
  lathe("tGhantaTop", ghantaShape(1.25), stone, 0, ty, mcz, 20);
  amalaka(scene, stoneShade, 0, ty + 1.45, mcz, 0.55, 0.3, 14);
  lathe("tKalash", kalashShape(0.38), gold, 0, ty + 1.75, mcz, 14);

  // kakshasana: seat-backs on the sides (the middle bay stays open as a side door)
  for (const sx of [-1, 1]) {
    for (const [za, zb] of [
      [mzs[0], mzs[1]],
      [mzs[2], mzs[3]],
    ]) {
      const len = zb - za - 0.6;
      const z = (za + zb) / 2;
      const x = sx * mx;
      band(carve, CARVE.padma, 0.24, 0.45, len, x, H, z, 1.2);
      B(stone, 0.42, 0.08, len, x - sx * 0.06, H + 0.45, z, 1.2);
      const back = B(stoneShade, 0.1, 0.62, len, x + sx * 0.12, H + 0.5, z, 1.2);
      back.rotation.z = -sx * 0.3;
      collider(scene, 0.4, 1.15, len, x, H, z);
    }
  }
  // a cusped toran between the front pillars, under the beam
  {
    const pts: Vector3[] = [];
    const lobes = 7;
    const x0 = -mx + 0.35;
    const lw = (2 * (mx - 0.35)) / lobes;
    for (let i = 0; i < lobes; i++)
      for (let k = 0; k <= 8; k++) {
        const a = (k / 8) * Math.PI;
        pts.push(new Vector3(x0 + i * lw + (1 - Math.cos(a)) * (lw / 2), beamY - Math.sin(a) * 0.32, mz0 - 0.1));
      }
    MeshBuilder.CreateTube("tToran", { path: pts, radius: 0.07, tessellation: 6 }, scene).material = stoneShade;
  }

  // ceiling: a carved vitana (stepped rings and a lotus pendant), lit by four hanging lamps
  const ceilY = roofY - 0.005;
  const hang: Lamp[] = [];
  for (const sx of [-1, 1])
    for (const z of [7.2, 11.3]) {
      const p = new Vector3(sx * 2.3, H + 2.75, z);
      hang.push({ p, c: new Color3(1, 0.66, 0.32), r: 2.6, i: 1.1 });
      // chain, brass lamp bowl with five wicks
      C3("#fff", brass, 0.012, 0.012, ceilY - p.y - 0.1, p.x, p.y + 0.1, p.z, 4);
      lathe("tHangLamp", [[0, 0], [0.12, 0.02], [0.2, 0.07], [0.19, 0.1], [0, 0.08]], brass, p.x, p.y - 0.05, p.z, 12);
      flame(p.x, p.y + 0.04, p.z, 1.2);
      for (let k = 0; k < 4; k++) flame(p.x + Math.cos(k * 1.57) * 0.15, p.y + 0.03, p.z + Math.sin(k * 1.57) * 0.15, 0.8, false);
    }
  const mandapaLamps: Lamp[] = [...hang, { p: new Vector3(0, H + 1.5, mcz), c: new Color3(0.5, 0.42, 0.34), r: 4.5, i: 0.6 }];
  const ceiling = panel(scene, new Vector3(0, ceilY, mcz), new Vector3(1, 0, 0), new Vector3(0, 0, 1), 2 * mx + 0.6, mz1 - mz0 + 0.6, 10, 9);
  ceiling.material = ceil;
  setPlanarUV(ceiling, 1.6);
  for (const [dd, y] of [
    [5.4, 0.12],
    [4.2, 0.24],
    [3.0, 0.36],
  ] as [number, number][]) {
    const ring = C3("#fff", ceilCarve, dd, dd, 0.12, 0, ceilY - y, mcz, 24);
    ring.name = "tVitana";
    bandUV(ring, CARVE.padma, 0.7);
  }
  const pend = lathe("tPendant", [[0, 0], [0.5, -0.05], [0.42, -0.22], [0.22, -0.4], [0.08, -0.6], [0, -0.66]], ceilCarve, 0, ceilY - 0.36, mcz, 16);
  pend.name = "tVitana";

  // bells: the great bell at the door of the mandapa (rung by devotees) and two small ones beside it
  const bellBeam = B(wood, 2.4, 0.15, 0.15, 0, H + 3.25, 5.2, 1);
  bellBeam.name = "bellBeam";
  for (const x of [-1.05, 1.05]) C3("#fff", brass, 0.02, 0.02, ceilY - (H + 3.4), x, H + 3.4, 5.2, 4);
  const bell = MeshBuilder.CreateLathe("templeBell", { shape: bellShape(0.3).map(([r, h]) => new Vector3(r, h, 0)), tessellation: 16, closed: true }, scene);
  bell.position.set(0, H + 2.7, 5.2);
  bell.setPivotPoint(new Vector3(0, 0.45, 0));
  bell.material = mat(scene, "#d9a520", { spec: 0.6 });
  cast(bell);
  C3("#fff", brass, 0.03, 0.03, 0.12, 0, H + 3.13, 5.2, 6);
  for (const x of [-0.7, 0.7]) {
    C3("#fff", brass, 0.012, 0.012, 0.3, x, H + 2.95, 5.2, 4);
    lathe("tBellSmall", bellShape(0.13), brass, x, H + 2.72, 5.2, 12);
  }
  // three bells at the sanctum door, hung from a bracket under the lintel wall
  B(wood, 1.6, 0.1, 0.1, 0, H + 3.55, G.z0 - 0.45, 1);
  for (const x of [-0.55, 0, 0.55]) {
    C3("#fff", brass, 0.01, 0.01, 0.28, x, H + 3.3, G.z0 - 0.45, 4);
    lathe("tBellSmall", bellShape(0.11), brass, x, H + 3.1, G.z0 - 0.45, 12);
  }

  // Nandi, facing his Lord in the sanctum, and the brass tortoise (kurma) between them
  nandi(scene, { basalt, marble, brass, cast }, new Vector3(0, H, 9.0));
  collider(scene, 1.15, 1.3, 2.0, 0, H, 9.1);
  kurma(scene, brass, new Vector3(0, H, 12.25));

  // ================================================================== garbhagriha (outside)
  const gW = G.w;
  const wallT = G.wall;
  const doorW = 2.4;
  const doorH = 3.3;
  const gH = 5;
  const gz0 = G.z0;
  const gz1 = G.z1;
  const gzc = (gz0 + gz1) / 2;
  cast(B(stone, gW, gH, wallT, 0, H, gz1 - wallT / 2)).name = "templeWall";
  collider(scene, gW, gH, wallT, 0, H, gz1 - wallT / 2);
  const segW = (gW - doorW) / 2;
  for (const sx of [-1, 1]) {
    cast(B(stone, wallT, gH, gz1 - gz0, sx * (gW / 2 - wallT / 2), H, gzc)).name = "templeWall";
    collider(scene, wallT, gH, gz1 - gz0, sx * (gW / 2 - wallT / 2), H, gzc);
    cast(B(stone, segW, gH, wallT, sx * (doorW / 2 + segW / 2), H, gz0 + wallT / 2));
    collider(scene, segW, gH, wallT, sx * (doorW / 2 + segW / 2), H, gz0 + wallT / 2);
  }
  B(stone, doorW, gH - doorH, wallT, 0, H + doorH, gz0 + wallT / 2);
  // the pranala (somasutra): the abhishek water's outlet through the north wall, on Mahadev's left (+x), level with
  // the linga; a carved spout over a small stone trough on the pradakshina path. The ardha-parikrama turns back here:
  // nobody steps over the water that has bathed Mahadev.
  {
    const lz = gz1 - wallT - 1.1 - 1.55; // the linga's z (the murti is turned to face the door)
    const x0 = gW / 2;
    cast(B(stoneShade, 0.62, 0.12, 0.22, x0 + 0.31, H + 0.42, lz, 0.6));
    B(stone, 0.5, 0.05, 0.1, x0 + 0.27, H + 0.535, lz, 0.4); // the channel's raised lips
    const mouth = B(stoneShade, 0.16, 0.16, 0.26, x0 + 0.66, H + 0.38, lz, 0.4); // the makara head at its tip
    mouth.rotation.z = -0.25;
    // the trough below, and a dark wet streak where the water has run for years
    cast(B(stoneShade, 0.5, 0.18, 0.44, x0 + 0.62, H, lz, 0.6));
    B(own("tWet", "#2c2621", stoneTex), 0.4, 0.012, 0.34, x0 + 0.62, H + 0.18, lz, 0.4);
    collider(scene, 0.9, 0.6, 0.5, x0 + 0.45, H, lz);
  }
  collider(scene, doorW, gH - doorH, wallT, 0, H + doorH, gz0 + wallT / 2);
  B(stone, gW, 0.4, gz1 - gz0, 0, H + gH - 0.4, gzc); // roof slab
  // mandovara: base mouldings, a frieze, a cornice with its eave, niches on the three faces
  const ring = (y: number, h: number, o: number, m: Material, row: number) => {
    const p = (w: number, dp: number, x: number, z: number) => (row >= 0 ? band(m, row, w, h, dp, x, y, z, 1.4) : B(m, w, h, dp, x, y, z));
    p(0.3, gz1 - gz0 + 2 * o, -(gW / 2 + o - 0.15), gzc);
    p(0.3, gz1 - gz0 + 2 * o, gW / 2 + o - 0.15, gzc);
    p(gW + 2 * o - 0.6, 0.3, 0, gz1 + o - 0.15);
    for (const sx of [-1, 1]) p(segW + o - 0.35, 0.3, sx * (doorW / 2 + 0.35 + (segW + o - 0.35) / 2), gz0 - o + 0.15);
  };
  ring(H, 0.22, 0.12, stoneDeep, -1);
  ring(H + 0.22, 0.3, 0.08, carve, CARVE.padma);
  ring(H + 0.6, 0.12, 0.04, stoneShade, -1);
  ring(H + 3.3, 0.32, 0.05, carve, CARVE.ghanta);
  ring(H + gH - 0.42, 0.42, 0.14, carve, CARVE.ratna);
  {
    const eY = H + gH - 0.1;
    for (const [w, dp, x, z, ax, s] of [
      [gW + 1.2, 0.7, 0, gz1 + 0.35, "x", 1],
      [0.7, gz1 - gz0 + 0.6, -gW / 2 - 0.35, gzc, "z", -1],
      [0.7, gz1 - gz0 + 0.6, gW / 2 + 0.35, gzc, "z", 1],
    ] as [number, number, number, number, "x" | "z", number][]) {
      const e = B(stoneShade, w, 0.08, dp, x, eY, z, 1.5);
      if (ax === "x") e.rotation.x = s * 0.4;
      else e.rotation.z = -s * 0.4;
    }
  }
  // niches (devakoshtha) in the middle of each face: a frame, a recess, a gabled pediment, and
  // a purna-kalasha carved inside
  for (const [x, z, ry] of [
    [-gW / 2 - 0.02, gzc, -Math.PI / 2],
    [gW / 2 + 0.02, gzc, Math.PI / 2],
    [0, gz1 + 0.02, 0],
  ] as [number, number, number][]) {
    const n = new TransformNode("tNiche", scene);
    n.position.set(x, H + 0.9, z);
    n.rotation.y = ry;
    const part = (m: Material, w: number, h: number, dp: number, px: number, py: number, pz: number, row = -1) => {
      const b = row >= 0 ? band(m, row, w, h, dp, 0, 0, 0, 0.8) : B(m, w, h, dp, 0, 0, 0, 1);
      b.parent = n;
      b.position.set(px, py + h / 2, pz);
      return b;
    };
    part(carve, 1.3, 0.16, 0.34, 0, 0, 0.1, CARVE.ratna);
    for (const s of [-1, 1]) part(carve, 0.2, 1.7, 0.3, s * 0.55, 0.16, 0.08, CARVE.ghanta);
    part(stoneDeep, 0.92, 1.7, 0.06, 0, 0.16, -0.02);
    part(carve, 1.4, 0.2, 0.36, 0, 1.86, 0.1, CARVE.ratna);
    for (let k = 0; k < 3; k++) part(stoneShade, 1.1 - k * 0.32, 0.22, 0.3 - k * 0.04, 0, 2.06 + k * 0.22, 0.06);
    const pot = MeshBuilder.CreateLathe("tNichePot", { shape: kalashShape(0.2).map(([r, h]) => new Vector3(r, h, 0)), tessellation: 10, closed: true }, scene);
    pot.parent = n;
    pot.position.set(0, 0.6, 0.12);
    pot.material = stoneShade;
  }

  // ================================================================== the carved doorway
  const fz = gz0 + wallT / 2;
  for (const sx of [-1, 1]) {
    B(brass, 0.2, doorH, wallT + 0.16, sx * (doorW / 2 + 0.1), H, fz, 1);
    band(carve, CARVE.ratna, 0.22, doorH + 0.2, wallT + 0.26, sx * (doorW / 2 + 0.31), H, fz, 1);
    band(carve, CARVE.ghanta, 0.24, doorH + 0.42, wallT + 0.36, sx * (doorW / 2 + 0.54), H, fz, 1);
    dvarapala(scene, stone, stoneDeep, new Vector3(sx * (doorW / 2 + 1.12), H, gz0 - 0.16), sx);
  }
  B(brass, doorW + 0.4, 0.14, wallT + 0.16, 0, H + doorH, fz, 1);
  band(carve, CARVE.ratna, doorW + 0.84, 0.22, wallT + 0.26, 0, H + doorH + 0.14, fz, 1);
  band(carve, CARVE.ghanta, doorW + 1.3, 0.26, wallT + 0.36, 0, H + doorH + 0.36, fz, 1);
  // lalata bimba: Ganesha in sindoor, in a small niche over the door
  {
    const y = H + doorH + 0.66;
    const z = gz0 - 0.08;
    B(stoneDeep, 0.6, 0.62, 0.08, 0, y, z, 1);
    const g = (dd: number, x: number, yy: number, sc: [number, number, number]) => {
      const s = sphere(scene, "#fff", dd, x, yy, z - 0.08, 6);
      s.material = sindoor;
      s.scaling.set(...sc);
    };
    g(0.3, 0, y + 0.2, [1, 0.9, 0.6]); // body
    g(0.2, 0, y + 0.42, [1, 1, 0.8]); // head
    g(0.12, -0.11, y + 0.45, [0.5, 1.1, 0.4]); // ears
    g(0.12, 0.11, y + 0.45, [0.5, 1.1, 0.4]);
    g(0.07, 0.03, y + 0.31, [0.8, 1.8, 0.8]); // trunk
    g(0.08, 0, y + 0.57, [1, 0.6, 1]); // crown
  }
  // threshold (udumbara), the moon-stone step before it, the darshan rail
  B(marble, doorW + 0.1, 0.1, wallT, 0, H, fz, 1);
  // the moon-stone (ardhachandra): a half-disc of marble with a carved ring, before the threshold
  for (const [r, y, m] of [
    [1.05, 0.012, marble],
    [0.8, 0.018, stoneShade],
    [0.62, 0.024, marble],
  ] as [number, number, Material][]) {
    const moon = MeshBuilder.CreateDisc("tMoonstone", { radius: r, tessellation: 24, arc: 0.5 }, scene);
    moon.rotation.set(Math.PI / 2, Math.PI, 0);
    moon.position.set(0, H + y, gz0 - 0.02);
    moon.material = m;
  }
  B(gold, doorW, 0.06, 0.08, 0, H + 0.95, gz0 - 0.05, 1);
  for (const x of [-doorW / 2 + 0.05, 0, doorW / 2 - 0.05]) B(gold, 0.06, 0.95, 0.06, x, H, gz0 - 0.05, 1);
  collider(scene, doorW, 1.6, 0.3, 0, H, gz0 + 0.1);
  // marigold and white garlands festooned across the door
  for (let i = 0; i <= 16; i++) {
    const u = i / 16;
    const x = -doorW / 2 - 0.2 + u * (doorW + 0.4);
    sphere(scene, i % 2 ? "#e8890f" : "#f7f2e4", 0.11, x, H + doorH - 0.1 - Math.sin(u * Math.PI) * 0.35, gz0 - 0.22, 4);
  }

  // ================================================================== garbhagriha (inside)
  const ix = gW / 2 - wallT; // 3.6
  const iz0 = gz0 + wallT;
  const iz1 = gz1 - wallT;
  const izc = (iz0 + iz1) / 2;
  const fl = FLOOR; // the sanctum floor, three steps below the mandapa
  const ceilIn = H + gH - 0.4;
  const inLamps: Lamp[] = [];
  const warm = new Color3(1, 0.6, 0.28);
  // the five-wick brass samai lamps either side of the linga
  for (const sx of [-1, 1]) {
    const x = sx * 2.35;
    const z = 20.5;
    lathe(
      "tSamai",
      [[0, 0], [0.2, 0], [0.2, 0.04], [0.08, 0.1], [0.05, 0.25], [0.07, 0.3], [0.04, 0.34], [0.035, 1.05], [0.07, 1.1], [0.04, 1.14], [0.03, 1.2], [0.2, 1.24], [0.22, 1.29], [0.0, 1.27]],
      brass,
      x,
      fl,
      z,
      14,
    );
    flame(x, fl + 1.27, z, 1.3);
    for (let k = 0; k < 4; k++) flame(x + Math.cos(k * 1.57 + 0.78) * 0.16, fl + 1.27, z + Math.sin(k * 1.57 + 0.78) * 0.16, 0.9, false);
    inLamps.push({ p: new Vector3(x, fl + 1.35, z), c: warm, r: 1.6, i: 1.5 });
  }
  // the akhand jyot, never let go out, on a stand by the left wall
  lathe("tJyotStand", [[0, 0], [0.16, 0], [0.12, 0.05], [0.06, 0.08], [0.05, 0.5], [0.16, 0.54], [0.18, 0.6], [0, 0.58]], brass, -2.9, fl, 21.6, 12);
  flame(-2.9, fl + 0.6, 21.6, 1.6);
  inLamps.push({ p: new Vector3(-2.9, fl + 0.75, 21.6), c: warm, r: 1.4, i: 1.2 });
  // the murti's glow (its gold aura and garlands catch every lamp)
  inLamps.push({ p: new Vector3(0, fl + 1.7, 21.0), c: new Color3(1, 0.75, 0.4), r: 1.6, i: 0.8 });
  // daylight from the door
  inLamps.push({ p: new Vector3(0, H + 2.2, iz0 - 0.2), c: new Color3(0.62, 0.56, 0.5), r: 2.2, i: 0.9 });
  // lamp niches (gokhla) in the side walls, each with a diya and a plume of soot above it
  const nicheSpots: [number, number][] = [];
  for (const sx of [-1, 1]) for (const z of [16.6, 19.0]) nicheSpots.push([sx, z]);
  for (const [sx, z] of nicheSpots) {
    const x = sx * (ix - 0.02);
    inLamps.push({ p: new Vector3(x - sx * 0.15, fl + 1.3, z), c: warm, r: 1.0, i: 0.8 });
  }
  const amb = new Color3(0.1, 0.075, 0.06);
  const bakeIn = (m: Mesh) => bake(m, inLamps, amb);
  // floor, walls, ceiling
  const floor = panel(scene, new Vector3(0, fl, izc), new Vector3(1, 0, 0), new Vector3(0, 0, -1), 2 * ix, iz1 - iz0, 14, 16);
  floor.material = inFloor;
  setPlanarUV(floor, 2.4);
  const wallPanels: Mesh[] = [];
  const hIn = ceilIn - fl;
  wallPanels.push(panel(scene, new Vector3(-ix + 0.005, fl + hIn / 2, izc), new Vector3(0, 0, -1), new Vector3(0, 1, 0), iz1 - iz0, hIn, 16, 10));
  wallPanels.push(panel(scene, new Vector3(ix - 0.005, fl + hIn / 2, izc), new Vector3(0, 0, 1), new Vector3(0, 1, 0), iz1 - iz0, hIn, 16, 10));
  wallPanels.push(panel(scene, new Vector3(0, fl + hIn / 2, iz1 - 0.005), new Vector3(1, 0, 0), new Vector3(0, 1, 0), 2 * ix, hIn, 14, 10));
  // the front wall, inside: either side of the door and over it
  const sideIn = ix - doorW / 2;
  for (const sx of [-1, 1]) wallPanels.push(panel(scene, new Vector3(sx * (doorW / 2 + sideIn / 2), fl + hIn / 2, iz0 + 0.005), new Vector3(-1, 0, 0), new Vector3(0, 1, 0), sideIn, hIn, 6, 10));
  wallPanels.push(panel(scene, new Vector3(0, (H + doorH + ceilIn) / 2, iz0 + 0.005), new Vector3(-1, 0, 0), new Vector3(0, 1, 0), doorW, ceilIn - H - doorH, 4, 3));
  // under the threshold, the riser down to the sanctum floor
  wallPanels.push(panel(scene, new Vector3(0, (fl + H) / 2, iz0 + 0.005), new Vector3(-1, 0, 0), new Vector3(0, 1, 0), doorW, H - fl, 4, 2));
  for (const w of wallPanels) {
    w.material = inWall;
    setWallUV(w, 2.0);
  }
  const ceilingIn = panel(scene, new Vector3(0, ceilIn - 0.005, izc), new Vector3(1, 0, 0), new Vector3(0, 0, 1), 2 * ix, iz1 - iz0, 8, 8);
  ceilingIn.material = inWall;
  setPlanarUV(ceilingIn, 1.6);
  // three steps down from the threshold (the last one onto the floor), registered for the stair gait
  const riser = (H - fl) / 3;
  Stairs.add({ axis: "z", a0: iz0, a1: iz0 + 0.9, c0: -doorW / 2, c1: doorW / 2, y0: H, y1: fl, n: 3 });
  for (let k = 1; k <= 2; k++) {
    const st = box(scene, "#fff", doorW, H - fl - riser * k, 0.3, 0, fl, iz0 + 0.15 + (k - 1) * 0.3);
    st.material = inFloor;
    Grime.boxUV(st, 2.4);
  }
  // the doors, open, against the front wall inside: teak with brass bosses
  for (const sx of [-1, 1]) {
    const leaf = box(scene, "#fff", doorW / 2, doorH - 0.1, 0.09, sx * (doorW / 2 + doorW / 4 + 0.02), H, iz0 + 0.06);
    leaf.material = wood;
    for (let r = 0; r < 6; r++) for (let c = 0; c < 3; c++) {
      const s = sphere(scene, "#fff", 0.05, sx * (doorW / 2 + 0.15 + c * 0.42), H + 0.3 + r * 0.55, iz0 + 0.12, 4);
      s.material = brass;
    }
  }
  // niches with their diyas
  for (const [sx, z] of nicheSpots) {
    const x = sx * ix;
    const fr = box(scene, "#fff", 0.12, 0.7, 0.62, x - sx * 0.06, fl + 0.95, z);
    fr.material = inStone;
    const back = panel(scene, new Vector3(x - sx * 0.012, fl + 1.3, z), new Vector3(0, 0, sx), new Vector3(0, 1, 0), 0.42, 0.46, 1, 1);
    back.material = inStone;
    setWallUV(back, 1.6);
    const sill = box(scene, "#fff", 0.3, 0.06, 0.6, x - sx * 0.15, fl + 1.02, z);
    sill.material = inStone;
    diyaLamp(x - sx * 0.14, fl + 1.08, z);
  }
  // marks on the walls: soot over each niche and lamp, bhasma tripundra, Om, sathiya, the mantra
  const markQuads: Mesh[] = [];
  const mark = (slot: number, row: 0 | 1, at: Vector3, u: Vector3, w: number, h: number) => {
    const q = panel(scene, at, u, new Vector3(0, 1, 0), w, h, 1, 1);
    // slot: 0..3 in the top row (128 px each), or the whole bottom row
    const u0 = row === 1 ? 0 : slot / 4;
    const u1 = row === 1 ? 1 : (slot + 1) / 4;
    const v0 = row === 1 ? 0 : 0.5;
    const v1 = row === 1 ? 0.5 : 1;
    q.setVerticesData(VertexBuffer.UVKind, [u0, v0, u1, v0, u0, v1, u1, v1]);
    q.material = inMarks;
    markQuads.push(q);
  };
  for (const [sx, z] of nicheSpots) mark(3, 0, new Vector3(sx * (ix - 0.012), fl + 1.95, z), new Vector3(0, 0, -sx), 0.7, 1.0);
  mark(3, 0, new Vector3(-ix + 0.012, fl + 1.5, 21.6), new Vector3(0, 0, 1), 0.8, 1.3);
  for (const sx of [-1, 1]) {
    mark(0, 0, new Vector3(sx * (ix - 0.013), fl + 2.4, 17.8), new Vector3(0, 0, -sx), 0.7, 0.7);
    mark(1, 1, new Vector3(sx * (ix - 0.013), fl + 3.15, izc), new Vector3(0, 0, -sx), 3.2, 0.8);
    mark(2, 0, new Vector3(sx * (doorW / 2 + 0.7), fl + 2.0, iz0 + 0.013), new Vector3(sx === -1 ? -1 : -1, 0, 0), 0.6, 0.6);
  }
  mark(1, 0, new Vector3(-1.9, fl + 3.4, iz1 - 0.013), new Vector3(1, 0, 0), 0.8, 0.8);
  mark(0, 0, new Vector3(1.9, fl + 3.4, iz1 - 0.013), new Vector3(1, 0, 0), 0.8, 0.8);

  // Mahadev and the Shivling on the sanctum floor
  buildShivaMurti(scene, new Vector3(0, fl, gz1 - wallT - 1.1), Math.PI);
  const doorLight = new PointLight("sanctumLight", new Vector3(0, fl + 2.4, 17.6), scene);
  doorLight.diffuse = new Color3(1, 0.68, 0.34);
  doorLight.intensity = 1.1;
  doorLight.range = 7;
  lamps.push(doorLight);

  // incense: a stand of agarbatti beside the linga, its smoke drifting up into the lamplight
  {
    const ix0 = 1.55;
    const iz = 20.35;
    lathe("tDhoopStand", [[0, 0], [0.09, 0], [0.08, 0.04], [0.025, 0.06], [0.02, 0.32], [0.06, 0.36], [0, 0.36]], brass, ix0, fl, iz, 10);
    for (let k = 0; k < 3; k++) {
      const st = C3("#fff", wood, 0.006, 0.006, 0.3, ix0 + (k - 1) * 0.02, fl + 0.36, iz, 3);
      st.rotation.z = (k - 1) * 0.15;
    }
    if (!low) {
      const ps = new ParticleSystem("templeIncense", 26, scene);
      ps.particleTexture = softDot(scene, "templeSmokeTex");
      ps.emitter = new Vector3(ix0, fl + 0.68, iz);
      ps.minEmitBox = new Vector3(-0.02, 0, -0.02);
      ps.maxEmitBox = new Vector3(0.02, 0, 0.02);
      ps.color1 = new Color4(0.86, 0.82, 0.76, 0.2);
      ps.color2 = new Color4(0.75, 0.72, 0.68, 0.14);
      ps.colorDead = new Color4(0.6, 0.58, 0.55, 0);
      ps.minSize = 0.08;
      ps.maxSize = 0.24;
      ps.addSizeGradient(0, 0.08);
      ps.addSizeGradient(1, 0.6);
      ps.minLifeTime = 3.5;
      ps.maxLifeTime = 6;
      ps.emitRate = 5;
      ps.direction1 = new Vector3(-0.04, 0.16, -0.04);
      ps.direction2 = new Vector3(0.05, 0.26, 0.05);
      ps.minEmitPower = 0.6;
      ps.maxEmitPower = 1;
      ps.gravity = new Vector3(0.02, 0.02, -0.01);
      ps.minAngularSpeed = -0.4;
      ps.maxAngularSpeed = 0.4;
      ps.blendMode = ParticleSystem.BLENDMODE_STANDARD;
      ps.start();
      // soft halos round the brightest flames (camera-facing)
      const haloTex = softDot(scene, "templeHaloTex");
      const haloMat = new StandardMaterial("tHalo", scene);
      haloMat.disableLighting = true;
      haloMat.emissiveColor = new Color3(0.55, 0.32, 0.12);
      haloMat.diffuseTexture = haloTex;
      haloMat.opacityTexture = haloTex;
      haloMat.alphaMode = Constants.ALPHA_ADD;
      haloMat.backFaceCulling = false;
      for (const p of [new Vector3(-2.35, fl + 1.33, 20.5), new Vector3(2.35, fl + 1.33, 20.5), new Vector3(-2.9, fl + 0.68, 21.6)]) {
        const q = MeshBuilder.CreatePlane("templeGlowHalo", { size: 0.7 }, scene);
        q.position.copyFrom(p);
        q.billboardMode = Mesh.BILLBOARDMODE_ALL;
        q.material = haloMat;
        q.isPickable = false;
      }
    }
  }

  // ================================================================== shikhara
  const baseY = H + gH;
  const cz = gzc;
  const sW = gW - 0.2;
  const sD = gz1 - gz0 - 0.2;
  const sH = 12.5;
  const A = 0.6;
  const Pw = 1.75;
  const sAt = (t: number) => 1 - A * Math.pow(t, Pw);
  cast(spire(scene, jalaMat, { cx: 0, cz, y0: baseY, wx: sW, wz: sD, h: sH, plan: PLAN_PANCA, rings: low ? 10 : 16, a: A, p: Pw, tile: 2.3 }));
  // urushringas: two climbing each face (sides and back), with their amalaka and kalash
  const subs: { x: number; z: number; y: number; w: number; dp: number; h: number }[] = [];
  const faces: [number, number][] = [
    [1, 0],
    [-1, 0],
    [0, 1],
  ];
  for (const [fx, fzz] of faces) {
    for (const [t0, wf, hf] of [
      [0, 0.5, 0.56],
      [0.27, 0.36, 0.44],
      [0.5, 0.24, 0.31],
    ] as [number, number, number][]) {
      const s = sAt(t0);
      const faceLen = fx ? sD : sW;
      const half = (fx ? sW : sD) / 2;
      const w = faceLen * wf;
      const dp = w * 0.62;
      const out = half * s * 1.04 - dp * 0.22;
      subs.push({ x: fx * out, z: cz + fzz * out, y: baseY + t0 * sH, w: fx ? dp : w, dp: fx ? w : dp, h: sH * hf });
    }
  }
  // over the shukanasa, one more climbing the front face
  {
    const t0 = 0.52;
    const s = sAt(t0);
    const w = sW * 0.24;
    const dp = w * 0.62;
    const out = (sD / 2) * s * 1.04 - dp * 0.22;
    subs.push({ x: 0, z: cz - out, y: baseY + t0 * sH, w, dp, h: sH * 0.3 });
  }
  // karna-shringas at the corners
  for (const sx of [-1, 1])
    for (const sz of [-1, 1])
      for (const [t0, wf, hf] of [
        [0, 0.25, 0.36],
        [0.22, 0.17, 0.27],
      ] as [number, number, number][]) {
        const s = sAt(t0);
        const w = sW * wf;
        subs.push({ x: sx * ((sW / 2) * s - w * 0.32), z: cz + sz * ((sD / 2) * s - w * 0.32), y: baseY + t0 * sH, w, dp: w, h: sH * hf });
      }
  for (const u of subs) {
    cast(spire(scene, jalaMat, { cx: u.x, cz: u.z, y0: u.y, wx: u.w, wz: u.dp, h: u.h, plan: PLAN_TRI, rings: low ? 6 : 9, a: 0.6, p: 1.5, tile: 1.9 }));
    const topR = Math.min(u.w, u.dp) * 0.4 * 0.62;
    amalaka(scene, stoneShade, u.x, u.y + u.h, u.z, topR, topR * 0.55, low ? 10 : 14);
    lathe("tKalashSmall", kalashShape(topR * 0.45), gold, u.x, u.y + u.h + topR * 0.55, u.z, 7);
  }
  // bhumi-amalakas marking the storeys at the latina's corners
  for (const t of [0.55, 0.7, 0.85]) {
    const s = sAt(t);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) amalaka(scene, stoneShade, (sx * sW * s) / 2, baseY + t * sH, cz + (sz * sD * s) / 2, 0.26, 0.15, 10);
  }
  // shukanasa: the great gabled antefix over the mandapa, a gavaksha medallion on its face
  {
    const t = 0.22;
    const faceZ = cz - (sD / 2) * sAt(t) * 1.08;
    const y0 = baseY + 0.16 * sH;
    for (let k = 0; k < 4; k++) {
      const w = 4.6 * (1 - k * 0.2);
      const dp = 2.0 - k * 0.35;
      cast(B(k % 2 ? stoneShade : stone, w, 1.0, dp, 0, y0 + k * 0.95, faceZ - dp / 2 + 0.4, 1.5));
      band(carve, CARVE.ratna, w + 0.12, 0.16, dp + 0.08, 0, y0 + k * 0.95 + 0.84, faceZ - dp / 2 + 0.4, 1.2);
    }
    const mzF = faceZ - 1.62;
    const my = y0 + 2.1;
    const tor = MeshBuilder.CreateTorus("tMedallion", { diameter: 2.0, thickness: 0.3, tessellation: 24 }, scene);
    tor.rotation.x = Math.PI / 2;
    tor.position.set(0, my, mzF);
    tor.material = stone;
    const disc = MeshBuilder.CreateCylinder("tMedallionIn", { diameter: 1.75, height: 0.12, tessellation: 24 }, scene);
    disc.rotation.x = Math.PI / 2;
    disc.position.set(0, my, mzF + 0.1);
    disc.material = stoneDeep;
    const rose = MeshBuilder.CreateCylinder("tMedallionRose", { diameterTop: 0.5, diameterBottom: 0.8, height: 0.2, tessellation: 12 }, scene);
    rose.rotation.x = -Math.PI / 2;
    rose.position.set(0, my, mzF - 0.02);
    rose.material = carve;
  }
  // crown: griva, the ribbed amalaka, chandrika, gold kalash and bijapuraka, the dhvaja
  const topY = baseY + sH;
  const topHalf = (Math.min(sW, sD) / 2) * sAt(1);
  C3("#fff", stoneShade, topHalf * 1.5, topHalf * 1.9, 0.4, 0, topY, cz, 16);
  amalaka(scene, stone, 0, topY + 0.4, cz, topHalf * 1.3, 0.95, low ? 16 : 28);
  C3("#fff", stoneShade, topHalf * 1.15, topHalf * 1.25, 0.16, 0, topY + 1.35, cz, 16);
  cast(lathe("tKalashMain", kalashShape(0.62), gold, 0, topY + 1.5, cz, 16));
  const poleX = 1.25;
  const poleZ = cz + 0.9;
  const poleTop = topY + 6.2;
  C3("#fff", wood, 0.09, 0.11, poleTop - (topY + 0.9), poleX, topY + 0.9, poleZ, 6);
  lathe("tPoleTop", kalashShape(0.09), gold, poleX, poleTop, poleZ, 8);
  const flag = MeshBuilder.CreateDisc("dhvaja", { radius: 1.1, tessellation: 3, sideOrientation: Mesh.DOUBLESIDE }, scene);
  flag.position.set(poleX + 0.9, poleTop - 0.65, poleZ);
  flag.rotation.set(0, Math.PI / 2, 0);
  flag.scaling.set(1, 0.6, 1);
  flag.material = mat(scene, "#f28c1e", { emissive: 0.25 });

  // ================================================================== deepstambha, shoes, water
  deepstambha(new Vector3(-4.3, 0, -1.4));
  function deepstambha(at: Vector3) {
    const { x, z } = at;
    cast(band(carve, CARVE.padma, 1.4, 0.4, 1.4, x, 0, z, 1.2));
    cast(B(stoneShade, 1.0, 0.4, 1.0, x, 0.4, z, 1));
    collider(scene, 1.4, 6, 1.4, x, 0, z);
    cast(C3("#fff", stone, 0.52, 0.82, 5.0, x, 0.8, z, 8));
    // lamp brackets spiralling up, a lamp on each
    const rings = low ? 4 : 6;
    for (let r = 0; r < rings; r++) {
      const y = 1.4 + r * 0.72;
      const rad = 0.35 - r * 0.028 + 0.16;
      C3("#fff", stoneShade, (rad + 0.04) * 2, (rad - 0.12) * 2, 0.08, x, y, z, 8);
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + r * 0.5;
        const px = x + Math.cos(a) * rad;
        const pz = z + Math.sin(a) * rad;
        const cup = C3("#8e4b1e", mat(scene, "#8e4b1e"), 0.1, 0.06, 0.05, px, y + 0.08, pz, 6);
        cup.name = "tStambhaCup";
        const f = MeshBuilder.CreateSphere("tStambhaFlame", { diameter: 0.07, segments: 2 }, scene);
        f.scaling.y = 1.6;
        f.position.set(px, y + 0.17, pz);
        f.material = stambhaFlame;
      }
    }
    // the crowning lamp bowl
    lathe("tStambhaTop", [[0, 0], [0.18, 0], [0.32, 0.12], [0.36, 0.2], [0, 0.16]], stoneShade, x, 5.8, z, 12);
    const big = MeshBuilder.CreateSphere("tStambhaFlame", { diameter: 0.22, segments: 5 }, scene);
    big.scaling.y = 1.6;
    big.position.set(x, 6.12, z);
    big.material = stambhaFlame;
  }

  // shoe stand by the gate (inside)
  const ss = POI.shoeStand;
  const shelf = mat(scene, "#7a4b2a");
  box(scene, "#7a4b2a", 3.2, 0.1, 0.9, ss.x, 0.35, ss.z).material = shelf;
  box(scene, "#7a4b2a", 3.2, 0.1, 0.9, ss.x, 0.85, ss.z).material = shelf;
  for (const x of [-1.55, 1.55]) box(scene, "#7a4b2a", 0.1, 1, 0.9, ss.x + x, 0, ss.z);
  const shoeCols = ["#2c3e50", "#7b241c", "#d4ac0d", "#1a5276", "#6e2c00", "#3b3b3b", "#7d6608"];
  for (let i = 0; i < 9; i++) box(scene, shoeCols[i % shoeCols.length], 0.22, 0.12, 0.32, ss.x - 1.25 + (i % 5) * 0.62, i < 5 ? 0.45 : 0.95, ss.z + (i % 2 ? 0.12 : -0.12));
  // a few pairs left on the ground, as there always are
  for (let i = 0; i < 4; i++) box(scene, shoeCols[(i + 2) % shoeCols.length], 0.24, 0.1, 0.32, ss.x - 1.0 + i * 0.7, 0.04, ss.z - 0.85 - (i % 2) * 0.2);
  collider(scene, 3.2, 1, 0.9, ss.x, 0, ss.z);
  sign(scene, ["Remove footwear here", "પગરખાં અહીં ઉતારો · जूते यहाँ उतारें"], 3.4, 0.8, new Vector3(ss.x, 1.7, ss.z - 0.3), 0, "#6e2c00");

  // water taps (a stone trough against the south wall) to wash hands and feet before darshan
  {
    const x = -10.2;
    const z = C.z0 + 0.95;
    cast(B(stoneShade, 2.6, 0.7, 0.75, x, 0, z, 1.2));
    B(stoneDeep, 2.6, 1.25, 0.18, x, 0, C.z0 + 0.42, 1.2);
    const water = box(scene, "#fff", 2.4, 0.02, 0.55, x, 0.6, z);
    water.material = mat(scene, "#4d6a70", { spec: 0.8 });
    for (let k = 0; k < 3; k++) {
      const tx = x - 0.8 + k * 0.8;
      C3("#fff", brass, 0.05, 0.05, 0.2, tx, 0.95, C.z0 + 0.56, 6).rotation.x = Math.PI / 2;
      C3("#fff", brass, 0.035, 0.035, 0.12, tx, 0.85, C.z0 + 0.66, 6);
    }
    const wet = MeshBuilder.CreateGround("tWet", { width: 3.0, height: 1.2 }, scene);
    wet.position.set(x, 0.065, z - 0.9);
    wet.material = mat(scene, "#6f6a60", { spec: 0.5, alpha: 0.45 });
    collider(scene, 2.6, 0.7, 0.75, x, 0, z);
    sign(scene, ["Water · પાણી · जल"], 1.6, 0.45, new Vector3(x, 1.55, C.z0 + 0.32), 0, "#1a5276");
  }

  // ------------------------------------------------------------------ lamplight, baked
  const after = new Set<AbstractMesh>();
  for (const m of scene.meshes) if (m instanceof Mesh && m.material && baked.has(m.material)) after.add(m);
  for (const m of after) {
    const mm = m as Mesh;
    if (mm.material === ceil || mm.material === ceilCarve) bake(mm, mandapaLamps, new Color3(0.32, 0.27, 0.22));
    else bakeIn(mm);
  }
  void markQuads;

  // ------------------------------------------------------------------ dusk: floodlit stone, lamps
  let last = -1;
  scene.onBeforeRenderObservable.add(() => {
    const k = Atmosphere.dark;
    if (Math.abs(k - last) < 0.01) return;
    last = k;
    for (const g of glowMats) {
      const f = g.base + (1 - g.base) * k;
      g.m.emissiveColor.set(g.c.r * f * g.k, g.c.g * f * g.k, g.c.b * f * g.k);
    }
    stambhaFlame.alpha = k > 0.3 ? 1 : 0;
  });
}

// ====================================================================== geometry

/** One face of a ground plan, from corner (-1, 1) along +x (the corner (1, 1) starts the next face). */
const PLAN_PANCA: [number, number][] = [
  [-1, 1],
  [-0.72, 1],
  [-0.72, 0.93],
  [-0.6, 0.93],
  [-0.6, 0.98],
  [-0.34, 0.98],
  [-0.34, 0.93],
  [-0.24, 0.93],
  [-0.24, 1.08],
  [0.24, 1.08],
  [0.24, 0.93],
  [0.34, 0.93],
  [0.34, 0.98],
  [0.6, 0.98],
  [0.6, 0.93],
  [0.72, 0.93],
  [0.72, 1],
];
const PLAN_TRI: [number, number][] = [
  [-1, 1],
  [-0.42, 1],
  [-0.42, 1.12],
  [0.42, 1.12],
  [0.42, 1],
];

/**
 * A curvilinear Nagara spire: a stepped (rathas) square plan, its width falling as 1 - a·t^p up
 * its height so the profile bows inward at the top. Flat-faced around, smooth up; UVs run round
 * its perimeter and up its height in metres / tile.
 */
function spire(scene: Scene, m: Material, o: { cx: number; cz: number; y0: number; wx: number; wz: number; h: number; plan: [number, number][]; rings: number; a: number; p: number; tile: number }) {
  const loop: [number, number][] = [];
  for (let f = 0; f < 4; f++)
    for (const [x, d] of o.plan) {
      if (f === 0) loop.push([x, d]);
      else if (f === 1) loop.push([d, -x]);
      else if (f === 2) loop.push([-x, -d]);
      else loop.push([-d, x]);
    }
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const E = loop.length;
  for (let r = 0; r <= o.rings; r++) {
    const t = r / o.rings;
    const s = 1 - o.a * Math.pow(t, o.p);
    const y = o.y0 + t * o.h;
    let per = 0;
    for (let e = 0; e < E; e++) {
      const [ax, az] = loop[e];
      const [bx, bz] = loop[(e + 1) % E];
      const Ax = o.cx + ((ax * o.wx) / 2) * s;
      const Az = o.cz + ((az * o.wz) / 2) * s;
      const Bx = o.cx + ((bx * o.wx) / 2) * s;
      const Bz = o.cz + ((bz * o.wz) / 2) * s;
      const len = Math.hypot(Bx - Ax, Bz - Az);
      pos.push(Ax, y, Az, Bx, y, Bz);
      uv.push(per / o.tile, (t * o.h) / o.tile, (per + len) / o.tile, (t * o.h) / o.tile);
      per += len;
    }
  }
  for (let r = 0; r < o.rings; r++)
    for (let e = 0; e < E; e++) {
      const a = (r * E + e) * 2;
      const c = ((r + 1) * E + e) * 2;
      idx.push(a, c, a + 1, a + 1, c, c + 1);
    }
  // cap
  const capC = pos.length / 3;
  const sTop = 1 - o.a;
  pos.push(o.cx, o.y0 + o.h, o.cz);
  uv.push(0, 0);
  const capStart = pos.length / 3;
  for (let e = 0; e < E; e++) {
    const [ax, az] = loop[e];
    pos.push(o.cx + ((ax * o.wx) / 2) * sTop, o.y0 + o.h, o.cz + ((az * o.wz) / 2) * sTop);
    uv.push(ax * 0.5, az * 0.5);
  }
  for (let e = 0; e < E; e++) idx.push(capC, capStart + e, capStart + ((e + 1) % E));
  const mesh = new Mesh("tSpire", scene);
  orient(pos, idx, (i) => {
    // outward: away from the axis (or up, for the cap)
    if (i >= capC) return new Vector3(0, 1, 0);
    return new Vector3(pos[i * 3] - o.cx, 0, pos[i * 3 + 2] - o.cz);
  });
  const vd = new VertexData();
  vd.positions = pos;
  vd.indices = idx;
  vd.uvs = uv;
  const nrm: number[] = [];
  VertexData.ComputeNormals(pos, idx, nrm);
  vd.normals = nrm;
  vd.applyToMesh(mesh);
  mesh.material = m;
  return mesh;
}

/** Make the triangles face outward: flip them all if the first one faces the wrong way. */
function orient(pos: number[], idx: number[], outward: (vertex: number) => Vector3) {
  const nrm: number[] = [];
  VertexData.ComputeNormals(pos, idx, nrm);
  let score = 0;
  for (let i = 0; i < pos.length / 3; i += 7) {
    const o = outward(i);
    score += nrm[i * 3] * o.x + nrm[i * 3 + 1] * o.y + nrm[i * 3 + 2] * o.z;
  }
  if (score < 0) for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
}

/** The ribbed amalaka: a squashed, fluted disc (radius r, height h) sitting on y. */
function amalaka(scene: Scene, m: Material, x: number, y: number, z: number, r: number, h: number, ribs: number) {
  const NU = ribs * 2;
  const NV = 6;
  const pos: number[] = [];
  const idx: number[] = [];
  for (let j = 0; j <= NV; j++) {
    const phi = -Math.PI / 2 + (j / NV) * Math.PI;
    const ry = Math.sin(phi);
    const rr = Math.pow(Math.max(0, Math.cos(phi)), 0.55);
    for (let i = 0; i <= NU; i++) {
      const th = (i / NU) * Math.PI * 2;
      const rib = 1 + 0.08 * Math.abs(Math.cos((th * ribs) / 2));
      pos.push(Math.cos(th) * r * rr * rib, (ry + 1) * 0.5 * h, Math.sin(th) * r * rr * rib);
    }
  }
  for (let j = 0; j < NV; j++)
    for (let i = 0; i < NU; i++) {
      const a = j * (NU + 1) + i;
      const b = a + NU + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  orient(pos, idx, (i) => new Vector3(pos[i * 3], pos[i * 3 + 1] - h / 2, pos[i * 3 + 2]));
  const mesh = new Mesh("tAmalaka", scene);
  const vd = new VertexData();
  vd.positions = pos;
  vd.indices = idx;
  const nrm: number[] = [];
  VertexData.ComputeNormals(pos, idx, nrm);
  vd.normals = nrm;
  const uv: number[] = [];
  for (let i = 0; i < pos.length / 3; i++) uv.push(pos[i * 3] * 0.8, pos[i * 3 + 1] * 0.8 + pos[i * 3 + 2] * 0.8);
  vd.uvs = uv;
  vd.applyToMesh(mesh);
  mesh.position.set(x, y, z);
  mesh.material = m;
  return mesh;
}

/** A flat grid (w along u, h along v) centred at c, facing u × v (or its reverse: culling is off). */
function panel(scene: Scene, c: Vector3, u: Vector3, v: Vector3, w: number, h: number, nu: number, nv: number) {
  const n = Vector3.Cross(u, v).normalize();
  const pos: number[] = [];
  const idx: number[] = [];
  const uv: number[] = [];
  for (let j = 0; j <= nv; j++)
    for (let i = 0; i <= nu; i++) {
      const a = (i / nu - 0.5) * w;
      const b = (j / nv - 0.5) * h;
      pos.push(c.x + u.x * a + v.x * b, c.y + u.y * a + v.y * b, c.z + u.z * a + v.z * b);
      uv.push(i / nu, j / nv);
    }
  for (let j = 0; j < nv; j++)
    for (let i = 0; i < nu; i++) {
      const a = j * (nu + 1) + i;
      idx.push(a, a + nu + 1, a + 1, a + 1, a + nu + 1, a + nu + 2);
    }
  orient(pos, idx, () => n);
  const mesh = new Mesh("tPanel", scene);
  const vd = new VertexData();
  vd.positions = pos;
  vd.indices = idx;
  vd.uvs = uv;
  const nrm: number[] = [];
  VertexData.ComputeNormals(pos, idx, nrm);
  vd.normals = nrm;
  vd.applyToMesh(mesh, true);
  return mesh;
}

/** UVs from world x, z (floors, ceilings). */
function setPlanarUV(m: Mesh, tile: number) {
  const pos = m.getVerticesData(VertexBuffer.PositionKind)!;
  const uv: number[] = [];
  for (let i = 0; i < pos.length; i += 3) uv.push(pos[i] / tile, pos[i + 2] / tile);
  m.setVerticesData(VertexBuffer.UVKind, uv);
}
/** UVs from world (x or z) and y (walls). */
function setWallUV(m: Mesh, tile: number) {
  Grime.boxUV(m, tile);
}

/**
 * Side faces of a box show one row of the carve atlas (the band's height spans the row; along
 * it the pattern repeats every `tile` metres); top and bottom faces take the row's plain fillet.
 */
function bandUV(mesh: Mesh, row: number, tile: number) {
  const pos = mesh.getVerticesData(VertexBuffer.PositionKind);
  const nrm = mesh.getVerticesData(VertexBuffer.NormalKind);
  if (!pos || !nrm) return;
  const wm = mesh.computeWorldMatrix(true).m;
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3)
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], pos[i + k]);
      hi[k] = Math.max(hi[k], pos[i + k]);
    }
  // a tall band (a door jamb) runs its frieze up its height instead of along it
  const tall = hi[1] - lo[1] > 2 * Math.max(hi[0] - lo[0], hi[2] - lo[2]);
  const pad = 0.004;
  const v0 = 1 - (row + 1) / 4 + pad;
  const vH = 0.25 - 2 * pad;
  const uv: number[] = [];
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i] * wm[0] + pos[i + 1] * wm[4] + pos[i + 2] * wm[8] + wm[12];
    const y = pos[i] * wm[1] + pos[i + 1] * wm[5] + pos[i + 2] * wm[9] + wm[13];
    const z = pos[i] * wm[2] + pos[i + 1] * wm[6] + pos[i + 2] * wm[10] + wm[14];
    const nx = Math.abs(nrm[i]);
    const ny = Math.abs(nrm[i + 1]);
    const nz = Math.abs(nrm[i + 2]);
    if (ny > nx && ny > nz) {
      uv.push(x / tile, v0 + vH - 0.01);
      continue;
    }
    if (tall) {
      const k = nx > nz ? 2 : 0;
      const f = (pos[i + k] - lo[k]) / Math.max(1e-6, hi[k] - lo[k]);
      uv.push(y / tile, v0 + f * vH);
      continue;
    }
    const f = (pos[i + 1] - lo[1]) / Math.max(1e-6, hi[1] - lo[1]);
    uv.push((nx > nz ? z : x) / tile, v0 + f * vH);
  }
  mesh.setVerticesData(VertexBuffer.UVKind, uv);
}

/**
 * Lamplight baked into vertex colours: an ambient floor plus each lamp's warm light, falling off
 * softly with distance and with the angle to the surface (the material multiplies its emissive
 * and its lit colour by this, so dark corners stay dark and the lamps' pools stay warm).
 */
function bake(mesh: Mesh, lamps: Lamp[], amb: Color3) {
  const pos = mesh.getVerticesData(VertexBuffer.PositionKind);
  let nrm = mesh.getVerticesData(VertexBuffer.NormalKind);
  if (!pos) return;
  if (!nrm) {
    const n: number[] = [];
    VertexData.ComputeNormals(pos, mesh.getIndices() ?? [], n);
    nrm = n;
  }
  const wm = mesh.computeWorldMatrix(true);
  const m = wm.m;
  const col: number[] = [];
  const p = new Vector3();
  const n = new Vector3();
  for (let i = 0; i < pos.length; i += 3) {
    p.set(pos[i] * m[0] + pos[i + 1] * m[4] + pos[i + 2] * m[8] + m[12], pos[i] * m[1] + pos[i + 1] * m[5] + pos[i + 2] * m[9] + m[13], pos[i] * m[2] + pos[i + 1] * m[6] + pos[i + 2] * m[10] + m[14]);
    n.set(nrm[i] * m[0] + nrm[i + 1] * m[4] + nrm[i + 2] * m[8], nrm[i] * m[1] + nrm[i + 1] * m[5] + nrm[i + 2] * m[9], nrm[i] * m[2] + nrm[i + 1] * m[6] + nrm[i + 2] * m[10]).normalize();
    let r = amb.r;
    let g = amb.g;
    let b = amb.b;
    for (const L of lamps) {
      const dx = L.p.x - p.x;
      const dy = L.p.y - p.y;
      const dz = L.p.z - p.z;
      const dist = Math.hypot(dx, dy, dz) + 1e-4;
      // panels are seen from both sides: light the side that faces the lamp
      const lam = 0.25 + 0.75 * Math.abs((n.x * dx + n.y * dy + n.z * dz) / dist);
      const f = (L.i * lam) / (1 + (dist / L.r) * (dist / L.r));
      r += L.c.r * f;
      g += L.c.g * f;
      b += L.c.b * f;
    }
    col.push(Math.min(1.6, r), Math.min(1.6, g), Math.min(1.6, b), 1);
  }
  mesh.setVerticesData(VertexBuffer.ColorKind, col);
}

// ====================================================================== profiles

/** A kalash (pot with its mouth, leaves and finial), radius r at the belly. Lathe profile. */
function kalashShape(r: number): [number, number][] {
  return [
    [0, 0],
    [r * 0.45, 0],
    [r * 0.55, r * 0.15],
    [r * 0.95, r * 0.55],
    [r, r * 0.85],
    [r * 0.8, r * 1.25],
    [r * 0.4, r * 1.45],
    [r * 0.42, r * 1.6],
    [r * 0.62, r * 1.7],
    [r * 0.5, r * 1.82],
    [r * 0.22, r * 1.95],
    [r * 0.3, r * 2.2],
    [r * 0.12, r * 2.55],
    [0, r * 2.75],
  ];
}

/** A ghanta (bell-shaped roof finial), radius r at its rim. */
function ghantaShape(r: number): [number, number][] {
  return [
    [0, 0],
    [r, 0],
    [r * 1.02, r * 0.12],
    [r * 0.88, r * 0.3],
    [r * 0.72, r * 0.7],
    [r * 0.5, r * 1.0],
    [r * 0.2, r * 1.15],
    [0, r * 1.2],
  ];
}

/** A temple bell, mouth down, hanging from its top (radius r at the mouth). */
function bellShape(r: number): [number, number][] {
  return [
    [0, 0.06],
    [r, 0],
    [r * 1.05, 0.05],
    [r * 0.82, r * 0.5],
    [r * 0.62, r * 1.0],
    [r * 0.55, r * 1.35],
    [r * 0.3, r * 1.5],
    [0, r * 1.52],
  ];
}

// ====================================================================== figures

/** Nandi, couchant, in oiled black basalt on a marble pedestal; maroon cloth, bells, marigolds. */
function nandi(scene: Scene, m: { basalt: Material; marble: Material; brass: Material; cast: (m: AbstractMesh) => AbstractMesh }, at: Vector3) {
  const n = new TransformNode("nandi", scene);
  n.position.copyFrom(at);
  const add = (mesh: Mesh, mm: Material, p: [number, number, number], s: [number, number, number] = [1, 1, 1], r: [number, number, number] = [0, 0, 0], parent: TransformNode = n) => {
    mesh.parent = parent;
    mesh.material = mm;
    mesh.position.set(...p);
    mesh.scaling.set(...s);
    mesh.rotation.set(...r);
    return mesh;
  };
  const S = (dd: number, seg = 8) => MeshBuilder.CreateSphere("nandiPart", { diameter: dd, segments: seg }, scene);
  const limb = (a: Vector3, b: Vector3, r: number, rEnd = r, parent: TransformNode = n) => {
    const dir = b.subtract(a);
    const c = MeshBuilder.CreateCapsule("nandiPart", { height: dir.length() + 2 * r, radiusTop: rEnd, radiusBottom: r, radius: r, tessellation: 8, capSubdivisions: 2 }, scene);
    c.parent = parent;
    c.material = m.basalt;
    c.position.copyFrom(a.add(b).scale(0.5));
    const up = new Vector3(0, 1, 0);
    const axis = Vector3.Cross(up, dir.normalize());
    const ang = Math.acos(Math.max(-1, Math.min(1, Vector3.Dot(up, dir.normalize()))));
    if (axis.length() > 1e-5) c.rotationQuaternion = Quaternion.RotationAxis(axis.normalize(), ang);
    return c;
  };
  const ped = MeshBuilder.CreateBox("nandiPart", { width: 1.2, height: 0.32, depth: 2.1 }, scene);
  add(ped, m.marble, [0, 0.16, 0.05]);
  Grime.boxUV(ped, 1);
  const y = 0.32;
  m.cast(add(S(1, 12), m.basalt, [0, y + 0.33, -0.12], [0.8, 0.6, 1.6])); // body
  add(S(0.46), m.basalt, [0, y + 0.66, 0.36], [0.9, 0.62, 1.05]); // hump
  add(S(0.5), m.basalt, [0, y + 0.4, 0.55], [0.72, 0.8, 0.7]); // chest
  add(S(0.36), m.basalt, [0, y + 0.3, 0.74], [0.42, 0.9, 0.55]); // dewlap
  for (const sx of [-1, 1]) {
    add(S(0.52), m.basalt, [sx * 0.3, y + 0.27, -0.55], [0.55, 0.75, 1.0]); // haunch
    limb(new Vector3(sx * 0.2, y + 0.08, 0.5), new Vector3(sx * 0.2, y + 0.07, 0.98), 0.075, 0.065); // forelegs folded forward
    add(S(0.13), m.basalt, [sx * 0.2, y + 0.07, 1.02], [1, 0.7, 1.15]); // hooves
    limb(new Vector3(sx * 0.4, y + 0.08, -0.4), new Vector3(sx * 0.22, y + 0.06, -0.05), 0.07, 0.06); // hind leg tucked
  }
  // neck rising to a long head, nose a little down, looking at the sanctum
  limb(new Vector3(0, y + 0.5, 0.55), new Vector3(0, y + 0.8, 0.86), 0.19, 0.15);
  const head = new TransformNode("nandiHead", scene);
  head.parent = n;
  head.position.set(0, y + 0.84, 0.94);
  head.rotation.x = 0.55;
  add(S(0.34), m.basalt, [0, 0, 0.08], [0.72, 0.78, 1.45], [0, 0, 0], head); // head
  add(S(0.22), m.basalt, [0, -0.02, 0.3], [0.95, 0.85, 0.9], [0, 0, 0], head); // muzzle
  for (const sx of [-1, 1]) {
    add(S(0.05), mat(scene, "#151311", { spec: 0.4 }), [sx * 0.04, -0.03, 0.39], [1, 0.6, 0.5], [0, 0, 0], head); // nostrils
    add(S(0.2), m.basalt, [sx * 0.17, 0.04, -0.02], [1.0, 0.28, 0.5], [0, sx * 0.3, sx * 0.35], head); // ears out sideways
    const horn = MeshBuilder.CreateCylinder("nandiPart", { diameterTop: 0.025, diameterBottom: 0.075, height: 0.2, tessellation: 8 }, scene);
    add(horn, m.basalt, [sx * 0.1, 0.12, -0.05], [1, 1, 1], [-0.4, 0, -sx * 0.75], head);
  }
  // maroon cloth over the back, gold-edged; bells on a band round the neck; marigolds
  const cloth = MeshBuilder.CreateSphere("nandiCloth", { diameter: 1, segments: 12, slice: 0.3 }, scene);
  add(cloth, mat(scene, "#6e1212", { emissive: 0.12 }), [0, y + 0.335, -0.12], [0.84, 0.64, 1.0]);
  const edge = MeshBuilder.CreateTorus("nandiPart", { diameter: 1, thickness: 0.035, tessellation: 24 }, scene);
  add(edge, m.brass, [0, y + 0.555, -0.12], [0.6, 1, 0.74]);
  const neck = MeshBuilder.CreateTorus("nandiPart", { diameter: 0.5, thickness: 0.045, tessellation: 20 }, scene);
  add(neck, m.brass, [0, y + 0.64, 0.68], [1, 1, 1], [-0.9, 0, 0]);
  add(S(0.1, 6), m.brass, [0, y + 0.43, 0.83]);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const f = S(0.085, 4);
    add(f, mat(scene, i % 2 ? "#e8890f" : "#f2b705"), [Math.cos(a) * 0.29, y + 0.7 + Math.sin(a) * 0.12, 0.62 + Math.sin(a) * 0.16]);
  }
  // tail curled along the right flank
  const tail: Vector3[] = [];
  for (let i = 0; i <= 8; i++) {
    const u = i / 8;
    tail.push(new Vector3(0.38 + Math.sin(u * 2) * 0.06, y + 0.32 - u * 0.24, -0.85 + u * 0.8));
  }
  const tl = MeshBuilder.CreateTube("nandiPart", { path: tail, radius: 0.028, tessellation: 6 }, scene);
  tl.parent = n;
  tl.material = m.basalt;
}

/** The brass tortoise (kurma) on the mandapa floor, facing the linga: the devotee's patient mind. */
function kurma(scene: Scene, m: Material, at: Vector3) {
  const shell = MeshBuilder.CreateSphere("tKurma", { diameter: 0.5, segments: 10, slice: 0.5 }, scene);
  shell.position.set(at.x, at.y, at.z);
  shell.scaling.set(1, 0.5, 1.2);
  shell.material = m;
  const head = MeshBuilder.CreateSphere("tKurma", { diameter: 0.13, segments: 6 }, scene);
  head.position.set(at.x, at.y + 0.04, at.z + 0.34);
  head.scaling.set(0.8, 0.6, 1.2);
  head.material = m;
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      const leg = MeshBuilder.CreateSphere("tKurma", { diameter: 0.09, segments: 4 }, scene);
      leg.position.set(at.x + sx * 0.2, at.y + 0.02, at.z + sz * 0.2);
      leg.scaling.set(1.2, 0.4, 0.8);
      leg.material = m;
    }
}

/** A stone elephant standing at the foot of the stairs, trunk lowered, facing the gate (-z). */
function elephant(scene: Scene, m: Material, x: number, z: number, cast: (m: AbstractMesh) => AbstractMesh) {
  const e = new TransformNode("tElephant", scene);
  e.position.set(x, 0, z);
  const S = (dd: number, p: [number, number, number], s: [number, number, number]) => {
    const sp = MeshBuilder.CreateSphere("tElephant", { diameter: dd, segments: 7 }, scene);
    sp.parent = e;
    sp.material = m;
    sp.position.set(...p);
    sp.scaling.set(...s);
    return sp;
  };
  // plinth
  const pl = MeshBuilder.CreateBox("tElephant", { width: 1.0, height: 0.3, depth: 1.8 }, scene);
  pl.parent = e;
  pl.position.y = 0.15;
  pl.material = m;
  Grime.boxUV(pl, 1);
  cast(S(1, [0, 1.05, 0.1], [0.8, 0.72, 1.35])); // body
  S(0.62, [0, 1.3, -0.62], [0.85, 0.95, 0.85]); // head
  for (const sx of [-1, 1]) {
    S(0.46, [sx * 0.3, 1.32, -0.55], [0.25, 1, 0.75]); // ears
    for (const sz of [-1, 1]) {
      const leg = MeshBuilder.CreateCylinder("tElephant", { diameter: 0.24, height: 0.55, tessellation: 10 }, scene);
      leg.parent = e;
      leg.material = m;
      leg.position.set(sx * 0.24, 0.58, sz * 0.42 + 0.08);
    }
    const tusk = MeshBuilder.CreateCylinder("tElephant", { diameterTop: 0.02, diameterBottom: 0.07, height: 0.3, tessellation: 6 }, scene);
    tusk.parent = e;
    tusk.material = m;
    tusk.position.set(sx * 0.13, 1.1, -0.86);
    tusk.rotation.x = -1.1;
  }
  const path: Vector3[] = [];
  for (let i = 0; i <= 10; i++) {
    const u = i / 10;
    path.push(new Vector3(0, 1.2 - u * 0.85, -0.85 - Math.sin(u * 1.6) * 0.2 + u * u * 0.12));
  }
  const trunk = MeshBuilder.CreateTube("tElephant", { path, radiusFunction: (i) => 0.11 - i * 0.006, tessellation: 8 }, scene);
  trunk.parent = e;
  trunk.material = m;
  collider(scene, 1.0, 1.6, 1.8, x, 0, z);
}

/**
 * A door guardian (Shaiva dvarapala) carved in relief by the sanctum door: standing in a slight
 * tribhanga sway on a pedestal, against a panel with an arched prabha, holding a trishul in his
 * outer hand. side: -1 west, 1 east.
 */
function dvarapala(scene: Scene, m: Material, back: Material, at: Vector3, side: number) {
  const n = new TransformNode("tDvarapala", scene);
  n.position.copyFrom(at);
  const part = (mesh: Mesh, p: [number, number, number], s: [number, number, number] = [1, 1, 1], mm: Material = m) => {
    mesh.parent = n;
    mesh.material = mm;
    mesh.position.set(...p);
    mesh.scaling.set(...s);
    return mesh;
  };
  const cap = (h: number, r: number) => MeshBuilder.CreateCapsule("tDvarapala", { height: h, radius: r, tessellation: 8, capSubdivisions: 2 }, scene);
  part(MeshBuilder.CreateBox("tDvarapala", { width: 0.7, height: 0.2, depth: 0.34 }, scene), [0, 0.1, 0]); // pedestal
  part(MeshBuilder.CreateBox("tDvarapala", { width: 0.72, height: 1.9, depth: 0.08 }, scene), [0, 1.15, 0.13], [1, 1, 1], back); // panel
  const prabha = MeshBuilder.CreateTorus("tDvarapala", { diameter: 0.56, thickness: 0.06, tessellation: 20 }, scene);
  part(prabha, [0, 1.72, 0.08]).rotation.x = Math.PI / 2;
  const out = -side;
  // legs with a sway: weight on the inner leg
  part(cap(0.66, 0.085), [-out * 0.08, 0.55, 0]).rotation.z = out * 0.06;
  part(cap(0.66, 0.08), [out * 0.11, 0.56, 0.02]).rotation.z = -out * 0.1;
  part(MeshBuilder.CreateCylinder("tDvarapala", { diameterTop: 0.36, diameterBottom: 0.48, height: 0.3, tessellation: 12 }, scene), [0, 0.94, 0], [1, 1, 0.62]); // dhoti
  part(cap(0.6, 0.17), [out * 0.02, 1.3, 0], [1, 1, 0.62]).rotation.z = -out * 0.05; // torso
  for (const sx of [-1, 1]) part(MeshBuilder.CreateSphere("tDvarapala", { diameter: 0.17, segments: 5 }, scene), [sx * 0.19, 1.5, 0], [1, 1, 0.8]); // shoulders
  part(MeshBuilder.CreateCylinder("tDvarapala", { diameter: 0.1, height: 0.1, tessellation: 8 }, scene), [0, 1.62, 0]); // neck
  part(MeshBuilder.CreateSphere("tDvarapala", { diameter: 0.24, segments: 7 }, scene), [0, 1.74, 0], [0.9, 1.05, 0.9]); // head
  part(MeshBuilder.CreateCylinder("tDvarapala", { diameterTop: 0.06, diameterBottom: 0.22, height: 0.24, tessellation: 10 }, scene), [0, 1.95, -0.01]); // jata-mukuta
  part(MeshBuilder.CreateTorus("tDvarapala", { diameter: 0.3, thickness: 0.035, tessellation: 16 }, scene), [0, 1.45, 0.05], [1, 1, 0.6]).rotation.x = 1.2; // necklace
  // outer arm up on the trishul, inner hand on the hip
  part(cap(0.36, 0.055), [out * 0.27, 1.36, 0.02]).rotation.z = out * 0.25;
  part(cap(0.32, 0.05), [out * 0.31, 1.58, 0.0]).rotation.z = -out * 0.15;
  part(cap(0.34, 0.055), [-out * 0.25, 1.33, 0.02]).rotation.z = -out * 0.45;
  part(cap(0.28, 0.05), [-out * 0.24, 1.12, 0.03]).rotation.z = out * 0.7;
  part(MeshBuilder.CreateCylinder("tDvarapala", { diameter: 0.04, height: 2.0, tessellation: 6 }, scene), [out * 0.34, 1.0, -0.05]);
  part(MeshBuilder.CreateBox("tDvarapala", { width: 0.24, height: 0.035, depth: 0.035 }, scene), [out * 0.34, 2.0, -0.05]);
  for (const k of [-1, 0, 1]) part(MeshBuilder.CreateCylinder("tDvarapala", { diameterTop: 0.0, diameterBottom: 0.04, height: k ? 0.15 : 0.22, tessellation: 4 }, scene), [out * 0.34 + k * 0.11, 2.08 + (k ? 0 : 0.03), -0.05]);
}
