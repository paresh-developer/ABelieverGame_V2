/**
 * Bodies that must not pass through each other, simulated headless: the town's walking crowd (Pedestrians, with its
 * StreetSense and every Npc's steering, separation and leap clear of cars) and the ring road's traffic (Traffic), wired
 * as Game wires them, for minutes of game time. Positions are read every frame:
 *  - no two people closer than their bodies allow (shoulders may brush; trunks never overlap);
 *  - nobody inside a car's, auto's or bus's footprint;
 *  - no vehicle still moving at someone right in front of its bumper;
 *  - a person walking against the crowd (Arjun) is given room.
 * The physics bodies are stand-ins (no Havok here) and the people wear the stand-in body (no GLBs): neither changes
 * where anyone walks or drives.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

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

import { NullEngine, Scene, Vector3 } from "@babylonjs/core";
import { bodySource } from "../src/npc/SkinnedBody";
import { BodyContact } from "../src/npc/BodyContact";
import { Npc } from "../src/npc/Npc";
import { Pedestrians } from "../src/npc/Pedestrians";
import { StreetSense } from "../src/npc/StreetSense";
import { Traffic } from "../src/vehicle/Traffic";
import { LoopSampler, OUTER, WALK_W, loopPath } from "../src/world/layout";

const DT = 1 / 30; // a phone's frame: steps are larger than on a desktop, so overlaps show sooner
/** Two people's trunks: nearer than this and one is inside the other (shoulders ~0.2 m out from the spine). */
const BODY = 0.42;
/** A person's half width, for the footprint of a vehicle. */
const PERSON_R = 0.2;

let engine: NullEngine;
let scene: Scene;

function noop(): any {
  const f: any = new Proxy(function () {}, { get: (_t, k) => (k === Symbol.toPrimitive ? () => 0 : f), apply: () => f, set: () => true });
  return f;
}

beforeAll(() => {
  (globalThis as any).OffscreenCanvas ??= class {
    constructor(public width: number, public height: number) {}
    getContext() {
      return noop();
    }
  };
  (globalThis as any).localStorage ??= { getItem: () => "high", setItem() {} };
  engine = new NullEngine();
  scene = new Scene(engine);
  // the stand-in body: the GLBs never arrive
  bodySource.load = () => new Promise(() => {});
  BodyContact.enabled = false;
  let seed = 4242;
  vi.spyOn(Math, "random").mockImplementation(() => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646);
});
afterAll(() => {
  vi.restoreAllMocks();
  scene.dispose();
  engine.dispose();
});

interface Report {
  pairs: Map<string, { d: number; t: number; where: string }>;
  hits: Map<string, { depth: number; t: number; speed: number }>;
  rams: Map<string, { speed: number; gap: number; t: number }>;
  player: { d: number; t: number; who: string };
}

describe("the town's crowd and traffic", () => {
  let traffic: Traffic, peds: Pedestrians;
  const rep: Report = { pairs: new Map(), hits: new Map(), rams: new Map(), player: { d: Infinity, t: 0, who: "" } };

  beforeAll(() => {
    Npc.all.length = 0;
    traffic = new Traffic(scene);
    peds = new Pedestrians(scene, false);
    StreetSense.vehicles = () =>
      traffic.cars.map((c) => ({ pos: c.collider.position, yaw: c.yaw + (c.speed < 0 ? Math.PI : 0), halfL: c.model.length / 2, halfW: c.model.width / 2, speed: Math.abs(c.speed) }));
    Npc.vehicles = StreetSense.vehicles;
  }, 120000);

  it("plays three minutes of the street", () => {
    // Arjun walks the outer footpath against the flow, round and round (the camera follows him)
    const walk = new LoopSampler(loopPath(OUTER + WALK_W / 2, 3, 3), true);
    let pd = 0;
    const player = walk.sample(0).pos.clone();
    traffic.obstacles = () => [player, ...peds.npcs().map((n) => n.position)];
    const frames = Math.round(180 / DT);
    const stats = { minPair: Infinity, minCar: Infinity, leaps: 0, carStopped: 0, walked: 0 };
    const was = new Map<Npc, boolean>();
    const prevPos = new Map<Npc, Vector3>();
    for (let f = 0; f < frames; f++) {
      const t = f * DT;
      // Arjun walks at 1.4 m/s but is blocked by people (as PlayerController.giveWay: he never walks into anyone)
      const next = walk.sample(pd + 1.4 * DT).pos;
      next.y = player.y;
      const blocked = Npc.all.some((n) => n.model.root.isEnabled() && Vector3.Distance(new Vector3(n.position.x, 0, n.position.z), new Vector3(next.x, 0, next.z)) < 0.55);
      if (!blocked) {
        pd += 1.4 * DT;
        player.copyFrom(next);
      }
      traffic.update(DT);
      peds.update(DT, player, "normal");
      Npc.player = player;
      // measure
      const people = peds.walkers.filter((w) => w.npc.model.root.isEnabled() && w.stand?.state !== "gone");
      for (const w of people) {
        if (w.npc.leaping && !was.get(w.npc)) stats.leaps++;
        was.set(w.npc, w.npc.leaping);
        const q = prevPos.get(w.npc);
        if (q) stats.walked += Math.hypot(q.x - w.npc.position.x, q.z - w.npc.position.z);
        prevPos.set(w.npc, w.npc.position.clone());
      }
      for (const c of traffic.cars) if (c.speed < 0.5) stats.carStopped += DT;
      for (let i = 0; i < people.length; i++) {
        const a = people[i].npc;
        const dp = Math.hypot(a.position.x - player.x, a.position.z - player.z);
        if (dp < rep.player.d) rep.player = { d: dp, t, who: a.name };
        for (let k = i + 1; k < people.length; k++) {
          const b = people[k].npc;
          // (sitting side by side on a bench, or a seated group, are meant to be close)
          if (people[i].seated && people[k].seated) continue;
          const d = Math.hypot(a.position.x - b.position.x, a.position.z - b.position.z);
          stats.minPair = Math.min(stats.minPair, d);
          if (d < BODY) {
            const key = [a.name, b.name].sort().join(" + ");
            const w = rep.pairs.get(key);
            if (!w || d < w.d) rep.pairs.set(key, { d, t, where: `(${a.position.x.toFixed(1)}, ${a.position.z.toFixed(1)})` });
          }
        }
        for (const c of traffic.cars) {
          const p = c.collider.position;
          const s = Math.sin(c.yaw), co = Math.cos(c.yaw);
          const rx = a.position.x - p.x, rz = a.position.z - p.z;
          const along = rx * s + rz * co, across = rx * co - rz * s;
          const hl = c.model.length / 2, hw = c.model.width / 2;
          const depth = Math.min(hl + PERSON_R - Math.abs(along), hw + PERSON_R - Math.abs(across));
          stats.minCar = Math.min(stats.minCar, -depth);
          if (depth > 0) {
            const key = `${a.name} in ${c.model.root.name}`;
            const w = rep.hits.get(key);
            if (!w || depth > w.depth) rep.hits.set(key, { depth, t, speed: c.speed });
          }
          // right in front of the bumper (within a metre) and still coming on
          const gap = along - hl - PERSON_R;
          if (gap > -0.1 && gap < 1.0 && Math.abs(across) < hw + PERSON_R && c.speed > 1.5) {
            const key = `${c.model.root.name} at ${a.name}`;
            const w = rep.rams.get(key);
            if (!w || c.speed > w.speed) rep.rams.set(key, { speed: c.speed, gap, t });
          }
        }
      }
    }
    const lines = [
      ...[...rep.pairs].map(([k, v]) => `people inside each other: ${k} ${(v.d * 100).toFixed(0)} cm apart at ${v.t.toFixed(1)} s ${v.where}`),
      ...[...rep.hits].map(([k, v]) => `${k}: ${(v.depth * 100).toFixed(0)} cm inside its footprint at ${v.t.toFixed(1)} s (moving ${v.speed.toFixed(1)} m/s)`),
      ...[...rep.rams].map(([k, v]) => `${k}: still at ${v.speed.toFixed(1)} m/s ${(v.gap * 100).toFixed(0)} cm from them at ${v.t.toFixed(1)} s`),
    ];
    if (process.env.CONTACT_STATS) console.log(`${peds.walkers.length} people, ${traffic.cars.length} vehicles; Arjun's closest: ${rep.player.who} ${(rep.player.d * 100).toFixed(0)} cm at ${rep.player.t.toFixed(1)} s; ${JSON.stringify(stats)}\n` + lines.join("\n"));
    expect(lines).toEqual([]);
    expect(rep.player.d).toBeGreaterThan(0.5);
  }, 600000);
});
