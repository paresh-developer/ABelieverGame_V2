/**
 * Walking up and down a flight of steps (the temple's: seven 17 cm steps on 34 cm treads, and the sanctum's three
 * steps down), on the real bodies, headless. The body is carried along the flight's slope as the game does; the
 * stair gait must put the feet on the treads: no ankle or ball of the foot ever sinks into a step (its riser or its
 * tread), and the foot carrying the weight stands on its tread, not hovering over the slope.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Vector3 } from "@babylonjs/core";
import { setupBodies, person, DT, type Bones } from "./boneHarness";
import { MODELS } from "../src/studio/models";
import { Stairs } from "../src/world/Stairs";
import type { PersonModel } from "../src/npc/PersonModel";

setupBodies();
const FRONT = { axis: "z" as const, a0: 1.6, a1: 4, c0: -2.5, c1: 2.5, y0: 0, y1: 1.2, n: 7 };
const SANCTUM = { axis: "z" as const, a0: 14.6, a1: 15.5, c0: -1.2, c1: 1.2, y0: 1.2, y1: 0.75, n: 3 };
beforeAll(() => {
  Stairs.clear();
  Stairs.add(FRONT);
  Stairs.add(SANCTUM);
});
afterAll(() => Stairs.clear());

const FEET = ["foot_l", "ball_l", "foot_r", "ball_r"];

/** Walk the body along z from z0 to z1 at a walking pace; per frame, each foot bone's height above the ground under it. */
/** lo: the ground's height at the low-z end, hi: at the high-z end */
function walk(m: PersonModel, bones: Bones, z0: number, z1: number, lo: number, hi: number) {
  const dir = Math.sign(z1 - z0);
  m.root.rotation.y = dir > 0 ? 0 : Math.PI;
  const mid = (z0 + z1) / 2;
  const at = (z: number) => {
    m.root.position.set(0.3, Stairs.slope(0.3, z) ?? (z > mid ? hi : lo), z);
  };
  at(z0);
  for (let i = 0; i < 90; i++) m.update(DT, 0);
  const frames: { z: number; h: number[]; g: number[] }[] = [];
  const speed = 1.3;
  for (let z = z0; dir > 0 ? z < z1 : z > z1; z += dir * speed * DT) {
    at(z);
    m.update(DT, speed);
    m.root.computeWorldMatrix(true);
    for (const n of m.skin!.root.getDescendants(false)) n.computeWorldMatrix(true);
    const h: number[] = [], g: number[] = [];
    for (const b of FEET) {
      const n = bones.get(b)!;
      n.computeWorldMatrix(true);
      const p: Vector3 = n.getAbsolutePosition();
      const gr = Stairs.ground(p.x, p.z) ?? m.root.position.y;
      h.push(p.y - gr);
      g.push(gr);
    }
    frames.push({ z, h, g });
  }
  return frames;
}

for (const id of ["arjun", "priest", "dadi"]) {
  describe(`${id}: steps`, () => {
    let m: PersonModel, bones: Bones, rest: number[];
    /** the same walk on level ground: how far its feet dip and both lift at most (the walk's own stride) */
    let flat = { sink: 0, hover: 0 };
    beforeAll(async () => {
      ({ m, bones } = await person(MODELS.find((x) => x.id === id)!.spec()));
      // the feet's bones standing on level ground: their own height over the sole
      m.root.position.set(0, 0, -5);
      for (let i = 0; i < 90; i++) m.update(DT, 0);
      m.root.computeWorldMatrix(true);
      for (const n of m.skin!.root.getDescendants(false)) n.computeWorldMatrix(true);
      rest = FEET.map((b) => (bones.get(b)!.computeWorldMatrix(true), bones.get(b)!.getAbsolutePosition().y));
      const saved = Stairs.flights;
      Stairs.flights = [];
      const fr = walk(m, bones, -10, -5, 0, 0).slice(60);
      Stairs.flights = saved;
      for (const f of fr) {
        f.h.forEach((h, k) => (flat.sink = Math.max(flat.sink, rest[k] - h)));
        flat.hover = Math.max(flat.hover, Math.min(Math.min(f.h[0] - rest[0], f.h[1] - rest[1]), Math.min(f.h[2] - rest[2], f.h[3] - rest[3])));
      }
    }, 60000);
    afterAll(() => m.root.dispose());

    const judge = (frames: ReturnType<typeof walk>, label: string) => {
      const bad: string[] = [];
      let worstSink = 0, worstHover = 0;
      for (const f of frames) {
        // sinking: any foot bone lower over the ground under it than it stands on level ground, past 2.5 cm
        f.h.forEach((h, k) => {
          const sink = rest[k] - h;
          if (sink > worstSink) worstSink = sink;
          if (sink > flat.sink + 0.02) bad.push(`${label} z ${f.z.toFixed(2)}: ${FEET[k]} ${(sink * 100).toFixed(1)} cm into the step`);
        });
        // hovering: the lower foot (the one carrying the weight) well above its tread
        const lowL = Math.min(f.h[0] - rest[0], f.h[1] - rest[1]);
        const lowR = Math.min(f.h[2] - rest[2], f.h[3] - rest[3]);
        const hover = Math.min(lowL, lowR);
        if (hover > worstHover) worstHover = hover;
        if (hover > flat.hover + 0.03) bad.push(`${label} z ${f.z.toFixed(2)}: both feet ${(hover * 100).toFixed(1)} cm off the steps`);
      }
      return { bad, worstSink: worstSink - flat.sink, worstHover: worstHover - flat.hover };
    };

    it("climbs the temple steps with each foot on a tread", () => {
      const r = judge(walk(m, bones, 0.3, 5.2, 0, 1.2), "up");
      expect(r.bad.slice(0, 8), `beyond level walking: sink ${(r.worstSink * 100).toFixed(1)} cm, hover ${(r.worstHover * 100).toFixed(1)} cm`).toEqual([]);
    });
    it("comes down the temple steps with each foot on a tread", () => {
      const r = judge(walk(m, bones, 5.2, 0.3, 0, 1.2), "down");
      expect(r.bad.slice(0, 8), `beyond level walking: sink ${(r.worstSink * 100).toFixed(1)} cm, hover ${(r.worstHover * 100).toFixed(1)} cm`).toEqual([]);
    });
    it("goes down the three sanctum steps", () => {
      const r = judge(walk(m, bones, 13.6, 16.4, 1.2, 0.75), "sanctum");
      expect(r.bad.slice(0, 8), `beyond level walking: sink ${(r.worstSink * 100).toFixed(1)} cm, hover ${(r.worstHover * 100).toFixed(1)} cm`).toEqual([]);
    });
  });
}
