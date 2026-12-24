/**
 * The havan's ahutis by hand (activity/HavanHands), on the real Blender bodies, headless, at a phone's frame rate and
 * at a slow one: the acharya's ghee from his sruva, a pinch of samagri from Arjun (cross-legged) and from a lady in a
 * saree (kneeling). Laid out as TempleLife lays out its yagnashala.
 *
 * What is held to:
 *  - no joint is asked to jump: the solver's wishes move smoothly frame to frame (a locked elbow once bent 0.8 rad in
 *    a frame as a hand drew back within reach);
 *  - the joints keep up with them (once, at 20 fps, a fast target was taken for a new pose every frame and the arm
 *    stood still, 1.5 rad behind);
 *  - a pinch is taken from the bowl, carried in mrigi mudra (index and little finger out) and let go out over the
 *    kund at the Svaha; the sruva is taken up from the ghee bowl, held in the fist all the way (its cup a handle's
 *    length from the fist), carried over the fire to pour, and laid back in the bowl;
 *  - each hand comes back to where it rested, and the sitting pose has the arm again.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { LoadAssetContainerAsync, NullEngine, Scene, Vector3 } from "@babylonjs/core";
import "@babylonjs/loaders/glTF";
import { bodySource } from "../src/npc/SkinnedBody";
import { BodyContact } from "../src/npc/BodyContact";
import { PersonModel } from "../src/npc/PersonModel";
import { MODELS } from "../src/studio/models";
import { AHUTI_FROM, AHUTI_TO, HavanHands } from "../src/activity/HavanHands";

let engine: NullEngine;
let scene: Scene;

beforeAll(() => {
  engine = new NullEngine();
  scene = new Scene(engine);
  bodySource.noTextures = true;
  bodySource.load = (s, file) => LoadAssetContainerAsync(new Uint8Array(readFileSync(`public/assets/characters/${file}.glb`)), s, { pluginExtension: ".glb" });
  BodyContact.enabled = false;
  let seed = 4242;
  vi.spyOn(Math, "random").mockImplementation(() => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646);
});
afterAll(() => {
  vi.restoreAllMocks();
  scene.dispose();
  engine.dispose();
});

async function body(id: string) {
  const m = new PersonModel(scene, MODELS.find((x) => x.id === id)!.spec());
  for (let i = 0; i < 400 && !m.skin; i++) await new Promise((r) => setTimeout(r, 5));
  if (!m.skin) throw new Error(`${id}: body did not load`);
  return m;
}

/** TempleLife's yagnashala with the havan at the origin: the mats' height, the fire (the vedi's top), the bowls. */
const MAT_Y = 0.14;
const FIRE = new Vector3(0, 0.1, 0);
const bowlAt = (x: number, z: number) => new Vector3(x, 0.15, z);

interface Sitter {
  id: string;
  m: PersonModel;
  kind: "ghee" | "samagri";
  bowl: Vector3;
  lag: number;
}

const ARM = ["sRx", "sRy", "eR"] as const;

describe("havan ahutis by hand", () => {
  for (const fps of [30, 20]) {
    it(`the sruva and the samagri, at ${fps} fps`, async () => {
      const DT = 1 / fps;
      const sit: Sitter[] = [
        { id: "priest", m: await body("priest"), kind: "ghee", bowl: bowlAt(-0.7, -0.12), lag: 0 },
        { id: "arjun", m: await body("arjun"), kind: "samagri", bowl: bowlAt(0.8, 0.14), lag: 0.1 },
        { id: "lady_saree1", m: await body("lady_saree1"), kind: "samagri", bowl: bowlAt(-0.24, -0.8), lag: 0.2 },
      ];
      const seats: [Vector3, number][] = [[new Vector3(-1.15, MAT_Y, 0), Math.PI / 2], [new Vector3(1.15, MAT_Y, 0), -Math.PI / 2], [new Vector3(-0.35, MAT_Y, -1.15), 0]];
      sit.forEach((s, i) => {
        s.m.root.position.copyFrom(seats[i][0]);
        s.m.root.rotation.y = seats[i][1];
        s.m.antics = false;
        s.m.setPose("sit", true);
        for (let k = 0; k < 90; k++) s.m.update(DT, 0);
      });
      const hands = new HavanHands(scene, FIRE, false);
      for (const s of sit) hands.add(s.m, s.kind, s.bowl, s.lag);
      const palm = (m: PersonModel) => {
        const r = m.rig();
        r.palmR.computeWorldMatrix(true);
        return r.palmR.getAbsolutePosition().clone();
      };
      const frameOf = (m: PersonModel) => {
        const at = m.root.position;
        const toFire = new Vector3(FIRE.x - at.x, 0, FIRE.z - at.z).normalize();
        return { at, toFire };
      };
      const rest = sit.map((s) => palm(s.m));
      const problems: string[] = [];
      const report: string[] = [];
      const st = sit.map(() => ({ step: 0, stepAt: 0, lag: 0, lagAt: 0, last: null as Record<string, number> | null, inBowl: Infinity, out: 0, outUp: 0, mrigi: false, grip: 0, cupOut: 0, cupUp: 0, cupRest: 0, flared: false }));
      let flares = 0;
      for (let t = -3.4; t < AHUTI_TO + 0.9; t += DT) {
        // as in the game: the people move, then the ahutis set their arms for the next frame
        for (const s of sit) s.m.update(DT, 0);
        if (hands.update(t, DT)) flares++;
        sit.forEach((s, i) => {
          const T = t - s.lag;
          const k = st[i];
          const tune = s.m.tune as Record<string, number> | null;
          const j = s.m.joints as unknown as Record<string, number>;
          if (tune) {
            for (const a of ARM) {
              if (tune[a] === undefined) continue;
              if (k.last && k.last[a] !== undefined && Math.abs(tune[a] - k.last[a]) > k.step) (k.step = Math.abs(tune[a] - k.last[a])), (k.stepAt = T);
              // (the joints follow a frame behind and blend in: measured once the ahuti is under way)
              if (T > AHUTI_FROM + 0.3 && Math.abs(tune[a] - j[a]) > k.lag) (k.lag = Math.abs(tune[a] - j[a])), (k.lagAt = T);
            }
            k.last = { ...tune };
          } else k.last = null;
          const F = frameOf(s.m);
          const p = palm(s.m);
          if (s.kind === "samagri") {
            // (the pinch, thumb and index together, down at the samagri heaped in the bowl)
            if (T > -1.55 && T < -1.25) k.inBowl = Math.min(k.inBowl, Vector3.Distance(s.m.skin!.pinch(1)!.pos, s.bowl));
            if (T > -0.35 && T < -0.1 && j.iR > 0.6 && j.pR > 0.6 && j.cR > 0.4) k.mrigi = true;
            if (T >= 0 && T < 0.3) {
              k.out = Math.max(k.out, p.subtract(F.at).dot(F.toFire));
              k.outUp = Math.max(k.outUp, p.y - MAT_Y);
            }
          } else {
            const cup = hands.sruva.position;
            const g = s.m.skin!.grip(1)!.pos;
            if (T > -1.35 && T < 1.45) k.grip = Math.max(k.grip, Math.abs(Vector3.Distance(g, cup) - 0.29));
            if (T > 0.05 && T < 0.35) {
              k.cupOut = Math.max(k.cupOut, cup.subtract(F.at).dot(F.toFire));
              k.cupUp = Math.max(k.cupUp, cup.y - MAT_Y);
            }
            if (T < AHUTI_FROM || T > AHUTI_TO + 0.05) k.cupRest = Math.max(k.cupRest, Vector3.Distance(cup, s.bowl.add(new Vector3(0, 0.03, 0))));
          }
        });
      }
      sit.forEach((s, i) => {
        const k = st[i];
        const back = Vector3.Distance(palm(s.m), rest[i]);
        report.push(`${s.id} (${s.kind}): wish step ${k.step.toFixed(2)} rad at ${k.stepAt.toFixed(2)}, lag ${k.lag.toFixed(2)} at ${k.lagAt.toFixed(2)}, back ${(back * 100).toFixed(1)} cm` +
          (s.kind === "samagri" ? `, in bowl ${(k.inBowl * 100).toFixed(1)} cm, out ${k.out.toFixed(2)} m up ${k.outUp.toFixed(2)}, mrigi ${k.mrigi}` : `, grip ${(k.grip * 100).toFixed(1)} cm, cup out ${k.cupOut.toFixed(2)} up ${k.cupUp.toFixed(2)}, at rest ${(k.cupRest * 100).toFixed(1)} cm`));
        // a phone's frame (or a slow one): a step of the wishes over this is a jump the eye sees
        if (k.step > 0.32 * (DT * 30)) problems.push(`${s.id}: the arm's wishes jumped ${k.step.toFixed(2)} rad in a frame (at ${k.stepAt.toFixed(2)} s)`);
        if (k.lag > 0.55) problems.push(`${s.id}: the arm ${k.lag.toFixed(2)} rad behind its wishes (at ${k.lagAt.toFixed(2)} s)`);
        if (back > 0.04) problems.push(`${s.id}: the hand ${(back * 100).toFixed(1)} cm from where it rested`);
        if (s.m.tune) problems.push(`${s.id}: the rig still holds the arm after the ahuti`);
        if (s.kind === "samagri") {
          // (cross-legged, the bowl is at the knee and the pinch goes into the heap; kneeling, the shoulders ride high over
          // the heels and even a 42-degree bow leaves the fingers just over it: no one kneels at the game's havan)
          const lim = s.m.floorStyle() === "vajra" ? 0.07 : 0.03;
          if (k.inBowl > lim) problems.push(`${s.id}: the pinch taken ${(k.inBowl * 100).toFixed(1)} cm from the samagri`);
          if (!k.mrigi) problems.push(`${s.id}: not carried in mrigi mudra`);
          if (k.out < 0.5) problems.push(`${s.id}: let go only ${k.out.toFixed(2)} m out toward the fire`);
          if (k.outUp < 0.3) problems.push(`${s.id}: let go ${k.outUp.toFixed(2)} m over the mat (under the kund's rim)`);
        } else {
          if (k.grip > 0.012) problems.push(`${s.id}: the sruva ${(k.grip * 100).toFixed(1)} cm off its handle's length from the fist`);
          if (k.cupOut < 0.8) problems.push(`${s.id}: the ghee poured only ${k.cupOut.toFixed(2)} m out`);
          if (k.cupUp < 0.45) problems.push(`${s.id}: the ghee poured ${k.cupUp.toFixed(2)} m over the mat`);
          if (k.cupRest > 0.012) problems.push(`${s.id}: the sruva ${(k.cupRest * 100).toFixed(1)} cm off its rest in the bowl`);
        }
      });
      if (flares < 3) problems.push(`only ${flares} of 3 offerings reached the fire`);
      console.log(`havan at ${fps} fps:\n  ${report.join("\n  ")}`);
      hands.clear();
      for (const s of sit) s.m.root.dispose();
      expect(problems, problems.join("\n")).toEqual([]);
    }, 120_000);
  }
});
