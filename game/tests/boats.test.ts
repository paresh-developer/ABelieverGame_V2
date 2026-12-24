/**
 * The boats off Ratnapur Chowpatty, headless (src/world/coast/boatSim.ts), over several simulated minutes at a phone's
 * frame rate, on both graphics levels:
 *  - no two hulls ever touch (capsule against capsule, every frame);
 *  - no hull ever touches the jetty (walk or head);
 *  - no boat runs aground (its hull always has water under it);
 *  - the traffic really moves: the launch leaves the jetty, goes round the bay and ties up again; fishing boats go out,
 *    fish (casting the net) and come home; rowing boats row and anchor; dhows sail along the horizon;
 *  - after dark the fishing boats come home and stay on their moorings, lanterns lit.
 */
import { describe, expect, it, vi } from "vitest";

vi.setConfig({ testTimeout: 60_000 }); // minutes of simulation; slow when the whole suite runs at once
import { BoatSim, CONFIG_HIGH, CONFIG_LOW, hullGap, jettyGap } from "../src/world/coast/boatSim";
import { FERRY_BERTH, depthAt } from "../src/world/coast/shoreline";

const DT = 1 / 30;

function run(sim: BoatSim, seconds: number, each?: (t: number) => void) {
  let minGap = Infinity;
  let minJetty = Infinity;
  let minDepth = Infinity;
  let worst = "";
  const n = Math.round(seconds / DT);
  for (let f = 0; f < n; f++) {
    sim.seaT += DT;
    sim.step(DT);
    const B = sim.boats;
    for (let i = 0; i < B.length; i++) {
      const jg = jettyGap(B[i]);
      if (jg < minJetty) minJetty = jg;
      const dp = depthAt(B[i].x, B[i].z) - B[i].spec.draft;
      if (dp < minDepth) minDepth = dp;
      for (let j = i + 1; j < B.length; j++) {
        const g = hullGap(B[i], B[j]);
        if (g < minGap) {
          minGap = g;
          worst = `${B[i].kind}#${B[i].id} ${B[j].kind}#${B[j].id} at t=${sim.time.toFixed(1)} (${B[i].x.toFixed(1)},${B[i].z.toFixed(1)})`;
        }
      }
    }
    each?.(sim.time);
  }
  return { minGap, minJetty, minDepth, worst };
}

describe.each([
  ["high", CONFIG_HIGH],
  ["low", CONFIG_LOW],
])("boats on %s graphics", (_name, config) => {
  it("stay apart, off the jetty and afloat for six minutes, and really come and go", () => {
    const sim = new BoatSim(config);
    expect(sim.boats.length).toBe(config.fishing + config.row + config.dhow + config.ferry);
    const ferry = sim.boats.find((b) => b.kind === "ferry")!;
    const seen = new Set<string>();
    let ferryLeft = false;
    let ferryBack = false;
    let ferryFar = 0;
    const travelled = new Map<number, number>();
    const last = new Map(sim.boats.map((b) => [b.id, { x: b.x, z: b.z }]));
    const r = run(sim, 360, () => {
      for (const b of sim.boats) {
        seen.add(`${b.kind}:${b.mode}`);
        b.act.forEach((a, i) => b.taken[i] && seen.add(`act:${a}`));
        const p = last.get(b.id)!;
        travelled.set(b.id, (travelled.get(b.id) ?? 0) + Math.hypot(b.x - p.x, b.z - p.z));
        p.x = b.x;
        p.z = b.z;
      }
      const away = Math.hypot(ferry.x - FERRY_BERTH.x, ferry.z - FERRY_BERTH.z);
      ferryFar = Math.max(ferryFar, away);
      if (ferry.mode === "go") ferryLeft = true;
      if (ferryLeft && ferry.mode === "dock" && away < 3) ferryBack = true;
    });
    expect(r.minGap, r.worst).toBeGreaterThanOrEqual(0);
    expect(r.minJetty).toBeGreaterThanOrEqual(0);
    expect(r.minDepth).toBeGreaterThanOrEqual(0);
    // the launch went out across the bay and came back to the jetty
    expect(ferryFar).toBeGreaterThan(80);
    expect(ferryBack).toBe(true);
    // everyone's doing what they do
    for (const k of ["fishing:go", "fishing:fish", "fishing:anchor", "row:go", "row:anchor", "dhow:sail", "ferry:go", "ferry:dock"]) expect(seen, k).toContain(k);
    for (const a of ["act:row", "act:net", "act:helm", "act:sit", "act:line"]) expect(seen, a).toContain(a);
    // and everything but the moored boats moved a good way
    for (const b of sim.boats) if (b.kind !== "row") expect(travelled.get(b.id)!, `${b.kind}#${b.id}`).toBeGreaterThan(40);
  });
});

describe("boats after dark", () => {
  it("fishing boats come home to their moorings and stay; lanterns lit", () => {
    const sim = new BoatSim(CONFIG_HIGH);
    run(sim, 20);
    sim.dark = 1;
    const r = run(sim, 300);
    expect(r.minGap, r.worst).toBeGreaterThanOrEqual(0);
    for (const b of sim.boats.filter((b) => b.kind === "fishing")) {
      expect(b.mode).toBe("anchor");
      expect(Math.hypot(b.x - b.home.x, b.z - b.home.z)).toBeLessThan(8);
      expect(b.lamp).toBe(true);
    }
  });
});
