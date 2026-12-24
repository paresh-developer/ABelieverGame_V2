/**
 * What hides Arjun from the camera but has no collider to cast a physics ray at: the trees' leafy crowns (drawn as
 * thin instances that cannot be picked, with only a trunk collider). Each crown is kept as an upright ellipsoid in a
 * coarse grid, so the camera can test its line to Arjun against the few near it every frame.
 */
export interface CamBlocker {
  x: number;
  y: number;
  z: number;
  /** horizontal and vertical radius (m) */
  r: number;
  ry: number;
  stamp: number;
}

const CELL = 12;
const grid = new Map<number, CamBlocker[]>();
const key = (i: number, j: number) => (i + 4096) * 8192 + (j + 4096);
let stamp = 0;

export function addCamBlocker(x: number, y: number, z: number, r: number, ry: number) {
  const b: CamBlocker = { x, y, z, r, ry, stamp: 0 };
  for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++)
    for (let j = Math.floor((z - r) / CELL); j <= Math.floor((z + r) / CELL); j++) {
      const k = key(i, j);
      let c = grid.get(k);
      if (!c) grid.set(k, (c = []));
      c.push(b);
    }
}

export function clearCamBlockers() {
  grid.clear();
}

/**
 * Where the segment from (ax,ay,az) to (bx,by,bz) first enters a crown, as a fraction of its length (0..1), or 1 if
 * it is clear. A crown the start point is already inside is ignored (standing under a low tree, the view goes on).
 */
export function camBlockFraction(ax: number, ay: number, az: number, bx: number, by: number, bz: number): number {
  stamp++;
  let best = 1;
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  for (let i = Math.floor(Math.min(ax, bx) / CELL); i <= Math.floor(Math.max(ax, bx) / CELL); i++)
    for (let j = Math.floor(Math.min(az, bz) / CELL); j <= Math.floor(Math.max(az, bz) / CELL); j++) {
      const c = grid.get(key(i, j));
      if (!c) continue;
      for (const b of c) {
        if (b.stamp === stamp) continue;
        b.stamp = stamp;
        // into the sphere's space: the vertical squashed by r/ry
        const s = b.r / b.ry;
        const ox = ax - b.x, oy = (ay - b.y) * s, oz = az - b.z;
        const vx = dx, vy = dy * s, vz = dz;
        const A = vx * vx + vy * vy + vz * vz;
        if (A < 1e-9) continue;
        const B = ox * vx + oy * vy + oz * vz;
        const C = ox * ox + oy * oy + oz * oz - b.r * b.r;
        if (C <= 0) continue; // starting inside
        const disc = B * B - A * C;
        if (disc <= 0) continue;
        const t = (-B - Math.sqrt(disc)) / A;
        if (t > 0 && t < best) best = t;
      }
    }
  return best;
}
