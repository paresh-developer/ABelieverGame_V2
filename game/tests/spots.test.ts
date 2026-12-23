/**
 * Scripted standing spots against the temple's colliders: the townsfolk who gather for the aarti Arjun leads (Story
 * gatherTown) and the darshan queue are placed, not walked, so nothing pushes them out of a stone they were put in.
 * The temple is built headless and every invisible collider box is read back; a body (radius 0.2 m, standing
 * 0.1–1.6 m above its feet) must not overlap any of them.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("@babylonjs/core", async (orig) => {
  const core = (await orig()) as Record<string, unknown>;
  class Aggregate {
    shape = { filterMembershipMask: 0, filterCollideMask: 0 };
    body = { setMotionType() {}, disablePreStep: true };
    dispose() {}
  }
  return { ...core, PhysicsAggregate: Aggregate };
});

import { NullEngine, Scene, Vector3, type AbstractMesh } from "@babylonjs/core";
import { buildTemple } from "../src/world/Temple";
import { Grime } from "../src/world/Grime";
import { gatherSpot, QUEUE } from "../src/story/Story";

class FakeCanvas {
  width: number;
  height: number;
  constructor(w = 1, h = 1) {
    this.width = w;
    this.height = h;
  }
  getContext() {
    const noop: any = new Proxy(function () {}, { get: (_t, k) => (k === "measureText" ? () => ({ width: 1 }) : noop), apply: () => noop, set: () => true });
    return noop;
  }
}
(globalThis as any).OffscreenCanvas ??= FakeCanvas;

const R = 0.2;

function colliders() {
  const scene = new Scene(new NullEngine());
  const grime = new Grime(scene, true);
  buildTemple(scene, { cast: (m: AbstractMesh) => m, diyas: [], lamps: [], grime, low: true });
  return scene.meshes.filter((m) => !m.isVisible && /collider|^temple/i.test(m.name) && m.name !== "templeJagati" && m.name !== "templeRamp");
}

/** How far a standing body at `p` is into collider `m` (> 0: overlapping), in the box's own frame. */
function into(m: AbstractMesh, p: Vector3) {
  m.computeWorldMatrix(true);
  const inv = m.getWorldMatrix().clone().invert();
  const bb = m.getBoundingInfo().boundingBox;
  let worst = -Infinity;
  for (const dy of [0.1, 0.8, 1.6]) {
    const L = Vector3.TransformCoordinates(p.add(new Vector3(0, dy, 0)), inv);
    const dx = Math.max(bb.minimum.x - L.x, L.x - bb.maximum.x);
    const dyv = Math.max(bb.minimum.y - L.y, L.y - bb.maximum.y);
    const dz = Math.max(bb.minimum.z - L.z, L.z - bb.maximum.z);
    if (dyv > 0) continue;
    worst = Math.max(worst, R - Math.max(dx, dz));
  }
  return worst;
}

describe("scripted spots are clear of the temple's stone", () => {
  const boxes = colliders();
  it("found the temple's colliders", () => {
    expect(boxes.length).toBeGreaterThan(20);
    // the old gathering grid put two people in Nandi: the check must see that
    const old = new Vector3(-0.1, gatherSpot(0).y, 9.6);
    expect(Math.max(...boxes.map((m) => into(m, old)))).toBeGreaterThan(0.5);
  });
  const spots: [string, Vector3][] = [
    ...Array.from({ length: 8 }, (_, i) => [`aarti gathering ${i}`, gatherSpot(i)] as [string, Vector3]),
    ...Array.from({ length: 6 }, (_, i) => [`darshan queue ${i}`, QUEUE(i)] as [string, Vector3]),
  ];
  it.each(spots)("%s", (_name, p) => {
    const hits = boxes.map((m) => ({ m, d: into(m, p) })).filter((h) => h.d > 0);
    expect(hits.map((h) => `${h.m.name} at (${h.m.position.x.toFixed(2)}, ${h.m.position.z.toFixed(2)}) by ${(h.d * 100).toFixed(0)} cm`)).toEqual([]);
  });
  it("the townsfolk keep a body apart from each other", () => {
    for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) expect(Vector3.Distance(gatherSpot(i), gatherSpot(j))).toBeGreaterThan(0.9);
  });
});
