/**
 * Sitting down on a low stool and getting up off it (the puja's patlas): the person stands behind it, steps up onto it,
 * sits down cross-legged on its top and later stands up and steps back down. Measured on the worn bodies' own skin:
 * no foot goes into the stool or the floor at any frame, the body moves smoothly (no frame jumps), the seat ends on
 * the stool's top with the feet resting on it, and standing up leaves them on the floor behind it where they began.
 */
import { describe, expect, it } from "vitest";
import { type TransformNode, Vector3 } from "@babylonjs/core";
import { person, setupBodies } from "./boneHarness";
import { skinOf } from "./handProbe";
import { MODELS } from "../src/studio/models";
import { PersonModel } from "../src/npc/PersonModel";

setupBodies();
const DT = 1 / 60;
const FEET = /^(foot_l|foot_r|ball_l|ball_r)()$/;
const SEAT = /^(pelvis|thigh_l|thigh_r)()$/;
/** the puja's stool (place.ts STOOL): height, back edge behind the seat, front edge ahead of it, half its width */
const H = 0.15, BACK = 0.16, FRONT = 0.44, HALF = 0.32;
const LOG = !!process.env.STOOL_LOG;

describe("sitting down cross-legged on a low stool, and on the floor", () => {
  for (const id of ["arjun", "priest", "young_man"]) for (const none of [false, true]) {
    it(`${id}: ${none ? "on the floor: down and up" : "up onto a stool, down cross-legged, up and back down"}, the feet clear of it all the way`, async () => {
      const md = MODELS.find((m) => m.id === id)!;
      const { m } = await person(md.spec());
      m.onShift = (v) => m.root.position.addInPlace(v);
      m.stool = none ? null : { h: H, back: BACK };
      const top = none ? 0 : H;
      // standing where one stands to step up onto it, facing the seat's way (+z); the seat is at the origin
      const spot = m.standSpot(Vector3.Zero(), 0);
      m.root.position.copyFrom(spot);
      m.root.rotation.y = 0;
      for (let i = 0; i < 90; i++) m.update(DT, 0);
      const pelvis = m.skin!.root.getDescendants(false).find((n) => n.name.endsWith("_pelvis")) as TransformNode;
      const hip = () => (pelvis.computeWorldMatrix(true), pelvis.getAbsolutePosition().clone());
      /** how deep a foot is in the stool or the floor now (m, 0: clear), and where */
      const into = () => {
        let deep = 0, at = new Vector3();
        for (const h of skinOf(m, FEET)) {
          const p = h.p;
          const over = !none && p.x > -HALF && p.x < HALF && p.z > -BACK && p.z < FRONT;
          const top = over ? H : 0;
          // (inside the stool's box: how far below its top, or in from its nearest side face)
          const d = over ? Math.min(top - p.y, p.z + BACK, FRONT - p.z, p.x + HALF, HALF - p.x) : -p.y;
          if (d > deep) (deep = d), (at = p.clone());
        }
        return { deep, at };
      };
      const run = (label: string, secs: number, from: Vector3) => {
        let prev = from, jump = 0, jumpAt = 0, worst = 0, worstAt = 0, where = new Vector3();
        for (let i = 0; i < Math.round(secs / DT); i++) {
          m.update(DT, 0);
          const p = hip();
          const step = Vector3.Distance(p, prev);
          if (step > jump) (jump = step), (jumpAt = i * DT);
          prev = p;
          const f = into();
          if (f.deep > worst) (worst = f.deep), (worstAt = i * DT), (where = f.at);
        }
        if (LOG) console.log(`${id} ${label}: worst foot in ${(worst * 100).toFixed(1)} cm at ${worstAt.toFixed(2)} s (${where.x.toFixed(2)}, ${where.y.toFixed(2)}, ${where.z.toFixed(2)}); biggest hip step ${(jump * 100).toFixed(2)} cm/frame at ${jumpAt.toFixed(2)} s`);
        return { worst, jump };
      };
      // (the hips as they were before: the place moves as it starts, the body staying where it is)
      let before = hip();
      m.setPose("sit");
      const down = run("down", (none ? 0 : PersonModel.CLIMB) + 2.55 + 1.2, before);
      expect(m.settling).toBe(false);
      // seated on its top: the seat on it, the feet resting on it
      let seatLow = Infinity;
      for (const h of skinOf(m, SEAT)) if (h.n && h.n.y < -0.5) seatLow = Math.min(seatLow, h.p.y);
      let feetLow = Infinity;
      for (const h of skinOf(m, FEET)) feetLow = Math.min(feetLow, h.p.y);
      if (LOG) console.log(`${id} seated: seat ${(seatLow * 100).toFixed(1)} cm, feet ${(feetLow * 100).toFixed(1)} cm (under them ${top * 100})`);
      before = hip();
      m.setPose("none");
      const up = run("up", ((none ? 0 : PersonModel.CLIMB) + 2.55) * 0.88 + 1, before);
      expect(m.settling).toBe(false);
      expect(m.stool).toBeNull();
      let standLow = Infinity;
      for (const h of skinOf(m, FEET)) standLow = Math.min(standLow, h.p.y);
      const end = m.root.position;
      if (LOG) console.log(`${id} stood: place (${end.x.toFixed(2)}, ${end.z.toFixed(2)}), feet ${(standLow * 100).toFixed(1)} cm`);
      // (under 1.8 cm of skin, for a frame or two: a foot's soft outer edge as it rolls onto it with the ankle bent deep,
      // or slides under the other knee; it was 2.5 cm, the toes tipping into the floor, before the shins kept to their
      // own curve and the feet were held to the floor while they carry the body)
      expect(down.worst).toBeLessThan(0.018);
      expect(up.worst).toBeLessThan(0.018);
      // (2.5 cm a frame at 60 fps is 1.5 m/s, a brisk step's hips; a jump of a pose is many times that)
      expect(down.jump).toBeLessThan(0.025);
      expect(up.jump).toBeLessThan(0.025);
      expect(Math.abs(seatLow - top)).toBeLessThan(0.035);
      expect(feetLow).toBeGreaterThan(top - 0.015);
      expect(feetLow).toBeLessThan(top + 0.04);
      expect(Math.abs(end.z - spot.z)).toBeLessThan(0.02);
      expect(Math.abs(standLow)).toBeLessThan(0.02);
    }, 60000);
  }
});
