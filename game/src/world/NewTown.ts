import { type AbstractMesh, Mesh, MeshBuilder, type Scene, Vector3 } from "@babylonjs/core";
import { atlasPlane, bound, box, collider, cyl, mat, rng, sign, sphere } from "../core/helpers";
import { stBus } from "../vehicle/BusBody";
import type { Facades } from "./Facades";
import type { Forest, Species } from "./Foliage";
import { Grime } from "./Grime";
import { BUS_PLATFORM_Y, BUS_STAND, OUTER, TOWERS, WALK_W } from "./layout";
import { HILL, LANE_END_X, TRAIL, TRAIL_HALF, WEST_LANE_Z, nearTrail, terrainY, trailAt } from "./Terrain";

/**
 * What Ratnapur grew into round the old town: the S.T. bus stand on the south road, the tall
 * blocks behind the shops, and the lane west out of town to Ratna Tekri, the picnic hill, with
 * its footpath, a wayside Hanuman deri, and a chhatri, benches and a parapet on the top.
 * Built inside District, so it all goes through the static merge (a few draws).
 */
export interface Kit {
  scene: Scene;
  low: boolean;
  facades: Facades;
  forest: Forest;
  grime: Grime;
  cast: <T extends AbstractMesh>(m: T) => T;
  bench: (scene: Scene, x: number, z: number, rotY: number, stone?: boolean, y?: number) => void;
}

const TOWER_COLOURS = ["#efe3cf", "#f2d7b6", "#dfe8e6", "#f3e9d2", "#e8cfc0", "#d9e2ec", "#f0e0c0", "#e6dccb"];

// ---------------------------------------------------------------- tall buildings

export function buildTowers(k: Kit) {
  const { scene, low, facades } = k;
  const R = rng(1982);
  const dir = { n: new Vector3(0, 0, 1), s: new Vector3(0, 0, -1), e: new Vector3(1, 0, 0), w: new Vector3(-1, 0, 0) };
  for (const t of TOWERS) {
    const colour = TOWER_COLOURS[Math.floor(R() * TOWER_COLOURS.length)];
    if (low && !t.low) continue;
    const ns = t.face === "n" || t.face === "s";
    const fh = t.kind === "mall" ? 4.5 : t.kind === "office" ? 3.6 : 3;
    const H = t.floors * fh;
    box(scene, colour, ns ? t.w : t.d, H, ns ? t.d : t.w, t.x, 0, t.z, { physics: true }).isVisible = false;
    const face = dir[t.face];
    facades.tower({ x: t.x, z: t.z, w: t.w, d: t.d, floors: t.floors, face, colour, kind: t.kind, group: `tower_${t.face}` });
    // signs on the front, readable from the ring road
    const rotY = t.face === "s" ? 0 : t.face === "n" ? Math.PI : t.face === "w" ? Math.PI / 2 : -Math.PI / 2;
    const front = (d: number) => new Vector3(t.x + face.x * d, 0, t.z + face.z * d);
    if (t.kind === "mall") {
      const p = front(t.d / 2 + 0.75);
      p.y = H - 1.6;
      sign(scene, ["RATNAPUR CENTRAL MALL", "રત્નપુર સેન્ટ્રલ મૉલ · रत्नपुर सेंट्रल मॉल"], 11, 2.0, p, rotY, "#7b241c").isPickable = false;
      const q = front(t.d / 2 + 4.45);
      q.y = 3.9;
      sign(scene, ["Multiplex · Food Court", "મલ્ટિપ્લેક્સ · ફૂડ કોર્ટ"], 6.5, 0.9, q, rotY, "#1b4f72").isPickable = false;
    } else if (t.kind === "office") {
      const p = front(t.d / 2 + 0.2);
      p.y = H + 0.6;
      sign(scene, ["RATNAPUR TRADE CENTRE", "રત્નપુર ટ્રેડ સેન્ટર"], 9, 1.0, p, rotY, "#1f3f5a").isPickable = false;
    } else if (R() < 0.6) {
      // the society's name board by the gate
      const names: [string, string][] = [
        ["Shivam Residency", "શિવમ રેસિડેન્સી"],
        ["Gokuldham Society", "ગોકુલધામ સોસાયટી"],
        ["Shanti Heights", "શાંતિ હાઇટ્સ"],
        ["Sai Krupa Apartments", "સાંઈ કૃપા એપાર્ટમેન્ટ"],
        ["Narmada Towers", "નર્મદા ટાવર્સ"],
        ["Umiya Park", "ઉમિયા પાર્ક"],
      ];
      const p = front(t.d / 2 + 0.05);
      p.y = 3.3;
      sign(scene, names[Math.floor(R() * names.length)], 4.2, 0.7, p, rotY, "#5d4037").isPickable = false;
    }
  }
}

// ---------------------------------------------------------------- the S.T. bus stand

/** Shopfronts are skipped on the bus stand's plot (South side, x0..x1). */
export const onBusStand = (centre: number, w: number) => centre + w / 2 > BUS_STAND.x0 && centre - w / 2 < BUS_STAND.x1;

export function buildBusStand(k: Kit) {
  const { scene, grime, cast } = k;
  const S = BUS_STAND;
  const kerb = -OUTER; // the road side of the footpath
  const back = -(OUTER + WALK_W) - 3.8; // back wall of the shelter
  const mid = (S.shelterX0 + S.shelterX1) / 2;
  const len = S.shelterX1 - S.shelterX0;
  // platform paving (the footpath carried back under the shelter) and the depot yard
  const pave = MeshBuilder.CreateBox("busPlatform", { width: len + 2, height: BUS_PLATFORM_Y, depth: -(OUTER + WALK_W) - back }, scene);
  pave.position.set(mid, BUS_PLATFORM_Y / 2, (-(OUTER + WALK_W) + back) / 2);
  pave.material = grime.paving;
  Grime.planarUV(pave, 2.4);
  const yard = MeshBuilder.CreateBox("busYard", { width: S.x1 - S.x0, height: 0.04, depth: 8 }, scene);
  yard.position.set((S.x0 + S.x1) / 2, 0.02, back - 4);
  yard.material = grime.asphalt;
  Grime.planarUV(yard, 11);
  // yard markings: a bay for the parked bus
  for (const z of [back - 1.2, back - 6.8]) box(scene, "#e8e2cf", 14, 0.01, 0.15, 32, 0.04, z);

  // the shelter: a cream concrete canopy on steel columns along the back, a red fascia
  const roofY = 3.3;
  const depth = back - kerb + 0.2; // negative
  for (let x = S.shelterX0 + 0.5; x <= S.shelterX1 - 0.5 + 1e-3; x += (len - 1) / 4) {
    cast(box(scene, "#5d6d7e", 0.2, roofY, 0.2, x, 0, back + 0.35, { physics: true }));
  }
  const roof = cast(box(scene, "#e8dcc4", len + 0.6, 0.16, -depth - 1.4, mid, roofY, (back + kerb) / 2 - 0.3));
  roof.rotation.x = -0.04; // falls towards the road for the rain
  box(scene, "#b3261e", len + 0.7, 0.45, 0.12, mid, roofY - 0.28, kerb - 1.45);
  // back wall: cream with a red dado, the route board on it
  cast(box(scene, "#efe6cf", len, 2.6, 0.25, mid, 0, back, { physics: true }));
  box(scene, "#b3261e", len, 0.5, 0.27, mid, 0, back);
  routeBoard(scene, new Vector3(mid, 2.3, back + 0.15), Math.PI);
  // concrete benches along the back wall, facing the road (on the platform's paving)
  for (const x of [S.shelterX0 + 2.2, S.shelterX0 + 5.2, mid + 4.2, mid + 7.2]) k.bench(scene, x, back + 0.75, Math.PI, true, BUS_PLATFORM_Y);
  // the stand's name on a pole at the west end, and a smaller board at each end of the canopy
  cyl(scene, "#7f8c8d", 0.12, 0.12, 4.2, S.shelterX0 - 0.6, 0, kerb - 0.6, 6, { physics: true });
  sign(scene, ["S.T. BUS STAND", "એસ.ટી. બસ સ્ટેન્ડ · एस.टी. बस स्टैंड"], 3.6, 1.0, new Vector3(S.shelterX0 - 0.6, 4.0, kerb - 0.66), Math.PI, "#b3261e").isPickable = false;
  sign(scene, ["Ratnapur S.T. Depot", "રત્નપુર એસ.ટી. ડેપો · रत्नपुर एस.टी. डिपो"], 7, 0.8, new Vector3(mid, roofY + 0.5, kerb - 1.38), Math.PI, "#7b241c").isPickable = false;
  // a dustbin and a water cooler (piyau) under the canopy
  cyl(scene, "#2e7d32", 0.5, 0.45, 0.8, S.shelterX0 + 0.9, 0.1, back + 0.6, 8, { physics: true });
  box(scene, "#c8ccd0", 0.9, 1.2, 0.6, mid + 2, 0.1, back + 0.45, { physics: true });
  box(scene, "#2471a3", 0.92, 0.2, 0.62, mid + 2, 0.9, back + 0.45);
  sign(scene, ["Piyau · પીવાનું પાણી", "पीने का पानी"], 0.9, 0.4, new Vector3(mid + 2, 0.75, back + 0.77), Math.PI, "#1a5276").isPickable = false;

  // the snack kiosk at the east end: nashta, pan, cold drinks
  const kx = S.shelterX1 + 1.8;
  const kz = back + 1.4;
  cast(box(scene, "#d35400", 2.4, 2.3, 1.8, kx, 0.1, kz, { physics: true }));
  box(scene, "#3b2a1a", 1.9, 1.0, 0.02, kx, 1.15, kz + 0.91);
  box(scene, "#f4d03f", 2.8, 0.1, 1.2, kx, 2.35, kz + 1.2).rotation.x = 0.2;
  for (let i = 0; i < 8; i++) box(scene, ["#e74c3c", "#f1c40f", "#3498db", "#27ae60"][i % 4], 0.16, 0.24, 0.02, kx - 0.8 + i * 0.22, 1.85, kz + 0.93);
  sign(scene, ["Nashta · Pan · Cold Drinks", "નાસ્તો · પાન · ઠંડા પીણાં"], 2.4, 0.5, new Vector3(kx, 2.75, kz + 0.92), Math.PI, "#145a32").isPickable = false;

  // the depot office at the back of the yard: ticket window, enquiry, a clock
  const dz = back - 8 - 3.5;
  const dw = 18;
  box(scene, "#e9e1c9", dw, 6, 7, mid, 0, dz, { physics: true }).isVisible = false;
  k.facades.building({ x: mid, z: dz, w: dw, d: 7, h: 6, face: new Vector3(0, 0, 1), colour: "#e9e1c9", ground: "blank", group: "busstand" });
  box(scene, "#efe8da", dw + 0.4, 0.35, 7.4, mid, 6, dz);
  box(scene, "#b3261e", dw + 0.3, 0.6, 7.3, mid, 4.2, dz);
  const fz = dz + 3.52;
  for (const [x, lines] of [
    [mid - 5, ["Ticket · ટિકિટ", "टिकट · Booking"]],
    [mid, ["Enquiry · પૂછપરછ", "पूछताछ"]],
    [mid + 5, ["Parcel · પાર્સલ", "पार्सल · Cloak Room"]],
  ] as [number, string[]][]) {
    box(scene, "#2b3440", 2.4, 1.3, 0.04, x, 1.0, fz);
    box(scene, "#c9c2b2", 2.8, 0.1, 0.5, x, 0.95, fz + 0.2);
    sign(scene, lines, 2.6, 0.55, new Vector3(x, 2.75, fz + 0.03), Math.PI, "#1b4f72").isPickable = false;
  }
  sign(scene, ["RATNAPUR S.T. DEPOT", "રત્નપુર એસ.ટી. ડેપો · रत्नपुर एस.टी. डिपो"], 10, 1.2, new Vector3(mid, 5.15, fz + 0.04), Math.PI, "#7b241c").isPickable = false;
  // the clock over the door
  const clock = MeshBuilder.CreateCylinder("depotClock", { diameter: 1.0, height: 0.08, tessellation: 20 }, scene);
  clock.rotation.x = Math.PI / 2;
  clock.position.set(mid + 7.6, 3.5, fz + 0.06);
  clock.material = mat(scene, "#fdfefe");
  box(scene, "#111111", 0.04, 0.34, 0.02, mid + 7.6, 3.5, fz + 0.12);
  box(scene, "#111111", 0.26, 0.04, 0.02, mid + 7.7, 3.5, fz + 0.12);

  // the avenue's gulmohar, at the back corner of the yard
  k.forest.plant("gulmohar", S.x1 - 2.5, back - 6.5);
  k.forest.plant("neem", S.x0 + 2, back - 6);
}

/** The route board: where the buses go, from which platform, when (Gujarati, English, Hindi). */
function routeBoard(scene: Scene, pos: Vector3, rotY: number) {
  const rows: [string, string, string, string, string][] = [
    ["1", "અમદાવાદ", "Ahmedabad", "अहमदाबाद", "17:30 · 19:00"],
    ["2", "રાજકોટ", "Rajkot", "राजकोट", "18:15"],
    ["3", "જૂનાગઢ · સોમનાથ", "Junagadh · Somnath", "जूनागढ़ · सोमनाथ", "18:40"],
    ["4", "દ્વારકા", "Dwarka", "द्वारका", "20:00"],
    ["5", "વડોદરા · સુરત", "Vadodara · Surat", "वडोदरा · सूरत", "21:30"],
  ];
  const w = 6.4;
  const h = 2.0;
  const plane = atlasPlane(scene, "routeBoard", w, h, 160, (ctx, W, H) => {
    ctx.fillStyle = "#14325c";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#b3261e";
    ctx.fillRect(0, 0, W, H * 0.2);
    ctx.fillStyle = "#fff6dc";
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    ctx.font = `bold ${Math.floor(H * 0.1)}px "Nirmala UI", "Segoe UI", sans-serif`;
    ctx.fillText("બસ સમયપત્રક · Bus Timings · बस समय सारणी", W / 2, H * 0.1, W - 8);
    const rh = (H * 0.8) / rows.length;
    ctx.font = `bold ${Math.floor(rh * 0.5)}px "Nirmala UI", "Segoe UI", sans-serif`;
    const cols = [0.035, 0.22, 0.46, 0.7, 0.9];
    rows.forEach((r, i) => {
      const y = H * 0.2 + rh * (i + 0.5);
      if (i % 2) {
        ctx.fillStyle = "rgba(255,255,255,0.07)";
        ctx.fillRect(0, y - rh / 2, W, rh);
      }
      r.forEach((t, c) => {
        ctx.fillStyle = c === 0 ? "#ffd54f" : c === 4 ? "#9ee6a0" : "#fff6dc";
        ctx.fillText(t, W * cols[c], y, W * (c === 0 ? 0.06 : 0.23));
      });
    });
  }, "stRouteBoard");
  plane.position.copyFrom(pos);
  plane.rotation.y = rotY;
  plane.isPickable = false;
  return plane;
}

/** A parked S.T. bus in the depot yard (built after the static merge: its wheels are bones). */
export function parkBus(scene: Scene) {
  const back = -(OUTER + WALK_W) - 3.8;
  const m = stBus(scene, "stBusParked");
  m.root.position.set(32, 0, back - 4);
  m.root.rotation.y = Math.PI / 2;
  collider(scene, m.length, 3, m.width, 32, 0, back - 4);
  return m;
}

// ---------------------------------------------------------------- the lane west and Ratna Tekri

/** The lane west out of town: no shops built across it (West side). */
export const onWestLane = (centre: number, w: number) => Math.abs(centre - WEST_LANE_Z) < w / 2 + 3.5;

export function buildTekri(k: Kit) {
  const { scene, low, forest, grime, cast } = k;
  const R = rng(4096);

  // ---- the lane: from the outer footpath out past the backs of the houses to the hill's foot
  const x0 = -(OUTER + WALK_W);
  const len = x0 - LANE_END_X;
  const lane = MeshBuilder.CreateBox("westLane", { width: len, height: 0.04, depth: 5.5 }, scene);
  lane.position.set((x0 + LANE_END_X) / 2, 0.03, WEST_LANE_Z);
  // a kachcha lane: packed earth, pebbles and dry grass (it was one flat grey-brown)
  lane.material = grime.earth;
  Grime.planarUV(lane, 3);
  const sg = sign(scene, ["Ratna Tekri · Picnic Point →", "રત્ન ટેકરી · रत्न टेकरी"], 4.6, 0.9, new Vector3(x0 - 1.2, 3.1, WEST_LANE_Z + 3.6), -Math.PI / 2, "#145a32");
  sg.isPickable = false;
  cyl(scene, "#7f8c8d", 0.1, 0.1, 3.2, x0 - 1.2, 0, WEST_LANE_Z + 3.6, 6);
  for (const z of [-6.5, 6.5]) for (let x = x0 - 22; x > LANE_END_X + 3; x -= 9) forest.plant(R() < 0.5 ? "neem" : "ashoka", x, WEST_LANE_Z + z + (R() - 0.5));

  // ---- the footpath: whitewashed stones along both edges
  const stoneStep = low ? 5 : 2.6;
  let acc = 0;
  for (let i = 1; i < TRAIL.length; i++) {
    const a = TRAIL[i - 1];
    const b = TRAIL[i];
    const seg = Math.hypot(b.x - a.x, b.z - a.z);
    acc += seg;
    if (acc < stoneStep) continue;
    acc = 0;
    const tx = (b.x - a.x) / seg;
    const tz = (b.z - a.z) / seg;
    if (Math.hypot(b.x - HILL.x, b.z - HILL.z) < HILL.top) break; // the terrace has its own parapet
    for (const side of [-1, 1]) {
      const x = b.x - tz * side * (TRAIL_HALF + 0.3);
      const z = b.z + tx * side * (TRAIL_HALF + 0.3);
      const s = box(scene, (i >> 1) % 4 === 0 ? "#e67e22" : "#efeae0", 0.34, 0.2, 0.26, x, terrainY(x, z) - 0.06, z, { rotY: Math.atan2(tx, tz) });
      s.receiveShadows = true;
    }
  }

  // ---- the wayside Hanuman deri, halfway up, set into the slope above the path
  {
    const s = 0.5;
    const p = trailAt(s);
    const q = trailAt(s + 0.01);
    const tx = q.x - p.x;
    const tz = q.z - p.z;
    const tl = Math.hypot(tx, tz);
    // uphill side: towards the top
    let nx = -tz / tl;
    let nz = tx / tl;
    if ((HILL.x - p.x) * nx + (HILL.z - p.z) * nz < 0) {
      nx = -nx;
      nz = -nz;
    }
    const cx = p.x + nx * (TRAIL_HALF + 1.1);
    const cz = p.z + nz * (TRAIL_HALF + 1.1);
    const y = p.y;
    const face = Math.atan2(-nx, -nz); // the doorway looks out over the path
    const rotY = face;
    const stone = grime.stone("#efeae0");
    const plinth = box(scene, "#efeae0", 1.6, 0.9, 1.6, cx, y - 0.5, cz, { physics: true, rotY });
    plinth.material = stone;
    Grime.boxUV(plinth, 2);
    cast(box(scene, "#e67e22", 1.1, 1.1, 1.1, cx, y + 0.4, cz, { physics: true, rotY }));
    const door = box(scene, "#3b2a1a", 0.5, 0.75, 0.04, cx - nx * 0.56, y + 0.45, cz - nz * 0.56, { rotY });
    void door;
    sphere(scene, "#d35400", 0.36, cx - nx * 0.4, y + 0.72, cz - nz * 0.4, 6); // the murti, sindoor-red
    cast(cyl(scene, "#e67e22", 0, 1.3, 1.1, cx, y + 1.5, cz, 4, { rotY: rotY + Math.PI / 4 }));
    sphere(scene, "#d4a017", 0.2, cx, y + 2.65, cz, 6);
    cyl(scene, "#5d4037", 0.05, 0.05, 2.6, cx + nx * 0.5, y + 1.5, cz + nz * 0.5, 5);
    const flag = MeshBuilder.CreateDisc("deriFlag", { radius: 0.45, tessellation: 3, sideOrientation: Mesh.DOUBLESIDE }, scene);
    flag.position.set(cx + nx * 0.5 + 0.35, y + 3.8, cz + nz * 0.5);
    flag.scaling.set(1, 0.6, 1);
    flag.rotation.y = Math.PI / 2;
    flag.material = mat(scene, "#f28c1e", { emissive: 0.25 });
    for (let i = 0; i < 5; i++) sphere(scene, i % 2 ? "#f39c12" : "#f1c40f", 0.16, cx - nx * 0.62 + (i - 2) * 0.12 * nz, y + 0.42, cz - nz * 0.62 - (i - 2) * 0.12 * nx, 4);
  }

  // ---- the top terrace: parapet on the town side, benches, the chhatri, a picnic durrie
  const T = HILL.h;
  const P = (ang: number, r: number) => new Vector3(HILL.x + Math.cos((ang * Math.PI) / 180) * r, T, HILL.z + Math.sin((ang * Math.PI) / 180) * r);
  const parapet = grime.stone("#cdbb9a");
  for (let a = -112; a < 4; a += 8) {
    const p = P(a + 4, HILL.top - 0.2);
    const w = 2 * (HILL.top - 0.2) * Math.sin((4 * Math.PI) / 180) + 0.05;
    const ar = ((a + 4) * Math.PI) / 180;
    // box length along the arc's tangent (-sin, cos): rotation.y turns local x to (cos θ, -sin θ)
    const m = box(scene, "#cdbb9a", w, 0.75, 0.38, p.x, T - 0.05, p.z, { physics: true, rotY: Math.atan2(-Math.cos(ar), -Math.sin(ar)) });
    m.material = parapet;
    Grime.boxUV(m, 2);
    box(scene, "#e8dcc4", w, 0.08, 0.46, p.x, T + 0.7, p.z, { rotY: m.rotation.y });
  }
  // benches just inside it, each looking out (the town lies at about -26°)
  for (const a of [-86, -58, -30, -6]) {
    const p = P(a, HILL.top - 1.6);
    const out = Math.atan2(Math.cos((a * Math.PI) / 180), Math.sin((a * Math.PI) / 180));
    k.bench(scene, p.x, p.z, out - Math.PI, true, T);
  }
  // the chhatri: six sandstone pillars on a plinth under a dome, at the back of the terrace
  {
    const c = P(150, 4.4);
    const ss = grime.stone("#d9a86c");
    const plinth = cyl(scene, "#d9a86c", 4.4, 4.6, 0.3, c.x, T, c.z, 6, { physics: true });
    plinth.material = ss;
    Grime.boxUV(plinth, 2);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const pil = cast(cyl(scene, "#d9a86c", 0.24, 0.3, 2.5, c.x + Math.cos(a) * 1.75, T + 0.3, c.z + Math.sin(a) * 1.75, 8, { physics: true }));
      pil.material = ss;
    }
    const ent = cyl(scene, "#b9824a", 4.5, 4.3, 0.36, c.x, T + 2.8, c.z, 6);
    ent.material = grime.stone("#b9824a");
    const dome = MeshBuilder.CreateSphere("chhatriDome", { diameter: 3.4, segments: 8, slice: 0.5 }, scene);
    dome.position.set(c.x, T + 3.16, c.z);
    dome.material = mat(scene, "#e3c391");
    cast(dome);
    cyl(scene, "#d4a017", 0.18, 0.5, 0.35, c.x, T + 4.85, c.z, 8);
    sphere(scene, "#d4a017", 0.36, c.x, T + 5.35, c.z, 6);
    cyl(scene, "#d4a017", 0, 0.16, 0.4, c.x, T + 5.45, c.z, 5);
  }
  // the name board by where the path comes up
  {
    const p = P(48, HILL.top - 0.8);
    cyl(scene, "#7f8c8d", 0.1, 0.1, 2.4, p.x, T, p.z, 6);
    sign(scene, ["Ratna Tekri · Picnic Point", "રત્ન ટેકરી · रत्न टेकरी · 26 m"], 2.8, 0.8, new Vector3(p.x, T + 2.6, p.z), Math.atan2(HILL.x - p.x, HILL.z - p.z) + Math.PI, "#145a32").isPickable = false;
  }
  // a durrie spread for a picnic, with a steel tiffin and a basket
  {
    const p = P(-48, 4.2);
    const rot = Math.atan2(Math.cos((-48 * Math.PI) / 180), Math.sin((-48 * Math.PI) / 180));
    box(scene, "#a93226", 2.4, 0.02, 1.7, p.x, T + 0.005, p.z, { rotY: rot });
    // yellow stripes across it (its local z runs (sin, cos) of its turn)
    for (const o of [-0.6, 0, 0.6]) box(scene, "#f4d03f", 2.42, 0.022, 0.12, p.x + Math.sin(rot) * o, T + 0.006, p.z + Math.cos(rot) * o, { rotY: rot });
    cyl(scene, "#c8ccd0", 0.26, 0.26, 0.42, p.x + 0.3, T, p.z - 0.2, 10);
    cyl(scene, "#8d6e63", 0.5, 0.36, 0.3, p.x - 0.5, T, p.z + 0.3, 8);
  }

  // ---- trees: shade on the terrace, and scattered up the slopes (clear of the path)
  for (const [a, r, sp] of [[120, 7.6, "neem"], [190, 7.8, "peepal"], [70, 7.8, "gulmohar"], [235, 7.4, "neem"]] as [number, number, Species][]) {
    const p = P(a, r);
    forest.plant(sp, p.x, p.z, T, 0.85);
  }
  const want = low ? 26 : 60;
  for (let n = 0, tries = 0; n < want && tries < 600; tries++) {
    const a = R() * Math.PI * 2;
    const r = HILL.top + 3 + Math.sqrt(R()) * (HILL.r - HILL.top - 2);
    const x = HILL.x + Math.cos(a) * r;
    const z = HILL.z + Math.sin(a) * r;
    if (x > -100 && Math.abs(z - WEST_LANE_Z) < 9) continue;
    if (nearTrail(x, z).d < TRAIL_HALF + 2.6) continue;
    const near = r < 40 && R() < 0.5;
    const kinds: Species[] = near ? ["neem", "amaltas", "neem", "gulmohar"] : ["grove", "groveTall", "grove"];
    forest.plant(kinds[Math.floor(R() * kinds.length)], x, z, terrainY(x, z) - 0.1, 0.8 + R() * 0.4, false, !near);
    n++;
  }
}

/**
 * Walls round the walkable part of the tekri (a ring at HILL.wall, outside the town's own box), and
 * the town's west wall with the lane's opening. Returns nothing: colliders only.
 */
export function tekriBounds(scene: Scene, B: number) {
  const gap = 3.2;
  const z0 = WEST_LANE_Z - gap;
  const z1 = WEST_LANE_Z + gap;
  bound(scene, 1, 12, z0 + B, -B, 0, (z0 - B) / 2);
  bound(scene, 1, 12, B - z1, -B, 0, (z1 + B) / 2);
  const N = 32;
  const inTown = (x: number, z: number) => Math.abs(x) < B - 0.3 && Math.abs(z) < B - 0.3;
  for (let i = 0; i < N; i++) {
    const a0 = (i / N) * Math.PI * 2;
    const a1 = ((i + 1) / N) * Math.PI * 2;
    const x0 = HILL.x + Math.cos(a0) * HILL.wall;
    const zA = HILL.z + Math.sin(a0) * HILL.wall;
    const x1 = HILL.x + Math.cos(a1) * HILL.wall;
    const zB = HILL.z + Math.sin(a1) * HILL.wall;
    if (inTown(x0, zA) && inTown(x1, zB)) continue;
    const len = Math.hypot(x1 - x0, zB - zA) + 0.6;
    const yb = Math.min(terrainY(x0, zA), terrainY(x1, zB)) - 4;
    bound(scene, len, 70, 1, (x0 + x1) / 2, yb, (zA + zB) / 2, Math.atan2(zB - zA, x1 - x0) * -1);
  }
}
