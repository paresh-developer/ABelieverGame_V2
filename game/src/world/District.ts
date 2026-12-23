import { Forest } from "./Foliage";
import { plantGreenery } from "./Greenery";
import { Facades } from "./Facades";
import {
  AbstractMesh,
  Color3,
  Mesh,
  MeshBuilder,
  PhysicsAggregate,
  PhysicsShapeType,
  PointLight,
  Scene,
  StandardMaterial,
  TransformNode,
  Vector3,
} from "@babylonjs/core";
import { GROUP, box, collider, cyl, mat, rng, sign, sphere, addStatic } from "../core/helpers";
import { BEACH_X0 } from "./Landscape";
import { buildBusStand, buildTekri, buildTowers, onBusStand, onWestLane, parkBus, tekriBounds, type Kit } from "./NewTown";

/** Where the lane from the ring road to the beach runs (z). */
export const BEACH_LANE_Z = 4;
import { INNER, MARKET, OUTER, POI, RING, ROAD_W, TEMPLE, WALK_W, WORLD } from "./layout";
import { type LampSpot, StreetLights, streetBulbMaterial } from "./StreetLights";
import { buildShivaMurti } from "./ShivaMurti";
import { Grime } from "./Grime";
import type { Texture } from "@babylonjs/core";

const PALETTE = {
  asphalt: "#56545a",
  lane: "#e8e2cf",
  walk: "#a79d8c",
  kerb: "#d8cfbd",
  earth: "#b39a76",
  grass: "#7d9a45",
  sandstone: "#d9a86c",
  sandstoneDark: "#b9824a",
  marble: "#efe6d6",
  saffron: "#f28c1e",
  gold: "#d9a520",
  wood: "#6e4a30",
  leaf: "#4f7d2c",
  leafDark: "#3d6624",
  trunk: "#6b4a32",
};

/** The shikhara's alternate tiers: a shade off the sandstone, not the orange of sandstoneDark. */
const SHIKHARA_TIER = "#c99862";
/** The marble steps and pillars, tinted through the stone texture (a warm cream). */
const MARBLE_OUT = "#ece3d2";
/** Flat colours that are wood (benches, counters, doors, the shoe stand), given grain before the merge. */
const WOOD_HEX = ["#6e4a30", "#6d4c41", "#8b5e3c", "#8a5a2e"];
/** The stone benches' seat and legs. */
const STONE_BENCH_HEX = ["#b3a796", "#9c9080"];

const HOUSE_COLOURS = ["#e8b4b8", "#8fd3c7", "#f3d27a", "#b7d97a", "#f2a65a", "#9ec5f0", "#e9e1c9", "#d6a2e8", "#f5f0e1", "#c9e4ca"];
const SHOP_SIGNS: [string, string][] = [
  ["Shree Ganesh Sweets", "શ્રી ગણેશ મીઠાઈ"],
  ["Patel Medical", "પટેલ મેડિકલ"],
  ["Ratnapur Mobile Point", "Recharge · Repair"],
  ["Jay Ambe Kirana", "જય અંબે કરિયાણા"],
  ["Krishna Tailors", "कृष्णा टेलर्स"],
  ["Om Sai Hardware", "ॐ साई हार्डवेयर"],
  ["Laxmi Textiles", "લક્ષ્મી ટેક્સટાઇલ્સ"],
  ["Cyber Café", "Xerox · Print · Wi-Fi"],
  ["Mahakal Pan House", "महाकाल पान"],
  ["Gujarat Bakery", "ગુજરાત બેકરી"],
];

export interface District {
  root: TransformNode;
  shadowCasters: AbstractMesh[];
  breakables: Mesh[];
  /** Street lamps: on at night and at aarti dusk. */
  streetLights: StreetLights;
  /** Lamps that brighten towards aarti time. */
  lamps: PointLight[];
  diyas: Mesh[];
  bell: Mesh;
  aartiFlame: Mesh;
  /** Water drop falling from the jaladhara onto the lingam. */
  jalDrop: Mesh;
}

export function buildDistrict(scene: Scene, low = false): District {
  const existing = new Set(scene.meshes);
  const root = new TransformNode("district", scene);
  const casters: AbstractMesh[] = [];
  const breakables: Mesh[] = [];
  const lamps: PointLight[] = [];
  const diyas: Mesh[] = [];
  const lampSpots: LampSpot[] = [];
  const bulbMat = streetBulbMaterial(scene);
  const R = rng(108);
  const cast = <T extends AbstractMesh>(m: T) => {
    casters.push(m);
    return m;
  };
  const forest = new Forest(scene, low);
  const facades = new Facades(scene, low);
  const grime = new Grime(scene, low);
  benchGrime = grime;
  facades.plaster = grime.plaster;
  const neem = (_s: Scene, x: number, z: number) => forest.plant(R() < 0.2 ? "gulmohar" : "neem", x, z);

  // ------------------------------------------------------------------ ground
  // the town's ground ends at the beach on the east side (see Landscape)
  const gW = BEACH_X0 + WORLD + 30;
  const ground = MeshBuilder.CreateGround("ground", { width: gW, height: 2 * WORLD + 60 }, scene);
  ground.position.x = BEACH_X0 - gW / 2;
  // rough grass with earth showing through: a green town (see Greenery)
  ground.material = grime.meadow;
  (grime.meadow.diffuseTexture as Texture).uScale = gW / 7;
  (grime.meadow.diffuseTexture as Texture).vScale = (2 * WORLD + 60) / 7;
  ground.receiveShadows = true;
  const groundCol = MeshBuilder.CreateBox("groundCol", { width: gW, height: 2, depth: 2 * WORLD + 60 }, scene);
  groundCol.position.set(BEACH_X0 - gW / 2, -1, 0);
  groundCol.isVisible = false;
  addStatic(groundCol);

  // ------------------------------------------------------------------ roads
  const roadY = 0.02;
  const strip = (hex: string, w: number, d: number, x: number, z: number, y = roadY, h = 0.02) => {
    const m = MeshBuilder.CreateBox("strip", { width: w, height: h, depth: d }, scene);
    m.position.set(x, y, z);
    // asphalt and footpaths get worn, stained textures (world-mapped so they line up)
    if (hex === PALETTE.asphalt) {
      m.material = grime.asphalt;
      Grime.planarUV(m, 11);
    } else if (hex === PALETTE.walk) {
      m.material = grime.paving;
      Grime.planarUV(m, 2.4);
    } else m.material = mat(scene, hex);
    m.receiveShadows = true;
    m.freezeWorldMatrix();
    return m;
  };
  const full = 2 * RING + ROAD_W;
  strip(PALETTE.asphalt, full, ROAD_W, 0, RING); // north
  strip(PALETTE.asphalt, full, ROAD_W, 0, -RING); // south
  strip(PALETTE.asphalt, ROAD_W, full, RING, 0); // east
  strip(PALETTE.asphalt, ROAD_W, full, -RING, 0); // west
  const mLen = -MARKET.zStart + MARKET.zEnd; // negative
  strip(PALETTE.asphalt, ROAD_W, -mLen, 0, (MARKET.zStart + MARKET.zEnd) / 2);

  // litter collects in the gutters along every road
  {
    const g = ROAD_W / 2 - 0.35;
    const L = full - 8;
    grime.litter([
      { x: 0, z: RING - g, along: "x", len: L, y: roadY + 0.01 },
      { x: 0, z: RING + g, along: "x", len: L, y: roadY + 0.01 },
      { x: 0, z: -RING - g, along: "x", len: L, y: roadY + 0.01 },
      { x: 0, z: -RING + g, along: "x", len: L, y: roadY + 0.01 },
      { x: RING - g, z: 0, along: "z", len: L, y: roadY + 0.01 },
      { x: RING + g, z: 0, along: "z", len: L, y: roadY + 0.01 },
      { x: -RING - g, z: 0, along: "z", len: L, y: roadY + 0.01 },
      { x: -RING + g, z: 0, along: "z", len: L, y: roadY + 0.01 },
      { x: -g, z: (MARKET.zStart + MARKET.zEnd) / 2, along: "z", len: -mLen - 4, y: roadY + 0.01 },
      { x: g, z: (MARKET.zStart + MARKET.zEnd) / 2, along: "z", len: -mLen - 4, y: roadY + 0.01 },
    ]);
  }

  // centre-line dashes
  for (let t = -RING + 4; t < RING - 4; t += 6) {
    strip(PALETTE.lane, 2.4, 0.18, t, RING, 0.04);
    strip(PALETTE.lane, 2.4, 0.18, t, -RING, 0.04);
    strip(PALETTE.lane, 0.18, 2.4, RING, t, 0.04);
    strip(PALETTE.lane, 0.18, 2.4, -RING, t, 0.04);
  }
  // zebra crossing (Dadi's crossing) on the south ring road
  for (let i = 0; i < 6; i++) {
    strip("#f4f1e6", 4.2, 0.7, POI.dadiStart.x, -RING - ROAD_W / 2 + 0.9 + i * 1.45, 0.045);
  }

  // sidewalks: inner ring, outer ring, market street
  const walkY = 0.05;
  const iw = INNER - WALK_W / 2;
  strip(PALETTE.walk, 2 * INNER, WALK_W, 0, iw, walkY, 0.1);
  strip(PALETTE.walk, 2 * INNER, WALK_W, 0, -iw, walkY, 0.1);
  strip(PALETTE.walk, WALK_W, 2 * INNER - 2 * WALK_W, iw, 0, walkY, 0.1);
  strip(PALETTE.walk, WALK_W, 2 * INNER - 2 * WALK_W, -iw, 0, walkY, 0.1);
  const ow = OUTER + WALK_W / 2;
  const outerFull = 2 * OUTER + 2 * WALK_W;
  strip(PALETTE.walk, outerFull, WALK_W, 0, ow, walkY, 0.1);
  strip(PALETTE.walk, ow - MARKET.halfW - WALK_W / 2 + 1.5, WALK_W, (ow + MARKET.halfW) / 2 + 0.75, -ow, walkY, 0.1);
  strip(PALETTE.walk, ow - MARKET.halfW - WALK_W / 2 + 1.5, WALK_W, -(ow + MARKET.halfW) / 2 - 0.75, -ow, walkY, 0.1);
  strip(PALETTE.walk, WALK_W, outerFull, ow, 0, walkY, 0.1);
  strip(PALETTE.walk, WALK_W, outerFull, -ow, 0, walkY, 0.1);
  const mwLen = OUTER + WALK_W - -MARKET.zEnd;
  strip(PALETTE.walk, WALK_W, -mwLen, MARKET.halfW + WALK_W / 2, (-(OUTER + WALK_W) + MARKET.zEnd) / 2, walkY, 0.1);
  strip(PALETTE.walk, WALK_W, -mwLen, -MARKET.halfW - WALK_W / 2, (-(OUTER + WALK_W) + MARKET.zEnd) / 2, walkY, 0.1);

  // inner block paving + park grass
  // (sandstone flags with earth between, dust and leaves: the ground round the temple)
  const plaza = strip("#c9b48f", 2 * (INNER - WALK_W), 2 * (INNER - WALK_W), 0, 0, 0.01, 0.02);
  plaza.material = grime.plaza;
  Grime.planarUV(plaza, 8);
  const parkGrass = strip(PALETTE.grass, 16, 80, -34, 0, 0.03, 0.02);
  parkGrass.material = grime.lawn;
  Grime.planarUV(parkGrass, 5);

  // ------------------------------------------------------------------ temple
  buildTemple(scene, root, cast, diyas, lamps, grime);

  // ------------------------------------------------------------------ peepal tree + chabutro
  const pp = POI.peepal;
  const chabutro = cyl(scene, "#cdbb9a", 4.6, 4.8, 0.45, pp.x, 0, pp.z, 16, { physics: true });
  chabutro.material = grime.stone("#cdbb9a");
  Grime.boxUV(chabutro, 2);
  forest.plant("peepal", pp.x, pp.z, 0.45, 1);
  for (let i = 0; i < 3; i++) {
    const t = MeshBuilder.CreateTorus("thread", { diameter: 1.5 - i * 0.04, thickness: 0.05, tessellation: 18 }, scene);
    t.position.set(pp.x, 1.6 + i * 0.12, pp.z);
    t.material = mat(scene, i === 1 ? "#f4e04d" : "#c0392b");
  }

  // ------------------------------------------------------------------ park (west of temple)
  // trees line both banks of the Ratna stream (see River.ts), leaving the ghat (z 1..9) open
  for (let i = 0; i < 9; i++) {
    const rx = R();
    const z = -38 + i * 9.5 + R() * 3;
    const east = i % 2 === 1 && (z < -1 || z > 11);
    neem(scene, east ? -26.4 + rx * 0.6 : -41 + rx * 0.8, z);
  }
  for (const z of [-30, -15, 20, 32]) bench(scene, -27, z, Math.PI / 2);

  // homes (east of temple), with Arjun's colony feel
  for (let i = 0; i < 5; i++) {
    const z = -36 + i * 17;
    const h = 5 + Math.floor(R() * 2) * 3;
    const col = HOUSE_COLOURS[Math.floor(R() * HOUSE_COLOURS.length)];
    box(scene, col, 12, h, 13, 35, 0, z, { physics: true }).isVisible = false;
    facades.building({ x: 35, z, w: 13, d: 12, h, face: new Vector3(-1, 0, 0), colour: col, ground: "house", sides: true, group: "homes" });
    box(scene, "#8b5e3c", 0.12, 2.2, 1.3, 28.95, 0, z); // door
    cast(cyl(scene, "#202020", 1.4, 1.4, 1.3, 37, h, z + 3, 10)); // water tank
    box(scene, "#e8e1d0", 12.6, 0.3, 13.6, 35, h, z); // parapet
  }

  // trees on the inner plaza (south of compound)
  forest.plant("neem", -16, -30);
  forest.plant("gulmohar", 16, -24);
  forest.plant("neem", -12, -40);
  // Gujarati chabutro: stone plinth with a clay water bowl, a tall painted pillar, and a roofed
  // feeding platform with a red dome and kalash on top, where the pigeons live
  {
    const c = POI.chabutro;
    cyl(scene, "#c9bca3", 1.95, 2.15, 0.35, c.x, 0, c.z, 8, { physics: true });
    cyl(scene, "#d9cfb9", 1.2, 1.35, 0.2, c.x, 0.35, c.z, 8);
    cast(cyl(scene, "#f1ece0", 0.3, 0.4, 3.0, c.x, 0.55, c.z, 8, { physics: true }));
    for (const y of [1.2, 2.4, 3.42]) cyl(scene, "#2e7d5b", 0.44, 0.44, 0.1, c.x, y, c.z, 8);
    cyl(scene, "#e9e2d0", 2.0, 1.5, 0.14, c.x, 3.55, c.z, 8);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      cyl(scene, "#f1ece0", 0.07, 0.07, 0.8, c.x + Math.sin(a) * 0.82, 3.69, c.z + Math.cos(a) * 0.82, 5);
    }
    cyl(scene, "#2e7d5b", 2.15, 2.15, 0.08, c.x, 4.49, c.z, 8);
    cast(cyl(scene, "#b03a2e", 0, 2.2, 0.95, c.x, 4.57, c.z, 8));
    sphere(scene, "#d4a017", 0.24, c.x, 5.6, c.z, 6);
    cyl(scene, "#d4a017", 0, 0.12, 0.3, c.x, 5.68, c.z, 5);
    // clay water bowl (kundu) on the plinth, for summer
    cyl(scene, "#8d5a3c", 0.5, 0.36, 0.14, c.x + 0.62, 0.55, c.z - 0.25, 8);
    cyl(scene, "#4a90a8", 0.42, 0.42, 0.01, c.x + 0.62, 0.68, c.z - 0.25, 8);
    // the dana box: ₹5 for a handful of jowar
    box(scene, "#6d4c41", 0.42, 0.5, 0.32, c.x - 0.55, 0.35, c.z - 0.62);
    box(scene, "#e8c872", 0.34, 0.03, 0.24, c.x - 0.55, 0.85, c.z - 0.62);
  }

  // tall ashoka columns in the gaps between the colony houses, and by the bus stop
  for (let i = 0; i < 4; i++) forest.plant("ashoka", 30.2, -27.5 + i * 17);
  forest.plant("ashoka", 19, -(OUTER + 1.4));
  forest.plant("gulmohar", 44.6, -(OUTER + 1.6)); // (beside the S.T. bus stand's kiosk)

  // ------------------------------------------------------------------ outer town buildings
  const sides: { axis: "x" | "z"; sign: 1 | -1 }[] = [
    { axis: "z", sign: 1 },
    { axis: "x", sign: 1 },
    { axis: "x", sign: -1 },
    { axis: "z", sign: -1 },
  ];
  const near = OUTER + WALK_W + 0.6;
  for (const s of sides) {
    let t = -WORLD + 8;
    while (t < WORLD - 8) {
      const w = 8 + R() * 8;
      const centre = t + w / 2;
      t += w + 0.4;
      // leave the market street mouth open on the south side
      if (s.axis === "z" && s.sign === -1 && Math.abs(centre) < 22) continue;
      // the lane down to the beach (Chowpatty) on the east side, the lane west to Ratna Tekri and
      // the S.T. bus stand on the south: no building, same random draws
      const skip =
        (s.axis === "x" && s.sign === 1 && Math.abs(centre - BEACH_LANE_Z) < w / 2 + 3.5) ||
        (s.axis === "x" && s.sign === -1 && onWestLane(centre, w)) ||
        (s.axis === "z" && s.sign === -1 && onBusStand(centre, w));
      if (skip) {
        R(); R(); R();
        if (R() > 0.35) { R(); R(); }
        R(); R(); R();
        continue;
      }
      const depth = 10 + R() * 8;
      const h = 6 + Math.floor(R() * 5) * 3;
      const col = HOUSE_COLOURS[Math.floor(R() * HOUSE_COLOURS.length)];
      const along = s.sign * (near + depth / 2);
      const x = s.axis === "z" ? centre : along;
      const z = s.axis === "z" ? along : centre;
      const bw = s.axis === "z" ? w : depth;
      const bd = s.axis === "z" ? depth : w;
      box(scene, col, bw, h, bd, x, 0, z, { physics: true }).isVisible = false;
      facades.building({
        x, z, w, d: depth, h, colour: col, ground: "shop", group: `${s.axis}${s.sign}`,
        face: s.axis === "z" ? new Vector3(0, 0, -s.sign) : new Vector3(-s.sign, 0, 0),
      });
      box(scene, "#efe8da", bw + 0.4, 0.35, bd + 0.4, x, h, z);
      if (R() > 0.35) cast(cyl(scene, "#1d1d1d", 1.3, 1.3, 1.2, x + (R() - 0.5) * bw * 0.5, h + 0.35, z + (R() - 0.5) * bd * 0.5, 10));
      // shop shutter + sign facing the road
      const faceDir = -s.sign;
      const fx = s.axis === "z" ? x : x + (faceDir * bw) / 2 + faceDir * 0.06;
      const fz = s.axis === "z" ? z + (faceDir * bd) / 2 + faceDir * 0.06 : z;
      const rotY = s.axis === "z" ? (faceDir > 0 ? Math.PI : 0) : faceDir > 0 ? -Math.PI / 2 : Math.PI / 2;
      const shutter = MeshBuilder.CreatePlane("shutter", { width: Math.min(w - 2, 6), height: 2.6 }, scene);
      shutter.position.set(fx, 1.3, fz);
      shutter.rotation.y = rotY;
      shutter.material = mat(scene, R() > 0.5 ? "#7f8c8d" : "#5d4037");
      const [en, loc] = SHOP_SIGNS[Math.floor(R() * SHOP_SIGNS.length)];
      const sg = sign(scene, [en, loc], Math.min(w - 1.5, 6.5), 1.1, new Vector3(fx, 3.0, fz), rotY, ["#c0392b", "#1f618d", "#117a65", "#7d3c98", "#b9770e"][Math.floor(R() * 5)]);
      sg.position.addInPlace(new Vector3(s.axis === "x" ? faceDir * 0.05 : 0, 0, s.axis === "z" ? faceDir * 0.05 : 0));
    }
  }

  // ------------------------------------------------------------------ the lane to the beach
  {
    const x0 = OUTER + WALK_W;
    const len = BEACH_X0 + 2 - x0;
    strip("#9a8c7a", len, 5.5, x0 + len / 2, BEACH_LANE_Z, 0.03, 0.04);
    // sand drifting onto the end of the lane
    strip("#cdb990", 10, 6.5, BEACH_X0 - 4, BEACH_LANE_Z, 0.045, 0.02);
    const sg = sign(scene, ["Ratnapur Chowpatty →", "રત્નપુર ચોપાટી · बीच"], 4.6, 0.9, new Vector3(x0 + 1.2, 3.1, BEACH_LANE_Z - 3.6), Math.PI / 2, "#117a65");
    sg.isPickable = false;
    cyl(scene, "#7f8c8d", 0.1, 0.1, 3.2, x0 + 1.2, 0, BEACH_LANE_Z - 3.6, 6);
    const LR = rng(77); // its own stream, so the rest of the town is unchanged
    for (const z of [-6.5, 6.5]) for (let x = x0 + 22; x < BEACH_X0 - 4; x += 9) forest.plant(LR() < 0.5 ? "neem" : "ashoka", x, BEACH_LANE_Z + z + (LR() - 0.5));
  }

  // ------------------------------------------------------------------ market street
  const shops: { x: number; z: number; w: number; title: [string, string]; col: string; awning: string }[] = [
    { x: -12.5, z: -61, w: 7, title: ["Chai · ચા", "Bhagwati Tea Stall"], col: "#f5e6c4", awning: "#c0392b" },
    { x: -12.5, z: -73, w: 9, title: ["Phool Bhandar", "ફૂલ ભંડાર · फूल भंडार"], col: "#fde3a7", awning: "#e67e22" },
    { x: 12.5, z: -85, w: 9, title: ["Gokul Dairy", "ગોકુળ ડેરી · ghee · dudh"], col: "#e8f6f3", awning: "#2471a3" },
    { x: -12.5, z: -86, w: 9, title: SHOP_SIGNS[0], col: "#f9d5e5", awning: "#a93226" },
    { x: 12.5, z: -64, w: 8, title: SHOP_SIGNS[2], col: "#d6eaf8", awning: "#1abc9c" },
    { x: 12.5, z: -74, w: 8, title: SHOP_SIGNS[1], col: "#d5f5e3", awning: "#27ae60" },
    { x: -12.5, z: -95, w: 7, title: SHOP_SIGNS[3], col: "#fcf3cf", awning: "#d35400" },
    { x: 12.5, z: -95, w: 7, title: SHOP_SIGNS[5], col: "#ebdef0", awning: "#7d3c98" },
  ];
  for (const sh of shops) {
    const dir = sh.x < 0 ? 1 : -1; // facing the street (+x for west shops)
    const side = -dir;
    const h = 7 + Math.floor(R() * 3) * 3;
    box(scene, sh.col, 8, h, sh.w, side * 15, 0, sh.z, { physics: true }).isVisible = false;
    facades.building({ x: side * 15, z: sh.z, w: sh.w, d: 8, h, face: new Vector3(dir, 0, 0), colour: sh.col, ground: "shop", group: "market" });
    box(scene, "#efe8da", 8.4, 0.35, sh.w + 0.4, side * 15, h, sh.z);
    const front = side * 11;
    // open shop front: dark interior panel, awning, sign, counter
    const inside = MeshBuilder.CreatePlane("shopInside", { width: sh.w - 1.2, height: 2.6 }, scene);
    inside.position.set(front + dir * 0.02, 1.3, sh.z);
    inside.rotation.y = dir > 0 ? Math.PI / 2 : -Math.PI / 2;
    inside.material = mat(scene, "#4a3426");
    const awn = MeshBuilder.CreateBox("awning", { width: 2.2, height: 0.12, depth: sh.w - 0.4 }, scene);
    awn.position.set(front + dir * 1.1, 2.9, sh.z);
    awn.rotation.z = dir * 0.22;
    awn.material = mat(scene, sh.awning);
    cast(awn);
    sign(scene, sh.title, sh.w - 1, 1.2, new Vector3(front + dir * 0.06, 3.9, sh.z), dir > 0 ? Math.PI / 2 : -Math.PI / 2, sh.awning);
    box(scene, PALETTE.wood, 0.8, 1.0, sh.w - 2.5, front + dir * 1.6, 0, sh.z, { physics: true });
    // side walls of the shop front so the seller stands in a nook
    for (const zz of [-1, 1]) box(scene, sh.col, 1.6, 3, 0.3, front + dir * 0.8, 0, sh.z + zz * (sh.w / 2 - 0.15), { physics: true });
  }
  // the forecourt between the footpath and the shop fronts: packed, dusty earth (the counters
  // stood on the town's meadow grass)
  {
    const x0 = MARKET.halfW + WALK_W;
    const z0 = -(OUTER + WALK_W);
    for (const side of [-1, 1]) {
      const fc = strip(PALETTE.earth, 11 - x0 + 0.6, z0 - MARKET.zEnd, side * (x0 + (11 - x0 + 0.6) / 2), (z0 + MARKET.zEnd) / 2, 0.025, 0.02);
      fc.material = grime.earth;
      Grime.planarUV(fc, 3);
    }
  }
  // market end wall / buildings across the street end
  box(scene, "#e59866", 30, 9, 6, 0, 0, MARKET.zEnd - 4, { physics: true }).isVisible = false;
  facades.building({ x: 0, z: MARKET.zEnd - 4, w: 30, d: 6, h: 9, face: new Vector3(0, 0, 1), colour: "#e59866", ground: "blank", group: "market" });
  // a tangle of cables across the bazaar
  for (let k = 0; k < 6; k++) {
    const z0 = -58 - k * 7 - R() * 2;
    facades.cable(new Vector3(-11, 5.6 + R() * 0.8, z0), new Vector3(11, 5.4 + R() * 0.8, z0 + (R() - 0.5) * 4), 0.7 + R() * 0.5);
  }
  sign(scene, ["Ratnapur Bazaar", "રત્નપુર બજાર"], 9, 1.6, new Vector3(0, 5, MARKET.zEnd - 0.95), Math.PI, "#7b241c");

  // chai counter props: stove, kettle, glasses
  const ch = POI.chai;
  const cx = ch.x + 1.0;
  cyl(scene, "#444", 0.5, 0.5, 0.2, cx, 1.0, ch.z - 0.6, 10);
  const kettle = cyl(scene, "#b0b0b0", 0.25, 0.4, 0.4, cx, 1.2, ch.z - 0.6, 10);
  kettle.name = "kettle";
  for (let i = 0; i < 4; i++) cyl(scene, "#d6eaf8", 0.08, 0.07, 0.12, cx, 1.0, ch.z + 0.3 + i * 0.18, 6);
  bench(scene, -7.0, ch.z - 1.6, 0);

  // flower counter: marigold heaps
  const fl = POI.flowers;
  for (let i = 0; i < 6; i++) sphere(scene, i % 2 ? "#f39c12" : "#f1c40f", 0.55, fl.x + 1.0, 1.15, fl.z - 1.4 + i * 0.55, 5);
  // dairy counter: steel cans
  const dy = POI.dairy;
  for (let i = 0; i < 3; i++) cyl(scene, "#c8ccd0", 0.35, 0.4, 0.55, dy.x - 1.0, 1.0, dy.z - 0.8 + i * 0.7, 10);

  // breakable clay pots (matka) and flower pots along the market street
  for (let i = 0; i < 14; i++) {
    const side = i % 2 ? 1 : -1;
    const z = -60 - i * 2.6 - R();
    const x = side * (7.9 + R() * 0.5);
    // keep the space in front of the three mission shops clear
    if ([POI.chai, POI.flowers, POI.dairy].some((p) => Math.sign(p.x) === side && Math.abs(p.z - z) < 2.8)) continue;
    const pot = MeshBuilder.CreateSphere("matka", { diameter: 0.6, segments: 5 }, scene);
    pot.scaling.y = 1.1;
    pot.position.set(x, 0.34, z);
    pot.material = mat(scene, i % 3 === 0 ? "#2e8b57" : "#a0522d");
    const agg = new PhysicsAggregate(pot, PhysicsShapeType.SPHERE, { mass: 4, friction: 0.8, restitution: 0.1 }, scene);
    agg.shape.filterMembershipMask = GROUP.PROP;
    pot.metadata = { breakable: true, broken: false };
    breakables.push(pot);
    cast(pot);
  }

  // street lights all round the inner kerb of the ring (arms out over the road), and down both
  // sides of the market street, staggered (clear of the three mission shop fronts)
  const lamp = (x: number, z: number, ax: number, az: number) => lampSpots.push(streetLight(scene, x, z, ax, az, bulbMat, cast));
  for (let t = -RING + 8; t <= RING - 8; t += 16) {
    lamp(t, INNER - 0.4, 0, 1);
    lamp(t, -(INNER - 0.4), 0, -1);
    lamp(INNER - 0.4, t, 1, 0);
    lamp(-(INNER - 0.4), t, -1, 0);
  }
  for (let z = -OUTER - 4, i = 0; z > MARKET.zEnd + 4; z -= 8, i++) {
    const side = i % 2 ? 1 : -1;
    if ([POI.chai, POI.flowers, POI.dairy].some((p) => Math.abs(p.z - z) < 2)) z -= 2.5;
    lamp(side * (MARKET.halfW + 0.4), z, -side, 0);
  }
  for (let t = -RING + 8; t + 16 <= RING - 8; t += 16) {
    for (const zz of [INNER - 0.4, -(INNER - 0.4)]) {
      facades.cable(new Vector3(t, 5.15, zz), new Vector3(t + 16, 5.15, zz), 0.45);
      facades.cable(new Vector3(t, 4.85, zz), new Vector3(t + 16, 4.85, zz), 0.55);
    }
  }

  // the new town round the old: the S.T. bus stand, the tall blocks, the lane west to Ratna Tekri
  const kit: Kit = { scene, low, facades, forest, grime, cast, bench };
  buildBusStand(kit);
  buildTowers(kit);
  buildTekri(kit);

  // town welcome arch over the north road
  const archZ = RING;
  cast(box(scene, "#c0392b", 1, 7, 1, -RING + 30 - 6, 0, archZ - 5.5, { physics: true }));
  cast(box(scene, "#c0392b", 1, 7, 1, -RING + 30 - 6, 0, archZ + 5.5, { physics: true }));
  box(scene, "#c0392b", 1.2, 1.2, 12.2, -RING + 30 - 6, 7, archZ);
  sign(scene, ["Welcome to Ratnapur", "રત્નપુરમાં આપનું સ્વાગત છે"], 10, 1.4, new Vector3(-RING + 30 - 6.65, 7.6, archZ), -Math.PI / 2, "#922b21");

  // (the old cone hills drew from the town's random stream; keep it in step so the town is unchanged)
  for (let i = 0; i < 40; i++) R();

  // world bounds (invisible)
  const B = WORLD - 1;
  collider(scene, 2 * B, 12, 1, 0, 0, B);
  collider(scene, 2 * B, 12, 1, 0, 0, -B);
  // east: open to the beach; the bound is out in the surf, up to the knees or waist
  collider(scene, 1, 12, 2 * B, 133, -3, 0);
  collider(scene, 36, 12, 1, B + 17, -3, B);
  collider(scene, 36, 12, 1, B + 17, -3, -B);
  // west: open where the lane leaves for Ratna Tekri, whose walkable ground has its own ring of walls
  tekriBounds(scene, B);

  // gardens, the avenue of trees round the ring road and the belts of trees round the town
  plantGreenery(scene, forest, grime, low, BEACH_LANE_Z);
  forest.build(cast);

  // wood and stone instead of flat colour on the town's benches, counters, doors and stands
  // (grain along each plank, mapped in its own space; one shared material per colour)
  {
    const swaps = new Map<unknown, { m: StandardMaterial; tile: number }>();
    for (const hex of WOOD_HEX) swaps.set(mat(scene, hex), { m: grime.wood(hex), tile: 1.2 });
    for (const hex of STONE_BENCH_HEX) swaps.set(mat(scene, hex), { m: grime.stone(hex), tile: 1 });
    for (const m of scene.meshes) {
      if (existing.has(m) || !(m instanceof Mesh) || m.hasThinInstances) continue;
      const sw = swaps.get(m.material);
      if (!sw) continue;
      m.material = sw.m;
      Grime.localBoxUV(m, sw.tile);
    }
  }

  for (const m of scene.meshes) {
    if (m.name !== "matka") m.receiveShadows = true;
  }

  const merged = mergeStatics(scene, existing, new Set([...casters]), breakables);
  casters.length = 0;
  casters.push(...merged.casters, ...breakables);
  // built after the merge so each side of town stays its own (cullable) mesh
  facades.build((m) => casters.push(m));

  const bell = scene.getMeshByName("templeBell") as Mesh;
  const aartiFlame = scene.getMeshByName("aartiFlame") as Mesh;
  const jalDrop = scene.getMeshByName("murtiDrop") as Mesh;
  const streetLights = new StreetLights(scene, lampSpots, bulbMat);
  const parked = parkBus(scene);
  casters.push(...(parked.root.getChildMeshes() as AbstractMesh[]));
  return { root, shadowCasters: casters, breakables, lamps, diyas, bell, aartiFlame, jalDrop, streetLights };
}

// -------------------------------------------------------------------------- merging

const KEEP_SEPARATE = new Set(["murtiDrop", "templeBell", "aartiFlame", "diya", "dhvaja", "sky", "sunDisc", "matka", "ground"]);

/**
 * Merge every static visible mesh of the town into one mesh per material.
 * Physics stays on the (now hidden) originals, so collisions are unchanged.
 * Turns ~1000 draw calls into ~100.
 */
function mergeStatics(scene: Scene, existing: Set<AbstractMesh>, casters: Set<AbstractMesh>, breakables: Mesh[]) {
  const groups = new Map<number, { meshes: Mesh[]; cast: boolean }>();
  const skip = new Set<AbstractMesh>(breakables);
  for (const m of scene.meshes) {
    if (existing.has(m) || skip.has(m) || !(m instanceof Mesh)) continue;
    if (!m.isVisible || !m.material || KEEP_SEPARATE.has(m.name) || m.getTotalVertices() === 0) continue;
    if (m.billboardMode || m.hasThinInstances) continue;
    const key = m.material.uniqueId;
    const g = groups.get(key) ?? { meshes: [], cast: false };
    g.meshes.push(m);
    g.cast ||= casters.has(m);
    groups.set(key, g);
  }
  const out: AbstractMesh[] = [];
  for (const g of groups.values()) {
    if (g.meshes.length < 2) {
      g.meshes[0].freezeWorldMatrix();
      if (g.cast) out.push(g.meshes[0]);
      continue;
    }
    for (const m of g.meshes) m.computeWorldMatrix(true);
    const merged = Mesh.MergeMeshes(g.meshes, false, true);
    if (!merged) continue;
    merged.name = "merged_" + (g.meshes[0].material?.name ?? "");
    merged.receiveShadows = true;
    merged.freezeWorldMatrix();
    merged.isPickable = false;
    for (const m of g.meshes) {
      if (m.physicsBody) m.isVisible = false;
      else m.dispose();
    }
    if (g.cast) out.push(merged);
  }
  return { casters: out };
}

// -------------------------------------------------------------------------- temple

function buildTemple(scene: Scene, root: TransformNode, cast: (m: AbstractMesh) => AbstractMesh, diyas: Mesh[], lamps: PointLight[], grime: Grime) {
  const before = new Set(scene.meshes);
  const C = TEMPLE.compound;
  const P = TEMPLE.platform;
  const wallH = 1.5;
  const wallCol = "#e6cfa7";
  const gh = TEMPLE.gateHalf;
  // compound wall with a gap for the gate on the south (sandstone blocks, weathered)
  const stone = (m: Mesh) => {
    m.material = grime.stone(wallCol);
    Grime.boxUV(m, 2);
    return cast(m);
  };
  stone(box(scene, wallCol, C.x1 - C.x0, wallH, 0.5, 0, 0, C.z1, { physics: true }));
  stone(box(scene, wallCol, 0.5, wallH, C.z1 - C.z0, C.x0, 0, (C.z0 + C.z1) / 2, { physics: true }));
  stone(box(scene, wallCol, 0.5, wallH, C.z1 - C.z0, C.x1, 0, (C.z0 + C.z1) / 2, { physics: true }));
  const sideW = (C.x1 - C.x0) / 2 - gh;
  stone(box(scene, wallCol, sideW, wallH, 0.5, C.x0 + sideW / 2, 0, C.z0, { physics: true }));
  stone(box(scene, wallCol, sideW, wallH, 0.5, C.x1 - sideW / 2, 0, C.z0, { physics: true }));
  // wall caps in saffron
  box(scene, "#e67e22", C.x1 - C.x0 + 0.4, 0.15, 0.7, 0, wallH, C.z1);
  // gate (toran)
  cast(box(scene, PALETTE.sandstoneDark, 0.9, 5, 0.9, -gh - 0.45, 0, C.z0, { physics: true }));
  cast(box(scene, PALETTE.sandstoneDark, 0.9, 5, 0.9, gh + 0.45, 0, C.z0, { physics: true }));
  cast(box(scene, PALETTE.sandstone, 2 * gh + 2.4, 0.9, 1.2, 0, 5, C.z0));
  cast(cyl(scene, PALETTE.sandstone, 0, 2.2, 1.6, 0, 5.9, C.z0, 4));
  sign(scene, ["શ્રી રત્નેશ્વર મહાદેવ", "Shri Ratneshwar Mahadev Mandir"], 7.5, 1.3, new Vector3(0, 4.3, C.z0 - 0.47), 0, "#a04000");
  // marigold toran garland across the gate
  for (let i = 0; i <= 12; i++) {
    const x = -gh + (i / 12) * 2 * gh;
    const sag = Math.sin((i / 12) * Math.PI) * 0.5;
    sphere(scene, i % 2 ? "#f39c12" : "#f1c40f", 0.28, x, 4.4 - sag, C.z0 - 0.5, 4);
  }

  // courtyard paving
  const pav = MeshBuilder.CreateBox("courtyard", { width: C.x1 - C.x0 - 0.6, height: 0.04, depth: C.z1 - C.z0 - 0.6 }, scene);
  pav.position.set(0, 0.04, (C.z0 + C.z1) / 2);
  pav.material = grime.courtyard; // worn marble slabs, petals, oil and kumkum
  Grime.planarUV(pav, 3);

  // platform (jagati) + steps with a hidden ramp collider
  const jagati = box(scene, PALETTE.sandstone, P.x1 - P.x0, P.h, P.z1 - P.z0, 0, 0, (P.z0 + P.z1) / 2, { physics: true });
  jagati.material = grime.stone(PALETTE.sandstone);
  Grime.boxUV(jagati, 2);
  cast(jagati);
  box(scene, "#c0392b", P.x1 - P.x0 + 0.1, 0.12, P.z1 - P.z0 + 0.1, 0, P.h - 0.2, (P.z0 + P.z1) / 2);
  const steps = 4;
  for (let i = 0; i < steps; i++) {
    const sh = (P.h / steps) * (i + 1);
    box(scene, PALETTE.marble, 5, sh, 0.6, 0, 0, P.z0 - 0.6 * (steps - i) + 0.3);
  }
  const rampLen = 0.6 * steps + 0.4;
  const angle = Math.atan2(P.h, rampLen);
  const ramp = collider(scene, 5, 0.2, Math.hypot(rampLen, P.h), 0, P.h / 2 - 0.15, P.z0 - rampLen / 2, -angle);
  ramp.name = "templeRamp";

  // mandapa: 8 pillars + roof + small dome
  const mz0 = 5.5;
  const mz1 = 13;
  for (const x of [-4.6, 4.6]) {
    for (const z of [mz0, (mz0 * 2 + mz1) / 3, (mz0 + mz1 * 2) / 3, mz1]) {
      cast(cyl(scene, PALETTE.marble, 0.55, 0.65, 3.6, x, P.h, z, 8, { physics: true }));
      box(scene, PALETTE.sandstoneDark, 0.9, 0.3, 0.9, x, P.h, z);
    }
  }
  const roofY = P.h + 3.6;
  cast(box(scene, PALETTE.sandstone, 10.6, 0.5, mz1 - mz0 + 1.4, 0, roofY, (mz0 + mz1) / 2));
  const dome = MeshBuilder.CreateSphere("mandapaDome", { diameter: 5, segments: 8, slice: 0.5 }, scene);
  dome.position.set(0, roofY + 0.5, (mz0 + mz1) / 2);
  dome.material = mat(scene, PALETTE.sandstone);
  cast(dome);
  cast(sphere(scene, PALETTE.gold, 0.5, 0, roofY + 3.2, (mz0 + mz1) / 2, 6));

  // Nandi facing the sanctum
  const nandi = new TransformNode("nandi", scene);
  nandi.position.set(0, P.h, 9.0);
  const body = box(scene, "#7f8c8d", 1.0, 0.8, 1.6, 0, 0, 0, { parent: nandi });
  body.position.y = 0.4;
  const head = box(scene, "#7f8c8d", 0.55, 0.55, 0.6, 0, 0.6, 0.85, { parent: nandi });
  head.position.y = 0.9;
  box(scene, "#566573", 0.6, 0.35, 0.3, 0, 0.8, 0.2, { parent: nandi }).position.y = 1.0;
  collider(scene, 1.1, 1.2, 2, 0, P.h, 9.2);

  // garbhagriha (sanctum): stone walls, an open doorway, and Mahadev seated inside
  const gz0 = 14;
  const gz1 = 23;
  const gW = 8.4;
  const wallT = 0.6;
  const doorW = 2.4;
  const doorH = 3.3;
  const gH = 5;
  cast(box(scene, PALETTE.sandstone, gW, gH, wallT, 0, P.h, gz1 - wallT / 2, { physics: true })); // back
  for (const sx of [-1, 1]) {
    cast(box(scene, PALETTE.sandstone, wallT, gH, gz1 - gz0, sx * (gW / 2 - wallT / 2), P.h, (gz0 + gz1) / 2, { physics: true }));
    const segW = (gW - doorW) / 2;
    cast(box(scene, PALETTE.sandstone, segW, gH, wallT, sx * (doorW / 2 + segW / 2), P.h, gz0 + wallT / 2, { physics: true }));
    // carved door jambs
    box(scene, PALETTE.sandstoneDark, 0.35, doorH, wallT + 0.2, sx * (doorW / 2 + 0.17), P.h, gz0 + wallT / 2);
    for (let k = 0; k < 4; k++) box(scene, PALETTE.gold, 0.4, 0.08, wallT + 0.24, sx * (doorW / 2 + 0.17), P.h + 0.6 + k * 0.8, gz0 + wallT / 2);
  }
  cast(box(scene, PALETTE.sandstone, doorW, gH - doorH, wallT, 0, P.h + doorH, gz0 + wallT / 2)); // lintel wall
  box(scene, PALETTE.gold, doorW + 0.9, 0.35, wallT + 0.25, 0, P.h + doorH, gz0 + wallT / 2); // golden lintel
  // small Ganesha-sthapana disc above the door (lalata bimba)
  const lalata = MeshBuilder.CreateCylinder("lalata", { diameter: 0.7, height: 0.08, tessellation: 16 }, scene);
  lalata.rotation.x = Math.PI / 2;
  lalata.position.set(0, P.h + doorH + 0.75, gz0 - 0.05);
  lalata.material = mat(scene, "#e67e22", { emissive: 0.3 });
  box(scene, PALETTE.sandstone, gW, 0.4, gz1 - gz0, 0, P.h + gH - 0.4, (gz0 + gz1) / 2); // roof slab
  // inner chamber: marble floor, warm walls, diyas
  box(scene, PALETTE.marble, gW - 2 * wallT, 0.05, gz1 - gz0 - 2 * wallT, 0, P.h, (gz0 + gz1) / 2);
  const inner = MeshBuilder.CreateBox("sanctumInner", { width: gW - 2 * wallT - 0.02, height: gH - 0.45, depth: gz1 - gz0 - 2 * wallT - 0.02, sideOrientation: Mesh.BACKSIDE }, scene);
  inner.position.set(0, P.h + (gH - 0.45) / 2, (gz0 + gz1) / 2);
  inner.material = mat(scene, "#b8743a", { emissive: 0.18 });
  // threshold rail: devotees take darshan from the door; only the priest goes inside
  box(scene, PALETTE.gold, doorW, 0.06, 0.08, 0, P.h + 0.95, gz0 - 0.05);
  for (const x of [-doorW / 2 + 0.05, 0, doorW / 2 - 0.05]) box(scene, PALETTE.gold, 0.06, 0.95, 0.06, x, P.h, gz0 - 0.05);
  collider(scene, doorW, 1.6, 0.3, 0, P.h, gz0 + 0.1);
  buildShivaMurti(scene, new Vector3(0, P.h + 0.05, gz1 - wallT - 1.1), Math.PI);
  for (const sx of [-1, 1]) {
    for (const dz of [0, 2.2]) {
      cyl(scene, "#8e4b1e", 0.22, 0.14, 0.08, sx * 2.6, P.h + 0.05, gz0 + 2.2 + dz, 8);
      const d = MeshBuilder.CreateSphere("diya", { diameter: 0.14, segments: 4 }, scene);
      d.scaling.y = 1.6;
      d.position.set(sx * 2.6, P.h + 0.2, gz0 + 2.2 + dz);
      d.material = mat(scene, "#ffb000", { emissive: 1.8 });
      diyas.push(d);
    }
  }
  const doorLight = new PointLight("sanctumLight", new Vector3(0, P.h + 2.9, gz0 + 2.6), scene);
  doorLight.diffuse = new Color3(1, 0.7, 0.35);
  doorLight.intensity = 1.1;
  doorLight.range = 8;
  lamps.push(doorLight);

  // shikhara (Nagara curvilinear tower) from stacked tiers with rathas
  const baseY = P.h + 5;
  const cz = (gz0 + gz1) / 2;
  const tiers = 10;
  const tierH = 1.25;
  for (let i = 0; i < tiers; i++) {
    const t = i / tiers;
    const w = 8.2 * (1 - 0.7 * Math.pow(t, 1.45));
    const y = baseY + i * tierH;
    cast(box(scene, i % 2 ? PALETTE.sandstone : SHIKHARA_TIER, w, tierH * 0.92, w, 0, y, cz));
    // central projection (bhadra) on each face
    box(scene, PALETTE.sandstone, w * 0.42, tierH * 0.92, w + 0.5, 0, y, cz);
    box(scene, PALETTE.sandstone, w + 0.5, tierH * 0.92, w * 0.42, 0, y, cz);
    // corner mini-shikharas (urushringa) on the lower tiers
    if (i < 4) {
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          cyl(scene, PALETTE.sandstoneDark, 0, w * 0.22, tierH * 1.3, (sx * w) / 2.6, y + tierH * 0.7, cz + (sz * w) / 2.6, 4);
        }
      }
    }
  }
  const topY = baseY + tiers * tierH;
  const amalaka = cyl(scene, PALETTE.sandstone, 3.2, 3.2, 0.8, 0, topY, cz, 20);
  amalaka.scaling.y = 1;
  cast(amalaka);
  cast(cyl(scene, PALETTE.gold, 0.5, 1.2, 0.5, 0, topY + 0.8, cz, 10));
  cast(sphere(scene, PALETTE.gold, 1.1, 0, topY + 1.8, cz, 8));
  cast(cyl(scene, PALETTE.gold, 0, 0.5, 0.9, 0, topY + 2.2, cz, 8));
  // flag (dhvaja)
  cyl(scene, "#5d4037", 0.08, 0.08, 4.2, 0.7, topY + 0.8, cz, 5);
  const flag = MeshBuilder.CreateDisc("dhvaja", { radius: 1.1, tessellation: 3, sideOrientation: Mesh.DOUBLESIDE }, scene);
  flag.position.set(1.6, topY + 4.3, cz);
  flag.rotation.set(0, Math.PI / 2, 0);
  flag.scaling.set(1, 0.6, 1);
  flag.material = mat(scene, PALETTE.saffron, { emissive: 0.25 });
  flag.name = "dhvaja";

  // bell at mandapa entrance
  const bellBeam = box(scene, PALETTE.wood, 2.2, 0.15, 0.15, 0, P.h + 3.25, 5.2);
  bellBeam.name = "bellBeam";
  const bell = MeshBuilder.CreateCylinder("templeBell", { diameterTop: 0.18, diameterBottom: 0.55, height: 0.55, tessellation: 12 }, scene);
  bell.setPivotPoint(new Vector3(0, 0.3, 0));
  bell.position.set(0, P.h + 2.85, 5.2);
  bell.material = mat(scene, PALETTE.gold, { spec: 0.6 });
  cast(bell);

  // aarti plate flame (hidden until aarti)
  const flame = MeshBuilder.CreateSphere("aartiFlame", { diameter: 0.22, segments: 6 }, scene);
  flame.scaling.y = 1.6;
  flame.material = mat(scene, "#ffcc33", { emissive: 1.8 });
  flame.isVisible = false;

  // diyas along the platform edge
  for (let i = 0; i < 14; i++) {
    const side = i % 2 ? 1 : -1;
    const z = P.z0 + 0.5 + Math.floor(i / 2) * 2.2;
    const d = MeshBuilder.CreateSphere("diya", { diameter: 0.16, segments: 4 }, scene);
    d.scaling.y = 1.5;
    d.position.set(side * (P.x1 - 0.3), P.h + 0.12, z);
    d.material = mat(scene, "#ffb000", { emissive: 1 });
    diyas.push(d);
    cyl(scene, "#8e4b1e", 0.22, 0.14, 0.08, side * (P.x1 - 0.3), P.h, z, 8);
  }

  // shoe stand by the gate (inside)
  const ss = POI.shoeStand;
  box(scene, PALETTE.wood, 3.2, 0.1, 0.9, ss.x, 0.35, ss.z);
  box(scene, PALETTE.wood, 3.2, 0.1, 0.9, ss.x, 0.85, ss.z);
  for (const x of [-1.55, 1.55]) box(scene, PALETTE.wood, 0.1, 1, 0.9, ss.x + x, 0, ss.z);
  const shoeCols = ["#2c3e50", "#7b241c", "#d4ac0d", "#1a5276", "#6e2c00"];
  for (let i = 0; i < 6; i++) {
    box(scene, shoeCols[i % shoeCols.length], 0.22, 0.12, 0.32, ss.x - 1.2 + (i % 3) * 1.1, i < 3 ? 0.45 : 0.95, ss.z);
  }
  collider(scene, 3.2, 1, 0.9, ss.x, 0, ss.z);
  sign(scene, ["Remove footwear here", "પગરખાં અહીં ઉતારો · जूते यहाँ उतारें"], 3.4, 0.8, new Vector3(ss.x, 1.7, ss.z - 0.3), 0, "#6e2c00");

  // stone benches in the courtyard, for those who come to sit a while with Mahadev
  bench(scene, 15, -6, Math.PI / 2, true);
  bench(scene, 15, -1.5, Math.PI / 2, true);
  bench(scene, -16.5, -5, -Math.PI / 2, true);

  // tulsi vrindavan in the courtyard
  const vrindavan = box(scene, "#b8603a", 1.1, 1.1, 1.1, 9, 0, 0);
  vrindavan.material = grime.stone("#b8603a");
  Grime.boxUV(vrindavan, 1);
  for (let i = 0; i < 5; i++) sphere(scene, "#4f7a36", 0.45, 9 + (i % 2 ? 0.2 : -0.2), 1.3 + i * 0.12, (i % 3) * 0.15 - 0.15, 4);
  collider(scene, 1.1, 1.1, 1.1, 9, 0, 0);

  // every sandstone surface of the temple (shikhara tiers, gate, roofs, plinths) in weathered
  // sandstone blocks instead of flat colour
  for (const hex of [PALETTE.sandstone, PALETTE.sandstoneDark, SHIKHARA_TIER]) {
    const flat = mat(scene, hex);
    for (const m of scene.meshes) {
      if (before.has(m) || m.material !== flat || !(m instanceof Mesh)) continue;
      m.material = grime.stone(hex);
      Grime.boxUV(m, 2);
    }
  }
  // the marble outside the sanctum (the steps up to the jagati, the mandapa pillars) in cream
  // marble blocks too: flat white boxes glared in the sun. (The sanctum's own floor, z >= gz0, is
  // left as it is.)
  {
    const flat = mat(scene, PALETTE.marble);
    for (const m of scene.meshes) {
      if (before.has(m) || m.material !== flat || !(m instanceof Mesh) || m.position.z >= gz0) continue;
      m.material = grime.stone(MARBLE_OUT);
      Grime.boxUV(m, 1.2);
    }
  }
  // Nandi in dark basalt, as he is carved in Gujarat's Shiva temples
  for (const m of nandi.getChildMeshes()) {
    m.material = grime.stone(m.material === mat(scene, "#566573") ? "#4a4c50" : "#6b6b6b");
    Grime.localBoxUV(m as Mesh, 0.8);
  }

  void root;
}

// -------------------------------------------------------------------------- props

/** Every bench in town, for sitting on: centre and facing (the sitter faces rotY + PI). */
export const BENCHES: { x: number; z: number; rotY: number; y: number }[] = [];
/** The town's textures, for benches placed after the district is built (Dadi's bench). */
let benchGrime: Grime | null = null;

/** A bench at (x, z) turned rotY (any angle); y: the ground under it (the tekri's top is 26 m up). */
export function bench(scene: Scene, x: number, z: number, rotY: number, stone = false, y = 0) {
  BENCHES.push({ x, z, rotY, y });
  const n = new TransformNode("bench", scene);
  n.position.set(x, y, z);
  n.rotation.y = rotY;
  const top = stone ? "#b3a796" : "#6d4c41";
  const g = benchGrime?.getScene() === scene ? benchGrime : null;
  const dress = (m: Mesh, hex: string) => {
    if (!g || hex === "#333") return;
    m.material = stone ? g.stone(hex) : g.wood(hex);
    Grime.localBoxUV(m, stone ? 1 : 1.2);
  };
  dress(box(scene, top, 1.8, 0.08, 0.5, 0, 0.45, 0, { parent: n }), top);
  dress(box(scene, top, 1.8, 0.4, 0.06, 0, 0.55, 0.24, { parent: n }), top);
  for (const sx of [-0.8, 0.8]) dress(box(scene, stone ? "#9c9080" : "#333", stone ? 0.16 : 0.08, 0.45, 0.45, sx, 0, 0, { parent: n }), stone ? "#9c9080" : "#333");
  collider(scene, 1.8, 0.6, 0.5, x, y, z, 0, rotY);
}

/**
 * A municipal street lamp: tapered steel pole on a concrete footing, an arm out over the road
 * (crows perch on it: arm top at 5.5 m, see Animals) and a flat LED head with its glass underneath.
 * (ax, az) is the way the arm points.
 */
function streetLight(scene: Scene, x: number, z: number, ax: number, az: number, bulbMat: StandardMaterial, cast: (m: AbstractMesh) => AbstractMesh): LampSpot {
  const steel = "#56616b";
  box(scene, "#9a9488", 0.42, 0.35, 0.42, x, 0, z);
  cast(cyl(scene, steel, 0.11, 0.19, 5.6, x, 0, z, 8, { physics: true }));
  const along = (d: number, y: number, w: number, h: number, len: number, hex = steel) => {
    const m = box(scene, hex, az ? w : len, h, az ? len : w, x + ax * d, y, z + az * d);
    return m;
  };
  cast(along(0.8, 5.4, 0.08, 0.1, 1.6)); // arm (top at 5.5)
  // diagonal brace from the pole up to the middle of the arm
  const brace = along(0.42, 4.95, 0.05, 0.05, 1.0);
  if (az) brace.rotation.x = -az * 0.62;
  else brace.rotation.z = ax * 0.62;
  // head: a flat slab with its glass (the bulb) underneath
  cast(along(1.55, 5.3, 0.3, 0.13, 0.66, "#4a535b"));
  along(1.55, 5.27, 0.22, 0.03, 0.5).material = bulbMat;
  return { head: new Vector3(x + ax * 1.55, 5.27, z + az * 1.55) };
}
