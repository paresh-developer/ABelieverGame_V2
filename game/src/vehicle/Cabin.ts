/**
 * Inside the vehicles people ride in: where the seats are, how one gets to them, and what is solid. Plain numbers in
 * the vehicle's own frame (pivot on the ground at its centre, facing +z, the kerb on the left at -x), shared by the
 * models (VehicleModels, BusBody), the riders who get on, sit, ride and get off (Ride, Boarding) and the tests that
 * hold them to it.
 *
 * Two ways in:
 *  - "walk" (the buses): up the door steps, along the aisle, a step into the row, a turn to face forward and sit back;
 *  - "perch" (the auto, the car's back seat): back up to the open side or door, sit on the seat's edge, then swing the
 *    legs in, turning to face forward while sliding across onto the seat (the feet come up onto the floor).
 */

export interface XZ {
  x: number;
  z: number;
}

export interface Seat {
  /** Where the hips are once seated (the body's root is under them), and the cushion's top and the floor there. */
  x: number;
  z: number;
  top: number;
  floor: number;
  /** Facing (0 = forward, +z). */
  yaw: number;
  /** "walk" seats: the spot in front of the seat where one stands before sitting, and the aisle point level with it. */
  stand: XZ;
  aisle: XZ;
  /** "perch" seats: the hips on the seat's edge facing out, and the spot outside where one stands before sitting. */
  perch?: { x: number; z: number; yaw: number; out: XZ };
  /** The seat nearer the window first: someone at the window can't get out past someone sitting on the aisle side. */
  inner?: number;
  /** Index in Cabin.seats. */
  i: number;
}

/** A solid part: an axis-aligned box in the vehicle's frame. */
export interface Solid {
  name: string;
  min: [number, number, number];
  max: [number, number, number];
}

export interface Cabin {
  kind: "bus" | "auto" | "car";
  way: "walk" | "perch";
  seats: Seat[];
  /** The bus's door steps: a flight along x from `a0` (outside, on the ground) to `a1` (level with the floor), over
   *  z0..z1, with n treads (the last level with the floor). */
  steps?: { a0: number; a1: number; z0: number; z1: number; n: number };
  /** The kerb spot outside the door, the top of the steps, and the aisle's line (x). */
  doorOut: XZ;
  doorIn?: XZ;
  /** From the top of the steps to the aisle: the points walked through (then along the aisle to the seat's row). */
  entry?: XZ[];
  aisleX: number;
  floor: number;
  /** Where a conductor stands (by the door, holding the pole). */
  crew?: XZ;
  solids: Solid[];
}

const box = (name: string, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Solid => ({
  name,
  min: [Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)],
  max: [Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)],
});

// ------------------------------------------------------------------------------------------ the bus

/** The bus body's numbers (BusBody builds to these). */
export const BUS_DIM = {
  W: 2.3,
  hw: 1.15,
  /** inner face of the side walls */
  wall: 1.08,
  floor: 0.9,
  /** top of the side skirt / bottom of the windows, and the roof's underside */
  sill: 1.68,
  roof: 2.85,
  aisle: 0.28,
  /** cushion depth, top over the floor, backrest */
  cushD: 0.44,
  cushH: 0.45,
  backH: 0.62,
  backT: 0.08,
  pitch: 0.9,
};

/** The door (front left, ahead of the front wheel): its z range, for a bus of length L. */
export const busDoor = (L: number) => ({ z0: L / 2 - 1.2, z1: L / 2 - 0.4 });

/** A row of double seats: the cushion centre z of each row on one side. */
function rows(from: number, to: number) {
  const out: number[] = [];
  for (let z = from; z >= to; z -= BUS_DIM.pitch) out.push(z);
  return out;
}

export function busCabin(L: number): Cabin {
  const D = BUS_DIM;
  const hl = L / 2;
  const door = busDoor(L);
  const top = D.floor + D.cushH;
  const seats: Seat[] = [];
  const solids: Solid[] = [];
  // the cushion's centre zc: the hips sit 0.15 m in front of the backrest, one stands in the gap in front of it
  const addRow = (side: -1 | 1, zc: number, row: number) => {
    const xIn = side * (D.aisle + 0.2);
    const xOut = side * (D.wall - 0.22);
    const stand = zc + D.cushD / 2 + 0.14; // (the calves just clear of the cushion's edge)
    const first = seats.length;
    for (const [k, x] of [[0, xOut], [1, xIn]] as const) {
      // (standing up from the window seat the body comes a little in from the wall, the hands clear of it)
      const sx = k === 0 ? x - side * 0.08 : x;
      seats.push({ x, z: zc - D.cushD / 2 + 0.15, top, floor: D.floor, yaw: 0, stand: { x: sx, z: stand }, aisle: { x: 0, z: stand }, i: seats.length, ...(k === 1 ? {} : { inner: first + 1 }) });
    }
    void row;
    const x0 = side * D.aisle;
    const x1 = side * D.wall;
    solids.push(box(`cushion ${side < 0 ? "L" : "R"}${row}`, x0, top - 0.1, zc - D.cushD / 2, x1, top, zc + D.cushD / 2));
    // the steel leg at the aisle end (the wall end is bolted to the wall): under the seat is open for the feet of
    // whoever sits behind
    solids.push(box(`frame ${side < 0 ? "L" : "R"}${row}`, x0 + side * 0.03, D.floor, zc - 0.14, x0 + side * 0.09, top - 0.1, zc + 0.1));
    solids.push(box(`back ${side < 0 ? "L" : "R"}${row}`, x0, top, zc - D.cushD / 2 - D.backT, x1, top + D.backH, zc - D.cushD / 2));
  };
  const rearZ = -hl + 0.42;
  // (the first row on the right well back of the driver's partition: room to stand up and sit down)
  const right = rows(hl - 2.45, rearZ + D.pitch + 0.06);
  const left = rows(door.z0 - 0.45, rearZ + D.pitch + 0.06);
  right.forEach((z, r) => addRow(1, z, r));
  left.forEach((z, r) => addRow(-1, z, r));
  // the back bench right across, five places; the middle one faces straight down the aisle
  {
    const zc = rearZ;
    const stand = zc + D.cushD / 2 + 0.17;
    for (const x of [-0.86, -0.43, 0, 0.43, 0.86]) {
      seats.push({ x, z: zc - D.cushD / 2 + 0.15, top, floor: D.floor, yaw: 0, stand: { x, z: stand }, aisle: { x: 0, z: stand }, i: seats.length });
    }
    // the outer two of each side wait for the inner one
    const n = seats.length;
    seats[n - 5].inner = n - 4;
    seats[n - 1].inner = n - 2;
    solids.push(box("rear cushion", -D.wall, top - 0.1, zc - D.cushD / 2, D.wall, top, zc + D.cushD / 2));
    solids.push(box("rear frame", -D.wall, D.floor, zc - 0.15, D.wall, top - 0.1, zc + 0.12));
    solids.push(box("rear back", -D.wall, top, -hl + 0.02, D.wall, top + D.backH, zc - D.cushD / 2));
  }
  // the body: walls (the left one open at the door), the driver's partition, the front and back walls, the roof
  solids.push(box("right wall", D.wall, D.floor, -hl, D.hw + 0.05, D.roof, hl));
  solids.push(box("left wall behind the door", -D.hw - 0.05, D.floor, -hl, -D.wall, D.roof, door.z0));
  solids.push(box("left wall ahead of the door", -D.hw - 0.05, D.floor, door.z1, -D.wall, D.roof, hl));
  solids.push(box("front wall", -D.hw, D.floor, hl - 0.06, D.hw, D.roof, hl + 0.05));
  solids.push(box("back wall", -D.hw, D.floor, -hl - 0.05, D.hw, D.roof, -hl + 0.02));
  solids.push(box("roof", -D.hw, D.roof, -hl, D.hw, D.roof + 0.2, hl));
  solids.push(box("driver's partition", D.aisle + 0.02, D.floor, hl - 1.62, D.wall, D.floor + 1.05, hl - 1.56));
  solids.push(box("driver's seat", 0.35, D.floor, hl - 1.5, 0.95, D.floor + 0.5, hl - 0.95));
  // the steps: four rises of 22.5 cm in the door well, the first tread half outside the body
  const steps = { a0: -D.hw - 0.22, a1: -D.hw + 0.66, z0: door.z0 + 0.08, z1: door.z1 - 0.08, n: 4 };
  return {
    kind: "bus",
    way: "walk",
    seats,
    steps,
    doorOut: { x: -D.hw - 0.75, z: (door.z0 + door.z1) / 2 },
    doorIn: { x: -D.hw + 0.86, z: (door.z0 + door.z1) / 2 },
    entry: [{ x: -0.1, z: door.z0 - 0.12 }],
    aisleX: 0,
    floor: D.floor,
    crew: { x: -D.hw + 0.95, z: door.z1 - 0.05 },
    solids,
  };
}

// ------------------------------------------------------------------------------------------ the auto

/** The auto-rickshaw's cab (autoRickshaw builds to these): open sides, a low floor, the bench across the back. */
export const AUTO_DIM = { floor: 0.3, top: 0.62, benchZ: -0.78, cushD: 0.44, halfW: 0.6, sill: 0.42 };

export function autoCabin(): Cabin {
  const A = AUTO_DIM;
  const hipZ = A.benchZ - A.cushD / 2 + 0.16;
  const seats: Seat[] = [];
  // two passengers on the bench; the kerb-side one gets in and out over the left side
  for (const x of [-0.32, 0.3]) {
    const side = x < 0 ? -1 : 1;
    const px = side * 0.5;
    seats.push({
      x, z: hipZ, top: A.top, floor: A.floor, yaw: 0, stand: { x, z: hipZ + 0.4 }, aisle: { x, z: hipZ + 0.4 }, i: seats.length,
      perch: { x: px, z: hipZ + 0.02, yaw: side * (Math.PI / 2), out: { x: px + side * 0.42, z: hipZ + 0.02 } },
    });
  }
  return {
    kind: "auto",
    way: "perch",
    seats,
    doorOut: { x: -1.25, z: hipZ },
    aisleX: 0,
    floor: A.floor,
    solids: [
      box("bench", -A.halfW, A.top - 0.12, A.benchZ - A.cushD / 2, A.halfW, A.top, A.benchZ + A.cushD / 2),
      box("bench back", -A.halfW, A.top, A.benchZ - A.cushD / 2 - 0.1, A.halfW, A.top + 0.5, A.benchZ - A.cushD / 2),
      box("engine box", -0.68, 0.3, -1.34, 0.68, 0.86, A.benchZ - A.cushD / 2 - 0.1),
      box("hood", -0.74, 1.84, -1.3, 0.74, 2.0, 0.75),
      box("driver's saddle", -0.2, A.floor, 0.05, 0.2, 0.85, 0.45),
      box("left mudguard", -0.72, 0.3, -1.25, -0.5, 0.5, -0.65),
      box("right mudguard", 0.5, 0.3, -1.25, 0.72, 0.5, -0.65),
    ],
  };
}

// ------------------------------------------------------------------------------------------ the car

/** A car's back seat on the kerb side, behind its left rear door (the sedan; VehicleModels builds to these). */
export const CAR_DIM = { floor: 0.32, top: 0.5, doorZ0: -0.95, doorZ1: -0.15, hw: 0.85, cushZ: -0.62, cushD: 0.46, roof: 1.37, rw: 0.67 };

export function carCabin(): Cabin {
  const C = CAR_DIM;
  const hipZ = C.cushZ - C.cushD / 2 + 0.15;
  const x = -0.38;
  const px = -0.56;
  const seat: Seat = {
    x, z: hipZ, top: C.top, floor: C.floor, yaw: 0, stand: { x, z: hipZ + 0.4 }, aisle: { x, z: hipZ + 0.4 }, i: 0,
    perch: { x: px, z: hipZ + 0.02, yaw: -Math.PI / 2, out: { x: px - 0.44, z: hipZ + 0.02 } },
  };
  return {
    kind: "car",
    way: "perch",
    seats: [seat],
    doorOut: { x: -1.3, z: hipZ - 0.3 },
    aisleX: 0,
    floor: C.floor,
    solids: [
      box("back seat", -0.7, C.top - 0.12, C.cushZ - C.cushD / 2, 0.7, C.top, C.cushZ + C.cushD / 2),
      box("back seat's back", -0.7, C.top, C.cushZ - C.cushD / 2 - 0.12, 0.7, C.top + 0.55, C.cushZ - C.cushD / 2),
      box("front seats' backs", -0.62, C.top, -0.2, 0.62, C.top + 0.62, -0.08),
      box("roof", -C.rw, C.roof, -1.0, C.rw, C.roof + 0.1, 0.1),
      box("right door", 0.78, C.floor, -1.0, C.hw + 0.05, 0.95, 0.1),
      box("sill ahead of the door", -C.hw - 0.05, 0.25, C.doorZ1, -0.78, 0.95, 0.1),
      box("sill behind the door", -C.hw - 0.05, 0.25, -1.4, -0.78, 0.95, C.doorZ0),
      box("floor sill", -C.hw - 0.05, 0.25, C.doorZ0, -0.78, C.floor - 0.02, C.doorZ1), // (the body's underside is 27 cm up)
    ],
  };
}

/** Is a point (vehicle frame) inside a solid, grown by r? Returns how deep (m), 0 if clear. */
export function depthIn(s: Solid, x: number, y: number, z: number, r: number): number {
  const d = Math.min(x - (s.min[0] - r), s.max[0] + r - x, y - (s.min[1] - r), s.max[1] + r - y, z - (s.min[2] - r), s.max[2] + r - z);
  return d > 0 ? d : 0;
}
