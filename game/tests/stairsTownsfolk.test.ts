/**
 * Townsfolk on the temple's front flight (seven 17 cm steps on 34 cm treads), up and down at their own pace, on the
 * real bodies, headless. Each body is carried as Npc.update carries it: along the flight's even slope, at its walking
 * pace eased down to a tread a step (0.62) over the last strides before the flight and back up past it, with a run-up
 * so the walk is under way. Every frame, each foot bone against the tread under it, beyond what the same body's walk
 * does on level ground at the same pace:
 *  - no foot sinks into a step past 2 cm (a skin's own leg lengths are used to reach each tread, and the walk's hip
 *    correction fading out on the flight is counted: before, up to 2.4 cm);
 *  - the foot carrying the weight stands on its tread: both feet are never off the steps by 3 cm.
 * (stairs.test.ts walks Arjun, Pandit-ji and Dadi at Arjun's pace, the sanctum's steps too.)
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Vector3 } from "@babylonjs/core";
import { setupBodies, person, DT, type Bones } from "./boneHarness";
import { MODELS } from "../src/studio/models";
import { Stairs } from "../src/world/Stairs";
import type { PersonModel } from "../src/npc/PersonModel";

setupBodies();
const FRONT = { axis: "z" as const, a0: 1.6, a1: 4, c0: -2.5, c1: 2.5, y0: 0, y1: 1.2, n: 7 };
beforeAll(() => {
  Stairs.clear();
  Stairs.add(FRONT);
});
afterAll(() => Stairs.clear());
const FEET = ["foot_l", "ball_l", "foot_r", "ball_r"];

/** Walk from z0 to z1 at `ws` m/s on the level; per frame, each foot bone's height over the ground under it. */
function walk(m: PersonModel, bones: Bones, z0: number, z1: number, ws: number) {
  const dir = Math.sign(z1 - z0);
  m.root.rotation.y = dir > 0 ? 0 : Math.PI;
  let z = z0;
  const at = () => m.root.position.set(0.3, Stairs.slope(0.3, z) ?? (z > 3 ? 1.2 : 0), z);
  at();
  for (let i = 0; i < 90; i++) m.update(DT, 0);
  const frames: { z: number; h: number[] }[] = [];
  let pace = 1;
  while (dir > 0 ? z < z1 : z > z1) {
    pace += ((Stairs.near(0.3, z, 0.6) ? 0.62 : 1) - pace) * Math.min(1, DT * 5);
    z += dir * ws * pace * DT;
    at();
    m.update(DT, ws * pace);
    m.root.computeWorldMatrix(true);
    for (const n of m.skin!.root.getDescendants(false)) n.computeWorldMatrix(true);
    const h = FEET.map((b) => {
      const p: Vector3 = bones.get(b)!.getAbsolutePosition();
      return p.y - (Stairs.ground(p.x, p.z) ?? m.root.position.y);
    });
    frames.push({ z, h });
  }
  return frames;
}

for (const id of ["lady_saree1", "lady_saree2", "biz_bundi", "poor_elder", "school_boy", "chaiwala"]) {
  describe(`${id}: the temple steps`, () => {
    let m: PersonModel, bones: Bones, rest: number[];
    beforeAll(async () => {
      ({ m, bones } = await person(MODELS.find((x) => x.id === id)!.spec()));
      m.root.position.set(0, 0, -5);
      for (let i = 0; i < 90; i++) m.update(DT, 0);
      m.root.computeWorldMatrix(true);
      for (const n of m.skin!.root.getDescendants(false)) n.computeWorldMatrix(true);
      rest = FEET.map((b) => bones.get(b)!.getAbsolutePosition().y);
    }, 60000);
    afterAll(() => m.root.dispose());

    for (const ws of [0.8, 1.2]) {
      it(`up and down at ${ws} m/s, each foot on a tread`, () => {
        // the same walk on level ground: how far its feet dip and both lift at most
        const saved = Stairs.flights;
        Stairs.flights = [];
        let flatSink = 0, flatHover = 0;
        for (const f of walk(m, bones, -10, -5, ws).slice(60)) {
          f.h.forEach((h, k) => (flatSink = Math.max(flatSink, rest[k] - h)));
          flatHover = Math.max(flatHover, Math.min(Math.min(f.h[0] - rest[0], f.h[1] - rest[1]), Math.min(f.h[2] - rest[2], f.h[3] - rest[3])));
        }
        Stairs.flights = saved;
        const bad: string[] = [];
        for (const [label, z0, z1] of [["up", -3.0, 5.6], ["down", 8.6, 0.0]] as const) {
          // (from where the walk is under way: the first strides out of standing still are not the flight's)
          for (const f of walk(m, bones, z0, z1, ws).filter((f) => (z1 > z0 ? f.z > 0 : f.z < 5.6))) {
            f.h.forEach((h, k) => {
              const sink = rest[k] - h - flatSink;
              if (sink > 0.02) bad.push(`${label} z ${f.z.toFixed(2)}: ${FEET[k]} ${(sink * 100).toFixed(1)} cm into the step`);
            });
            const hover = Math.min(Math.min(f.h[0] - rest[0], f.h[1] - rest[1]), Math.min(f.h[2] - rest[2], f.h[3] - rest[3])) - flatHover;
            if (hover > 0.03) bad.push(`${label} z ${f.z.toFixed(2)}: both feet ${(hover * 100).toFixed(1)} cm off the steps`);
          }
        }
        expect(bad.slice(0, 8)).toEqual([]);
      }, 120000);
    }
  });
}
