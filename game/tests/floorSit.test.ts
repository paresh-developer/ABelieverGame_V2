/**
 * Sitting down on the floor (an asana, a durrie) and getting up off it again, on the real bodies, headless:
 *  - the hips never jump in a frame (no pose snaps on the way down or up);
 *  - no sole goes into the floor;
 *  - the seat comes down onto the floor: not into it, not hanging over it;
 *  - the knees and shins stay on or over it (trousers, dhotis, robes; a saree's skirt is skinned to the shins and
 *    folds under the floor as she kneels, where the floor hides it);
 *  - holding the sit, nothing moves; up again, the body stands, done.
 */
import { describe, expect, it } from "vitest";
import { Vector3, type TransformNode } from "@babylonjs/core";
import { person, setupBodies } from "./boneHarness";
import { skinOf } from "./handProbe";
import { MODELS } from "../src/studio/models";

setupBodies();
const DT = 1 / 60;
const FEET = /^(foot_l|foot_r|ball_l|ball_r)()$/;
const SEAT = /^(pelvis|thigh_l|thigh_r)()$/;
const KNEE = /^(calf_l|calf_r)()$/;
const SAREE = new Set(["lady_saree1"]);

for (const id of ["arjun", "priest", "lady_saree1", "biz_bundi", "sadhu", "young_man"]) {
  describe(`${id}: down onto the floor and up`, () => {
    it("sits down and gets up smoothly, on the floor", async () => {
      const { m } = await person(MODELS.find((x) => x.id === id)!.spec());
      m.onShift = (v) => m.root.position.addInPlace(v);
      for (let i = 0; i < 60; i++) m.update(DT, 0);
      const pelvis = m.skin!.root.getDescendants(false).find((n) => n.name.endsWith("_pelvis")) as TransformNode;
      const hip = () => (pelvis.computeWorldMatrix(true), pelvis.getAbsolutePosition().clone());
      const lowest = (re: RegExp, down: number) => {
        let y = Infinity;
        for (const h of skinOf(m, re)) if (down === 0 || (h.n && h.n.y < down)) y = Math.min(y, h.p.y);
        return y;
      };
      const run = (frames: number) => {
        let prev = hip(), jump = 0, feet = Infinity, knee = Infinity;
        for (let i = 0; i < frames; i++) {
          m.update(DT, 0);
          const p = hip();
          jump = Math.max(jump, Vector3.Distance(p, prev));
          prev = p;
          feet = Math.min(feet, lowest(FEET, 0));
          knee = Math.min(knee, lowest(KNEE, -0.3));
        }
        return { jump, feet, knee, seat: lowest(SEAT, -0.5) };
      };
      const cm = (v: number) => `${(v * 100).toFixed(1)} cm`;
      m.setPose("sit");
      const down = run(170);
      const hold = run(60);
      m.setPose("none");
      const up = run(170);
      const report = `down: hips ${cm(down.jump)}/frame, soles ${cm(down.feet)}, knees ${cm(down.knee)}, seat ${cm(down.seat)}; up: hips ${cm(up.jump)}/frame, soles ${cm(up.feet)}`;
      expect(down.jump, report).toBeLessThan(0.036);
      expect(up.jump, report).toBeLessThan(0.036);
      expect(hold.jump, report).toBeLessThan(0.001);
      expect(Math.min(down.feet, up.feet), report).toBeGreaterThan(-0.025);
      expect(down.seat, report).toBeGreaterThan(-0.01);
      expect(down.seat, report).toBeLessThan(0.045);
      if (!SAREE.has(id)) expect(Math.min(down.knee, up.knee), report).toBeGreaterThan(-0.03);
      // standing again: the seat back up at standing height, and nothing left running
      expect(up.seat, report).toBeGreaterThan(0.3);
      expect(m.busy).toBe(false);
      m.root.dispose();
    }, 120000);
  });
}
