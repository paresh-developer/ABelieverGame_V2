/**
 * Knocked down by a car (Npc.knockDown), on a real Blender body, headless: they lie a few seconds, get up through a
 * squat without the body going into the ground, walk over to the driver and stop about two metres off (not stepping
 * to and fro), say their five lines, and go on their way again (a walker to where they were going, their arrival
 * still to come). Someone held at their post by a story (frozen) argues from where they stand and stays there; and if
 * the driver is far off by the time they are up, they shout once after him and get on with it.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@babylonjs/core", async (orig) => {
  const core = (await orig()) as Record<string, unknown>;
  class Body {
    shape: unknown = null;
    disablePreStep = true;
    setGravityFactor() {}
    dispose() {}
  }
  class Shape {
    filterMembershipMask = 0;
    filterCollideMask = 0;
    dispose() {}
  }
  return { ...core, PhysicsBody: Body, PhysicsShapeBox: Shape, PhysicsShapeCapsule: Shape };
});

import { type TransformNode, Vector3 } from "@babylonjs/core";
import { Npc } from "../src/npc/Npc";
import { type PersonSpec, randomTownsperson } from "../src/npc/PersonModel";
import { rng } from "../src/core/helpers";
import { bodyScene, setupBodies } from "./boneHarness";

setupBodies();
// (speech bubbles draw on a canvas: a do-nothing one)
function noop(): unknown {
  const f: any = new Proxy(function () {}, { get: (_t, k) => (k === Symbol.toPrimitive ? () => 0 : f), apply: () => f, set: () => true });
  return f;
}
(globalThis as any).OffscreenCanvas ??= class {
  constructor(public width: number, public height: number) {}
  getContext() {
    return noop();
  }
};
(globalThis as any).localStorage ??= { getItem: () => "high", setItem() {} };

const DT = 1 / 60;

async function walker(at: Vector3) {
  const spec: PersonSpec = { ...randomTownsperson(rng(41), 0), name: "Hit", glb: "shop_kurta", female: false };
  const npc = new Npc(bodyScene(), spec, at, 0);
  for (let i = 0; i < 800 && !npc.model.skin; i++) await new Promise((r) => setTimeout(r, 5));
  if (!npc.model.skin) throw new Error("no body");
  return npc;
}

/** The lowest bone of the body (the ground is at 0). */
function lowest(npc: Npc) {
  let y = Infinity;
  for (const n of npc.model.skin!.root.getDescendants(false) as TransformNode[]) {
    if (!/(pelvis|spine|thigh|calf|foot|ball|hand|lowerarm|upperarm|head|neck)/.test(n.name)) continue;
    n.computeWorldMatrix(true);
    y = Math.min(y, n.getAbsolutePosition().y);
  }
  return y;
}

const stage = (npc: Npc) => (npc as unknown as { fallStage: string }).fallStage;
const said: { who: Npc; text: string; t: number }[] = [];
let clock = 0;
Npc.onSay = (who, text) => said.push({ who, text, t: clock });

afterEach(() => {
  said.length = 0;
  clock = 0;
});

function run(npc: Npc, secs: number, each?: () => void) {
  for (let i = 0; i < secs / DT; i++) {
    clock += DT;
    npc.update(DT);
    each?.();
  }
}

describe("knocked down by a car (real body)", () => {
  it("a walker: lies, rises clear of the ground, argues from ~2 m with all five lines, then walks on", async () => {
    const npc = await walker(new Vector3(0, 0, 0));
    const goal = new Vector3(0, 0, 30);
    let arrived = false;
    npc.walkTo(goal, () => (arrived = true));
    run(npc, 1);
    const car = new Vector3(5, 0, 6);
    npc.knockDown(new Vector3(0, 0, 4), () => car);
    let riseLow = Infinity, lieT = 0;
    const gaps: number[] = [];
    let lastLine = -1;
    run(npc, 30, () => {
      if (stage(npc) === "lie" && npc.fallenTimer > 0) lieT += DT;
      if (stage(npc) === "rise" && npc.fallenTimer > 0) riseLow = Math.min(riseLow, lowest(npc));
      if (said.length !== lastLine) {
        lastLine = said.length;
        if (said.length) gaps.push(Math.hypot(npc.position.x - car.x, npc.position.z - car.z));
      }
    });
    const lines = said.filter((s) => Npc.ARGUE.includes(s.text)).length;
    expect(lieT, "lay a few seconds").toBeGreaterThan(3);
    expect(riseLow, `rose with a bone ${(riseLow * 100).toFixed(1)} cm under the ground`).toBeGreaterThan(-0.02);
    expect(lines, "said all five lines").toBe(Npc.ARGUE.length);
    for (const d of gaps) {
      expect(d, `argued from ${d.toFixed(2)} m`).toBeGreaterThan(1.5);
      expect(d, `argued from ${d.toFixed(2)} m`).toBeLessThan(3.05);
    }
    // then on their way: the walk they were on, its arrival with it
    run(npc, 40);
    expect(npc.fallenTimer).toBeLessThanOrEqual(0);
    expect(Math.hypot(npc.position.x - goal.x, npc.position.z - goal.z), "got where they were going").toBeLessThan(0.5);
    expect(arrived, "their arrival fired there (not beside the car)").toBe(true);
    npc.model.root.dispose();
  }, 120000);

  it("someone held at their post argues from where they stand and stays there", async () => {
    const npc = await walker(new Vector3(0, 0, 0));
    npc.frozen = true;
    const car = new Vector3(4, 0, 5);
    npc.knockDown(new Vector3(0, 0, 3), () => car);
    let up: Vector3 | null = null;
    let moved = 0;
    run(npc, 30, () => {
      if (stage(npc) === "argue" && !up) up = npc.position.clone();
      if (up) moved = Math.max(moved, Math.hypot(npc.position.x - up.x, npc.position.z - up.z));
    });
    expect(said.filter((s) => Npc.ARGUE.includes(s.text)).length, "argued").toBe(Npc.ARGUE.length);
    expect(moved, `walked ${moved.toFixed(2)} m off their post`).toBeLessThan(0.05);
    npc.model.root.dispose();
  }, 120000);

  it("the driver gone off past 30 m: one shout after him, then back to their place", async () => {
    const npc = await walker(new Vector3(0, 0, 0));
    const home = npc.position.clone();
    npc.knockDown(new Vector3(0, 0, 3), () => new Vector3(0, 0, 45));
    run(npc, 30);
    expect(said.filter((s) => Npc.ARGUE.includes(s.text)).length, "no argument with nobody").toBe(0);
    expect(said.length, "one shout").toBe(1);
    expect(npc.fallenTimer).toBeLessThanOrEqual(0);
    // (knocked a little way by the fall, they walk back to where they stood)
    expect(Math.hypot(npc.position.x - home.x, npc.position.z - home.z), "back at their place").toBeLessThan(0.4);
    npc.model.root.dispose();
  }, 120000);
});
