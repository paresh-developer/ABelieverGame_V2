/**
 * Pandit-ji's aarti hold, measured on his real body (headless, the bone harness): the thali rests on his right hand
 * with the thumb over the rim and the fingers under the plate, never through it; the left fist closes on the
 * ghanti's handle with the thumb's pad on it. Sampled through the aarti's circles.
 */
import { describe, expect, it } from "vitest";
import { setupBodies, person, DT } from "./boneHarness";
import { MODELS } from "../src/studio/models";
import { seatOnFingers } from "../src/world/AartiThali";
import type { PersonModel } from "../src/npc/PersonModel";

setupBodies();
const FINGER_R = 0.009;
const PLATE_H = 0.012;

describe("Pandit-ji's aarti thali and ghanti", () => {
  it("holds the thali by the rim and the ghanti in the fist, all through the circles", async () => {
    const { m } = await person(MODELS.find((x) => x.id === "priest")!.spec());
    const pm: PersonModel = m;
    pm.setPose("aarti");
    for (let i = 0; i < 60; i++) pm.update(DT, 0);
    const bad: string[] = [];
    let off_rim = 0;
    for (let k = 0; k < 40; k++) {
      for (let i = 0; i < 9; i++) pm.update(DT, 0);
      const t = ((k + 1) * 9 * DT + 1).toFixed(2);
      // right hand and plate
      const h = pm.skin!.handPoints(1)!;
      const { centre } = seatOnFingers(h);
      const top = centre.y + PLATE_H;
      const inside = (p: { x: number; z: number }) => Math.hypot(p.x - centre.x, p.z - centre.z) < 0.15;
      const joints = h.fingers.flat();
      const under = joints.filter(inside);
      // no finger joint inside the plate's slab (finger thickness allowed; 4 mm of the skin pressing on it)
      for (const p of under) if (p.y + FINGER_R > centre.y + 0.004 && p.y - FINGER_R < top - 0.004) bad.push(`t ${t}: a finger runs through the plate (${((p.y - centre.y) * 100).toFixed(1)} cm)`);
      if (under.length < 10) bad.push(`t ${t}: only ${under.length}/12 finger joints under the plate`);
      const thumb = h.thumb[2];
      const gap = thumb.y - FINGER_R - top;
      if (!inside(thumb)) off_rim++;
      if (gap < -0.004 || gap > 0.012) bad.push(`t ${t}: thumb pad ${(gap * 100).toFixed(1)} cm from the plate's top`);
      // left fist round the ghanti handle (radius 1.1 cm)
      const g = pm.skin!.grip(0)!;
      const hl = pm.skin!.handPoints(0)!;
      const off = (p: typeof g.pos) => {
        const v = p.subtract(g.pos);
        return v.subtract(g.axis.scale(v.x * g.axis.x + v.y * g.axis.y + v.z * g.axis.z)).length();
      };
      const th = Math.min(...hl.thumb.slice(1).map(off));
      if (th > 0.026) bad.push(`t ${t}: left thumb ${(th * 100).toFixed(1)} cm off the ghanti handle`);
    }
    // (the circles' widest swing may slide the thumb's tip to the rim's edge for a moment)
    if (off_rim > 4) bad.push(`the thumb was off the rim in ${off_rim}/40 samples`);
    expect(bad.slice(0, 12)).toEqual([]);
  }, 120000);
});
