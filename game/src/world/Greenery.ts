import { MeshBuilder, type Scene } from "@babylonjs/core";
import { addStatic, box, rng } from "../core/helpers";
import type { Forest, Species } from "./Foliage";
import { Grime } from "./Grime";
import { BEACH_X0 } from "./Landscape";
import { BUS_STAND, MARKET, OUTER, WALK_W, inTower } from "./layout";
import { HILL, WEST_LANE_Z } from "./Terrain";

/**
 * A green town, after Gandhinagar: tree-lined avenues, lawns with clipped hedges, bougainvillea and
 * kaner, amaltas and gulmohar in flower, and belts of trees all round the town that show green over
 * the rooftops.
 *
 * - Gardens on the free parts of the temple plaza (north of the compound, between it and the
 *   colony houses, and the two corners south of it), clear of the spawn, the car, the chabutro,
 *   the temple gate and every path a mission uses.
 * - An avenue of trees in tree pits along the kerb of the outer footpath all round the ring road.
 * - Belts of cheap far trees (coarse clumps, no leaf cards, no colliders, no shadows) between the
 *   backs of the outer buildings and the hills.
 *
 * Everything goes through the Forest (thin instances: a few draws in all) and the static merge
 * (lawns, edging and hedges end up as one mesh per material). Low graphics plant fewer shrubs and a
 * sparser belt. Uses its own random streams, so the rest of the town is unchanged.
 */
export function plantGreenery(scene: Scene, forest: Forest, grime: Grime, low: boolean, beachLaneZ: number) {
  const R = rng(1960); // Gandhinagar's founding year

  // ---------------------------------------------------------------- pieces
  /** A lawn a few cm above the paving, with a low concrete edging. */
  const lawn = (x0: number, x1: number, z0: number, z1: number) => {
    const m = MeshBuilder.CreateBox("lawn", { width: x1 - x0, height: 0.05, depth: z1 - z0 }, scene);
    m.position.set((x0 + x1) / 2, 0.035, (z0 + z1) / 2);
    m.material = grime.lawn;
    Grime.planarUV(m, 5);
    m.receiveShadows = true;
    const e = 0.14;
    const edge = "#c9c2b2";
    box(scene, edge, x1 - x0 + e, 0.1, e, (x0 + x1) / 2, 0, z0);
    box(scene, edge, x1 - x0 + e, 0.1, e, (x0 + x1) / 2, 0, z1);
    box(scene, edge, e, 0.1, z1 - z0, x0, 0, (z0 + z1) / 2);
    box(scene, edge, e, 0.1, z1 - z0, x1, 0, (z0 + z1) / 2);
  };
  /** A clipped hedge from (x0, z0) to (x1, z1) along one axis, solid to walk into. */
  const hedge = (x0: number, z0: number, x1: number, z1: number, h = 0.8) => {
    const alongX = Math.abs(x1 - x0) > Math.abs(z1 - z0);
    const len = alongX ? Math.abs(x1 - x0) : Math.abs(z1 - z0);
    const m = MeshBuilder.CreateBox("hedge", { width: alongX ? len : 0.6, height: h, depth: alongX ? 0.6 : len }, scene);
    m.position.set((x0 + x1) / 2, 0.05 + h / 2, (z0 + z1) / 2);
    m.material = grime.hedge;
    Grime.boxUV(m, 1.4);
    m.receiveShadows = true;
    addStatic(m);
  };
  /** A hedge along one edge, broken by gaps [from, to] (in the same coordinate as the run). */
  const hedgeRun = (axis: "x" | "z", at: number, from: number, to: number, gaps: [number, number][] = []) => {
    let a = from;
    for (const [g0, g1] of [...gaps].sort((p, q) => p[0] - q[0])) {
      if (g0 - a > 0.8) axis === "x" ? hedge(a, at, g0, at) : hedge(at, a, at, g0);
      a = g1;
    }
    if (to - a > 0.8) axis === "x" ? hedge(a, at, to, at) : hedge(at, a, at, to);
  };
  const tree = (species: Species, x: number, z: number, scale = 0.9 + R() * 0.2) => forest.plant(species, x, z, 0.06, scale);
  let shrubN = 0;
  /** A flowering shrub (low graphics keep every other one). */
  const shrub = (x: number, z: number, kind: Species = R() < 0.6 ? "bougainvillea" : "kaner") => {
    if (low && shrubN++ % 2) return;
    forest.plant(kind, x, z, 0.06, 0.85 + R() * 0.35, false);
  };

  // ---------------------------------------------------------------- north garden (behind the temple)
  {
    const [x0, x1, z0, z1] = [-24, 27, 35.6, 42];
    lawn(x0, x1, z0, z1);
    const kinds: Species[] = ["amaltas", "neem", "gulmohar", "amaltas", "neem"];
    [-19, -8, 3, 14, 24].forEach((x, i) => tree(kinds[i], x, 39.6));
    for (let x = x0 + 1.5; x < x1 - 1; x += 3.4) if (![-19, -8, 3, 14, 24].some((t) => Math.abs(t - x) < 1.6)) shrub(x, 36.5, "bougainvillea");
    hedgeRun("x", 41.6, x0 + 0.4, x1 - 0.4, [[-14.5, -12.5], [-2.5, -0.5], [8.5, 10.5], [19, 21]]);
  }

  // ---------------------------------------------------------------- east garden (temple wall to the colony houses)
  {
    // a paved path is left in front of the house doors (x 28.95): the sabzi-wala's laari runs
    // along it (x 27.95, see Game), so the lawn stops at 26.8
    const [x0, x1, z0, z1] = [23.2, 26.8, -12.5, 33.5];
    lawn(x0, x1, z0, z1);
    tree("amaltas", 25.2, -5.5);
    tree("neem", 25.2, 9);
    tree("amaltas", 25.2, 24);
    for (let z = z0 + 1.2; z < z1 - 0.8; z += 3) if (![-5.5, 9, 24].some((t) => Math.abs(t - z) < 2)) shrub(23.9, z, "kaner");
    // bougainvillea either side of each house's path, set back off the lane's edge: the laari's
    // customers walk the lawn's margin (x 26.35) and wait there (see world/sabziLane.ts)
    for (const zd of [-2, 15, 32]) for (const s of [-1.7, 1.7]) if (zd + s < z1 - 0.5) shrub(25.0, zd + s, "bougainvillea");
  }

  // ---------------------------------------------------------------- south-east garden (beside the parked car)
  {
    const [x0, x1, z0, z1] = [13.2, 26.8, -40.2, -16];
    lawn(x0, x1, z0, z1);
    // (a gulmohar already stands at 16, -24)
    tree("amaltas", 23.5, -20);
    tree("neem", 22.5, -36.8);
    tree("gulmohar", 15.8, -37);
    tree("ashoka", 25.8, -29.5, 0.95);
    hedgeRun("x", -39.8, x0 + 0.4, x1 - 0.4, [[18.6, 20.6]]);
    hedgeRun("z", x0 + 0.4, z0 + 0.6, z1 - 0.4, [[-31, -27.5]]);
    for (const [x, z] of [[14.6, -17.4], [24.5, -17.4], [19.5, -30], [21.6, -27.6], [17.6, -32.2], [24.4, -38.4], [14.8, -33.5]]) shrub(x, z);
  }

  // ---------------------------------------------------------------- south-west garden (by the chabutro)
  {
    const [x0, x1, z0, z1] = [-25.6, -11.6, -39.2, -16];
    lawn(x0, x1, z0, z1);
    // (a neem already stands at -16, -30)
    tree("amaltas", -21, -20.5);
    tree("gulmohar", -22.4, -35.6);
    tree("neem", -14.2, -21.2, 0.85);
    hedgeRun("x", -38.8, x0 + 0.4, x1 - 0.4, [[-18.5, -16.5]]);
    hedgeRun("z", x1 - 0.4, z0 + 0.6, z1 - 0.4, [[-29.5, -26]]);
    for (const [x, z] of [[-24.6, -17.4], [-12.6, -17.4], [-19.4, -26.6], [-24.4, -28.5], [-13, -34.5], [-18.6, -36.6]]) shrub(x, z);
  }

  // ---------------------------------------------------------------- the park: shrubs by the benches
  for (const z of [-30, -15, 20, 32]) {
    shrub(-27.2, z - 1.9, "kaner");
    shrub(-27.2, z + 1.9, "bougainvillea");
  }

  // ---------------------------------------------------------------- avenue: tree pits along the outer kerb
  {
    const at = OUTER + 0.8;
    const mouth = MARKET.halfW + WALK_W + 2.5;
    const kinds: Species[] = ["neem", "amaltas", "neem", "gulmohar", "neem", "amaltas", "ashoka"];
    let k = 0;
    const pit = (x: number, z: number) => {
      // (the footpath's top is at 0.1)
      box(scene, "#c9c2b2", 1.3, 0.16, 1.3, x, 0, z); // whitewashed kerb of the pit
      box(scene, "#5c4a36", 1.1, 0.135, 1.1, x, 0.005, z); // earth inside, a little below the kerb
    };
    const sides: { x: (t: number) => number; z: (t: number) => number; skip: (t: number) => boolean }[] = [
      // north: the welcome arch's post stands on this footpath at x -26
      { x: (t) => t, z: () => at, skip: (t) => Math.abs(t + 26) < 4 },
      // south: the market street's mouth and the S.T. bus stand
      { x: (t) => t, z: () => -at, skip: (t) => Math.abs(t) < mouth || (t > BUS_STAND.shelterX0 - 1.5 && t < BUS_STAND.shelterX1 + 3.5) },
      // east: the lane down to the beach
      { x: () => at, z: (t) => t, skip: (t) => Math.abs(t - beachLaneZ) < 6.5 },
      // west: the lane out to Ratna Tekri
      { x: () => -at, z: (t) => t, skip: (t) => Math.abs(t - WEST_LANE_Z) < 4 },
    ];
    for (const s of sides) {
      for (let t = -45; t <= 46; t += 11.5) {
        if (s.skip(t)) continue;
        const x = s.x(t);
        const z = s.z(t);
        pit(x, z);
        const kind = kinds[k++ % kinds.length];
        // smaller than the plaza's trees, so the crowns stay off the shop fronts
        forest.plant(kind, x, z, 0.1, kind === "ashoka" ? 0.85 : 0.74 + R() * 0.1, true, true);
      }
    }
  }

  // ---------------------------------------------------------------- belts of trees round the town
  {
    const G = rng(19);
    const step = low ? 14 : 10.5;
    for (let x = -128; x < BEACH_X0 - 4; x += step) {
      for (let z = -128; z < 128; z += step) {
        const px = x + (G() - 0.5) * step * 0.8;
        const pz = z + (G() - 0.5) * step * 0.8;
        const tall = G() < 0.3;
        const scale = 0.85 + G() * 0.55;
        if (Math.max(Math.abs(px), Math.abs(pz)) < 80) continue; // the town and its outer buildings
        if (Math.hypot(px, pz) > 132) continue; // the hills rise beyond
        if (low && Math.max(Math.abs(px), Math.abs(pz)) > 106) continue; // low graphics: the nearest belt only
        if (Math.abs(px) < 30 && pz < -55 && pz > -106) continue; // the market street's shops
        if (px > 50 && Math.abs(pz - beachLaneZ) < 8) continue; // the lane to the beach
        if (px > BEACH_X0 - 6) continue;
        if (inTower(px, pz, 3)) continue; // the tall blocks of the new town
        if (px < -55 && Math.abs(pz - WEST_LANE_Z) < 7) continue; // the lane to Ratna Tekri
        if (Math.hypot(px - HILL.x, pz - HILL.z) < HILL.r + 2) continue; // the tekri has its own trees
        if (pz < -55 && px > BUS_STAND.x0 - 2 && px < BUS_STAND.x1 + 2 && pz > BUS_STAND.z1 - 4) continue; // the bus depot
        forest.plant(tall ? "groveTall" : "grove", px, pz, 0, scale, false);
      }
    }
  }
}
