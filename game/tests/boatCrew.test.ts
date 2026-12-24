/**
 * The boats as drawn (src/world/coast/Boats.ts), headless on a NullEngine:
 *  - the people aboard stay in their seats: every frame, each figure, taken back into its boat's own frame, sits at
 *    its seat (or stands on the floor, casting) to within 2 cm, facing the seat's way, while the hull heaves, pitches
 *    and rolls on the swell; the seats themselves are inside the hull;
 *  - every working boat has people aboard (a rower, a fisherman at the tiller, the launch's helmsman and passengers);
 *  - on low graphics the bay stays cheap: fewer boats, a fixed handful of draw calls whatever the number of boats, a
 *    bounded triangle count, and a bounded update time per frame.
 */
import { afterAll, describe, expect, it, vi } from "vitest";

vi.setConfig({ testTimeout: 60_000 }); // minutes of simulation; slow when the whole suite runs at once
import { Matrix, NullEngine, Quaternion, Scene, Vector3 } from "@babylonjs/core";
import { Boats } from "../src/world/coast/Boats";
import { CONFIG_HIGH, CONFIG_LOW } from "../src/world/coast/boatSim";

const DT = 1 / 30;
const FLOOR = { fishing: 0.12, row: 0.1, dhow: 1.4, ferry: 1.0 } as const;

const engine = new NullEngine();
afterAll(() => engine.dispose());

function isZero(buf: Float32Array, i: number) {
  for (let k = 0; k < 16; k++) if (buf[i * 16 + k] !== 0) return false;
  return true;
}

describe("people aboard", () => {
  it("sit (or stand) in their seats while the boats ride the swell", () => {
    const scene = new Scene(engine);
    const boats = new Boats(scene, false);
    const inv = new Matrix();
    const inst = new Matrix();
    const local = new Matrix();
    const s = new Vector3(), t = new Vector3();
    const q = new Quaternion();
    let checked = 0, stood = 0, worst = 0, worstYaw = 0, maxRoll = 0;
    // the camera rides over the bay's middle so most crews are drawn (beyond 160 m they are not)
    const cam = new Vector3(190, 6, 0);
    for (let f = 0; f < 30 * 120; f++) {
      boats.update(DT, f * DT, 0.3, cam, 0);
      if (f % 3) continue;
      const sit = boats.crewBuffer("sitSkin"), stand = boats.crewBuffer("standSkin");
      boats.crewSlots.forEach((sl, i) => {
        const b = sl.boat;
        maxRoll = Math.max(maxRoll, Math.abs(b.roll));
        const standing = !isZero(stand, i);
        const buf = standing ? stand : sit;
        if (isZero(buf, i)) return; // far off: not drawn
        expect(standing && !isZero(sit, i)).toBe(false); // never drawn twice
        Matrix.FromArrayToRef(buf, i * 16, inst);
        boats.boatMatrix[b.id].invertToRef(inv);
        inst.multiplyToRef(inv, local);
        local.decompose(s, q, t);
        const seat = b.spec.seats[sl.seat];
        const want = new Vector3(seat.x, standing ? FLOOR[b.kind] + 0.85 : seat.y, seat.z);
        worst = Math.max(worst, t.subtract(want).length());
        // facing the seat's way: the figure's +z, in the boat's frame
        const fwd = Vector3.TransformNormal(new Vector3(0, 0, 1), local);
        const dy = Math.abs(Math.atan2(Math.sin(Math.atan2(fwd.x, fwd.z) - seat.yaw), Math.cos(Math.atan2(fwd.x, fwd.z) - seat.yaw)));
        worstYaw = Math.max(worstYaw, dy);
        checked++;
        if (standing) stood++;
      });
    }
    expect(checked).toBeGreaterThan(2000);
    expect(stood).toBeGreaterThan(0); // someone stood up to cast a net
    expect(maxRoll).toBeGreaterThan(0.01); // the boats really rolled meanwhile
    expect(worst).toBeLessThan(0.02);
    expect(worstYaw).toBeLessThan(0.01);
    scene.dispose();
  });

  it("every seat is inside its hull, and every working boat has a crew", () => {
    const scene = new Scene(engine);
    const boats = new Boats(scene, false);
    for (const b of boats.sim.boats) {
      for (const seat of b.spec.seats) {
        expect(Math.abs(seat.x)).toBeLessThan(b.spec.beam / 2);
        expect(Math.abs(seat.z)).toBeLessThan(b.spec.len / 2);
        expect(seat.y).toBeGreaterThan(0);
      }
      const aboard = boats.crewSlots.filter((sl) => sl.boat === b).length;
      if (b.kind !== "dhow") expect(aboard, `${b.kind}#${b.id}`).toBeGreaterThan(0);
    }
    const ferry = boats.sim.boats.find((b) => b.kind === "ferry")!;
    expect(boats.crewSlots.filter((sl) => sl.boat === ferry).length).toBeGreaterThan(6); // passengers, not just a helmsman
    scene.dispose();
  });
});

describe("cost on low graphics", () => {
  it("fewer boats, a fixed set of draw calls, bounded triangles and update time", () => {
    const tris = (low: boolean) => {
      const scene = new Scene(engine);
      const boats = new Boats(scene, low);
      boats.update(DT, 0, 0, new Vector3(150, 5, 0), 0);
      let n = 0;
      for (const m of boats.meshes()) n += ((m.getTotalIndices() / 3) * Math.max(1, m.thinInstanceCount));
      const meshes = boats.meshes().length;
      const count = boats.sim.boats.length;
      return { scene, boats, n, meshes, count };
    };
    const hi = tris(false);
    const lo = tris(true);
    const total = (c: typeof CONFIG_LOW) => c.fishing + c.row + c.dhow + c.ferry;
    expect(lo.count).toBe(total(CONFIG_LOW));
    expect(lo.count).toBeLessThan(total(CONFIG_HIGH));
    expect(lo.count).toBeLessThan(hi.count);
    // the draw calls do not grow with the boats: one mesh per part, thin-instanced
    expect(lo.meshes).toBe(hi.meshes);
    expect(lo.meshes).toBeLessThanOrEqual(17);
    expect(lo.n).toBeLessThan(hi.n);
    expect(lo.n).toBeLessThan(25000);
    console.log(`boats: low ${lo.count} boats, ${Math.round(lo.n)} tris, ${lo.meshes} meshes; high ${hi.count} boats, ${Math.round(hi.n)} tris`);
    hi.scene.dispose();

    // update time: warm up, then time two simulated minutes of frames
    const cam = new Vector3(150, 5, 0);
    for (let f = 0; f < 300; f++) lo.boats.update(DT, f * DT, 0.3, cam, 0);
    const frames = 30 * 120;
    const t0 = performance.now();
    for (let f = 0; f < frames; f++) lo.boats.update(DT, (300 + f) * DT, 0.3, cam, f > frames / 2 ? 0.8 : 0);
    const ms = (performance.now() - t0) / frames;
    console.log(`boats: low update ${ms.toFixed(3)} ms/frame`);
    expect(ms).toBeLessThan(1.0);
    lo.scene.dispose();
  });
});
