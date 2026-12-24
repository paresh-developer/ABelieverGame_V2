/**
 * Sitting down on a town bench and getting up off it, as people do (PersonModel.sitOnBench / upFromBench): standing in
 * front of it with the back to it, the feet stay where they stand while the hips go back and down onto the seat, the
 * trunk leaning out over the feet; getting up, the trunk leans out first and the hips rise off the seat onto the feet.
 * Measured on the worn bodies' own skin, every frame, for a man, an old woman with her stick, a woman in a saree and a
 * schoolboy (whose feet don't reach the ground from a bench):
 *  - the feet neither slide (the old sit-down slid the body 45-70 cm back onto the seat, the feet skating with it) nor
 *    go into the ground;
 *  - nothing jumps from one frame to the next;
 *  - seated, the bottom is on the seat; standing again, on the feet where they stood, in front of it.
 */
import { describe, expect, it } from "vitest";
import { type TransformNode, Vector3 } from "@babylonjs/core";
import { person, setupBodies } from "./boneHarness";
import { skinOf } from "./handProbe";
import { MODELS } from "../src/studio/models";
import { seatDropOf } from "../src/vehicle/Ride";
import { BENCH_TOP } from "../src/world/layout";

setupBodies();
const DT = 1 / 60;
const FEET = /^(foot|ball)_(l|r)$/;
const SEAT = /^(pelvis)()$|^(thigh)_(l|r)$/;
const LOG = !!process.env.BENCH_LOG;
const cm = (v: number) => `${(v * 100).toFixed(1)} cm`;

describe("sitting down on a bench and getting up, the feet where they stand", () => {
  for (const id of ["arjun", "dadi", "lady_saree1", "school_boy"]) {
    it(`${id}: down onto the seat and up again, the feet still, nothing jumping`, async () => {
      const md = MODELS.find((m) => m.id === id)!;
      const { m } = await person(md.spec());
      m.onShift = (v) => m.root.position.addInPlace(v);
      // a bench on the ground (y 0), its seat's middle at the origin, facing +z
      m.seat = { h: BENCH_TOP + seatDropOf(m), full: true };
      const spot = m.benchSpot(Vector3.Zero(), 0);
      m.root.position.copyFrom(spot);
      m.root.rotation.y = 0;
      for (let i = 0; i < 90; i++) m.update(DT, 0);
      const pelvis = m.skin!.root.getDescendants(false).find((n) => n.name.endsWith("_pelvis")) as TransformNode;
      // each foot: where its sole is (the middle of its lowest skin) and how low it goes
      const feet = () => {
        const by: Record<string, Vector3[]> = { l: [], r: [] };
        let low = Infinity;
        for (const h of skinOf(m, FEET)) {
          (h.label.includes("_r#") ? by.r : by.l).push(h.p);
          low = Math.min(low, h.p.y);
        }
        const mid = (ps: Vector3[]) => ps.reduce((a, p) => a.addInPlace(p), new Vector3()).scaleInPlace(1 / ps.length);
        return { l: mid(by.l), r: mid(by.r), low };
      };
      const hipsAt = () => {
        pelvis.computeWorldMatrix(true);
        return pelvis.getAbsolutePosition().clone();
      };
      const run = (what: string, go: () => void) => {
        const f0 = feet();
        let prev = hipsAt(), jump = 0, slide = 0, sink = Infinity, frames = 0;
        go();
        for (let i = 0; i < 400 && (m.settling || i < 2); i++) {
          m.update(DT, 0);
          const f = feet();
          slide = Math.max(slide, Math.hypot(f.l.x - f0.l.x, f.l.z - f0.l.z), Math.hypot(f.r.x - f0.r.x, f.r.z - f0.r.z));
          sink = Math.min(sink, f.low);
          const p = hipsAt();
          jump = Math.max(jump, Vector3.Distance(p, prev));
          prev = p;
          frames++;
        }
        if (LOG) console.log(`${id} ${what}: ${frames} frames, feet slid ${cm(slide)}, lowest sole ${cm(sink)}, hips step ${cm(jump)}`);
        expect(m.settling, `${id} ${what} finished`).toBe(false);
        // (a child's feet leave the ground as the seat takes him: only how they slide on it while they stand counts)
        expect(slide, `${id} ${what}: the feet slid ${cm(slide)}`).toBeLessThan(0.015);
        expect(sink, `${id} ${what}: a sole ${cm(-sink)} into the ground`).toBeGreaterThan(-0.015);
        // (walking at 1.4 m/s is 2.3 cm a frame)
        expect(jump, `${id} ${what}: the hips jumped ${cm(jump)} in a frame`).toBeLessThan(0.025);
      };

      run("sitting down", () => m.sitOnBench());
      for (let i = 0; i < 60; i++) m.update(DT, 0);
      expect(m.pose).toBe("bench");
      // the place is on the seat now, and the bottom on it
      expect(Math.hypot(m.root.position.x, m.root.position.z), "the place moved onto the seat").toBeLessThan(0.01);
      let bottom = Infinity;
      for (const h of skinOf(m, SEAT)) if (h.n && h.n.y < -0.6 && Math.abs(h.p.z) < 0.1) bottom = Math.min(bottom, h.p.y);
      if (LOG) console.log(`${id} seated: bottom ${cm(bottom - BENCH_TOP)} over the seat`);
      expect(Math.abs(bottom - BENCH_TOP), `${id}'s bottom ${cm(bottom - BENCH_TOP)} over the seat`).toBeLessThan(0.03);

      run("getting up", () => m.upFromBench());
      for (let i = 0; i < 60; i++) m.update(DT, 0);
      expect(m.pose).toBe("none");
      // standing where they stood before sitting down, on their feet
      expect(Vector3.Distance(m.root.position, spot), "back on the spot in front of the bench").toBeLessThan(0.02);
      const f = feet();
      expect(Math.abs(f.low), `${id}'s soles ${cm(f.low)} off the ground, standing`).toBeLessThan(0.02);
      m.root.dispose();
    }, 120000);
  }
});
