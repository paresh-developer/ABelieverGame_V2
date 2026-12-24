/**
 * Arjun on foot, measured on his worn Blender body (headless, the GLB the game wears, skinned on the CPU):
 *  - walking, a foot is on the ground every frame (the lower sole as low as his standing sole, within ~1.5 cm), and a
 *    planted foot stays put (its ball's speed over the ground, while it is down);
 *  - the head rides smoothly (vertical acceleration) and bobs as a walk does;
 *  - the swinging hands pass the thighs, walking and running, without going into them;
 *  - running (and sprinting), the planted foot stays put on the ground, a foot lands in front of the hips, and the
 *    body is in the air between steps, without the head jolting;
 *  - standing still, nothing passes into anything.
 * The model is moved along at the speed it is told (as the player's capsule moves it).
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { LoadAssetContainerAsync, NullEngine, Scene, Vector3, type TransformNode } from "@babylonjs/core";
import "@babylonjs/loaders/glTF";
import { bodySource } from "../src/npc/SkinnedBody";
import { BodyContact } from "../src/npc/BodyContact";
import { PersonModel } from "../src/npc/PersonModel";
import { MODELS } from "../src/studio/models";
import { SPEED } from "../src/player/PlayerController";
import { type HandPoint, sideOf, skinHands, skinOf } from "./handProbe";

const DT = 1 / 60;
/** Walking, the most both feet may be up at once (m, over the standing sole): the hand-over from heel to toe to the
 *  other heel, where the rig's soles (which the walk follows) and the worn body's differ by up to ~2 cm. */
const LIFT = 0.035;
const FOOT = /^(foot|ball)_(l|r)$/;
const LEG = /^(thigh|calf|pelvis)()$|^(thigh|calf)_(l|r)$/;

let scene: Scene;
beforeAll(() => {
  scene = new Scene(new NullEngine());
  bodySource.noTextures = true;
  bodySource.load = (s, file) => LoadAssetContainerAsync(new Uint8Array(readFileSync(`public/assets/characters/${file}.glb`)), s, { pluginExtension: ".glb" });
  BodyContact.enabled = false;
  let seed = 4242;
  vi.spyOn(Math, "random").mockImplementation(() => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646);
});

interface Gait {
  /** the lowest sole each frame, relative to the standing sole: its range (m) */
  lowMin: number;
  lowMax: number;
  /** mean speed of a planted foot's ball over the ground (m/s) */
  skid: number;
  /** deepest a hand goes into a thigh or the hips (m), and where */
  handIn: number;
  handAt: string;
  /** the head's vertical acceleration, rms (m/s²), and its bob (m) */
  accRms: number;
  bob: number;
  /** share of frames with a foot on the ground (within 6 mm), and how far in front of the hips a foot lands (m) */
  contact: number;
  land: number;
}

/** How deep any hand point is under the leg skin (the nearest leg vertex within 3 cm, along its normal). */
function handIntoLegs(hands: HandPoint[], legs: HandPoint[]) {
  let deep = 0, at = "";
  for (const h of hands) {
    let best = 9e9, bb: HandPoint | null = null;
    for (const l of legs) {
      const d = Vector3.DistanceSquared(h.p, l.p);
      if (d < best) (best = d), (bb = l);
    }
    if (!bb?.n || best > 0.0009) continue;
    const depth = -Vector3.Dot(h.p.subtract(bb.p), bb.n);
    if (depth > deep) (deep = depth), (at = `${h.label} in ${bb.label}`);
  }
  return { deep, at };
}

async function arjun() {
  const m = new PersonModel(scene, MODELS.find((x) => x.id === "arjun")!.spec());
  for (let i = 0; i < 400 && !m.skin; i++) await new Promise((r) => setTimeout(r, 5));
  if (!m.skin) throw new Error("arjun did not load");
  return m;
}

function lowest(m: PersonModel) {
  const feet = skinOf(m, FOOT);
  return [0, 1].map((s) => Math.min(...sideOf(feet, s as 0 | 1).map((p) => p.p.y)));
}

function walk(m: PersonModel, speed: number, stand: number): Gait {
  const ball = ["ball_l", "ball_r"].map((n) => (m.skin!.root.getDescendants(false) as TransformNode[]).find((x) => x.name.endsWith(n))!);
  let z = 0, lowMin = 9, lowMax = -9, skidSum = 0, skidN = 0, contactN = 0, frames = 0, landSum = 0, landN = 0, handIn = 0, handAt = "", accSum = 0, accN = 0, yMin = 9, yMax = -9;
  const prevBall: (Vector3 | null)[] = [null, null];
  const wasUp = [false, false];
  let prevY: number | null = null, prevV: number | null = null;
  for (let i = 0; i < 6 / DT; i++) {
    z += speed * DT;
    m.root.position.z = z;
    m.update(DT, speed);
    if (i < 120) continue;
    const lo = lowest(m);
    const low = Math.min(...lo);
    lowMin = Math.min(lowMin, low - stand);
    lowMax = Math.max(lowMax, low - stand);
    frames++;
    if (low < stand + 0.006) contactN++;
    for (const s of [0, 1]) {
      // planted: this foot is the lower one and as low as standing (within 5 mm)
      const down = lo[s] <= low + 0.002 && lo[s] < stand + 0.005;
      ball[s].computeWorldMatrix(true);
      const b = ball[s].getAbsolutePosition().clone();
      if (down && prevBall[s]) (skidSum += Math.hypot(b.x - prevBall[s]!.x, b.z - prevBall[s]!.z) / DT), skidN++;
      // a landing: down again after being off the ground (2 cm up), not the feet trading places in a stance
      if (lo[s] > stand + 0.02) wasUp[s] = true;
      else if (down && wasUp[s]) (landSum += b.z - z), landN++, (wasUp[s] = false);
      prevBall[s] = down ? b : null;
    }
    if (i % 2 === 0) {
      const h = handIntoLegs(skinHands(m), skinOf(m, LEG));
      if (h.deep > handIn) (handIn = h.deep), (handAt = `${h.at} at ${(i * DT).toFixed(2)} s`);
    }
    const head = (m as unknown as { head: TransformNode }).head; // the rig's head joint
    head.computeWorldMatrix(true);
    const y = head.getAbsolutePosition().y;
    yMin = Math.min(yMin, y);
    yMax = Math.max(yMax, y);
    if (prevY !== null) {
      const v = (y - prevY) / DT;
      if (prevV !== null) (accSum += ((v - prevV) / DT) ** 2), accN++;
      prevV = v;
    }
    prevY = y;
  }
  return { lowMin, lowMax, skid: skidSum / Math.max(1, skidN), handIn, handAt, accRms: Math.sqrt(accSum / Math.max(1, accN)), bob: yMax - yMin, contact: contactN / Math.max(1, frames), land: landSum / Math.max(1, landN) };
}

describe("Arjun on foot", () => {
  it("walks with a foot on the ground, the planted foot still, the head smooth and the hands clear of the thighs", async () => {
    const m = await arjun();
    m.root.position.set(0, 0, 0);
    let stand = 0;
    for (let i = 0; i < 240; i++) {
      m.update(DT, 0);
      if (i >= 180) stand += Math.min(...lowest(m)) / 60;
    }
    const out: Record<string, Gait> = {};
    for (const speed of [1.0, SPEED.walk, 2.2]) {
      const g = walk(m, speed, stand);
      out[speed] = g;
      const at = `walking at ${speed} m/s`;
      expect(g.lowMax, `${at}: both feet off the ground by ${(g.lowMax * 100).toFixed(1)} cm`).toBeLessThan(LIFT);
      expect(g.lowMin, `${at}: the sole ${(-g.lowMin * 100).toFixed(1)} cm under the standing sole`).toBeGreaterThan(-0.012);
      expect(g.skid, `${at}: the planted foot slides ${g.skid.toFixed(2)} m/s`).toBeLessThan(0.5);
      expect(g.accRms, `${at}: the head jolts (${g.accRms.toFixed(1)} m/s² rms)`).toBeLessThan(4);
      expect(g.bob, `${at}: head bob ${(g.bob * 100).toFixed(1)} cm`).toBeLessThan(0.055);
      expect(g.handIn, `${at}: ${g.handAt} by ${(g.handIn * 100).toFixed(1)} cm`).toBeLessThan(0.015);
    }
    for (const speed of [3.0, SPEED.run, SPEED.prana]) {
      const g = walk(m, speed, stand);
      out[speed] = g;
      const at = `running at ${speed} m/s`;
      expect(g.handIn, `${at}: ${g.handAt} by ${(g.handIn * 100).toFixed(1)} cm`).toBeLessThan(0.015);
      if (speed < SPEED.run) continue; // (3 m/s is half walk, half run: only the hands are checked there)
      // the run (its own IK, see PersonModel.runGait): before it, at 4.5 m/s the knee hardly bent, the "planted" foot
      // was dragged at 7.6 m/s and touched the ground 18% of the time (3 frames a step, close under the body); at the
      // prana sprint it skidded 10.6 m/s
      expect(g.skid, `${at}: the planted foot slides ${g.skid.toFixed(2)} m/s`).toBeLessThan(0.8);
      expect(g.lowMin, `${at}: a sole ${(-g.lowMin * 100).toFixed(1)} cm under the ground`).toBeGreaterThan(-0.03);
      // (a sprint is on the ground less: ~0.09 s a step, a quarter to a third of the time, as a real one)
      expect(g.contact, `${at}: a foot on the ground ${(g.contact * 100).toFixed(0)}% of the time`).toBeGreaterThan(speed > SPEED.run ? 0.25 : 0.33);
      expect(g.contact, `${at}: a foot on the ground ${(g.contact * 100).toFixed(0)}% of the time (no flight)`).toBeLessThan(0.7);
      expect(g.land, `${at}: the foot lands ${(g.land * 100).toFixed(0)} cm in front of the hips`).toBeGreaterThan(0.05);
      expect(g.land, `${at}: the foot lands ${(g.land * 100).toFixed(0)} cm in front of the hips (overstriding)`).toBeLessThan(0.5);
      expect(g.accRms, `${at}: the head jolts (${g.accRms.toFixed(1)} m/s² rms)`).toBeLessThan(14);
      expect(g.bob, `${at}: head bob ${(g.bob * 100).toFixed(1)} cm`).toBeLessThan(0.08);
    }
    if (process.env.CONTACT_STATS) console.log(JSON.stringify(out, null, 1));
    m.root.dispose();
  }, 300000);

  it("stands still without a hand going into the legs", async () => {
    const m = await arjun();
    let deep = 0, at = "";
    for (let i = 0; i < 20 / DT; i++) {
      m.update(DT, 0);
      if (i < 60 || i % 6) continue;
      const h = handIntoLegs(skinHands(m), skinOf(m, LEG));
      if (h.deep > deep) (deep = h.deep), (at = h.at);
    }
    expect(deep, `${at} by ${(deep * 100).toFixed(1)} cm`).toBeLessThan(0.015);
    m.root.dispose();
  }, 300000);
});
