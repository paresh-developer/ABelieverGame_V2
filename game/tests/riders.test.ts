/**
 * People in the town's vehicles, on the real Blender bodies (the GLBs the game wears), headless:
 *  - seated in the S.T. bus, the auto and the car, the bottom of the body (its skin, skinned on the CPU) rests on the
 *    seat's cushion: not floating over it, not sunk into it (within ~2 cm), for men, women and children;
 *  - the whole bus-stand loop and the auto's and car's kerb stops run as the game runs them (Traffic and Boarding,
 *    the vehicles driving the ring), and all along nobody's bones are inside the vehicle's body, its seats or its walls,
 *    and nobody's trunk is inside anyone else's;
 *  - every chain (walk → steps → aisle → sit → ride → stand → aisle → steps → walk; perch → swing in → ride → swing
 *    out → stand) finishes: nobody is stuck on a move, everyone who was to get off got off and home, everyone who was
 *    to get on is seated, and the bus pulls away;
 *  - nothing snaps: the hips never jump from one frame to the next.
 * The physics bodies are stand-ins (no Havok here): they don't move anyone in a ride.
 */
import { describe, expect, it, vi } from "vitest";
import { writeFileSync } from "node:fs";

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
import type { Pedestrians, Walker } from "../src/npc/Pedestrians";
import { Boarding } from "../src/vehicle/Boarding";
import { type Cabin, type Seat, depthIn } from "../src/vehicle/Cabin";
import { Frame, Ride } from "../src/vehicle/Ride";
import { Traffic, type TrafficCar } from "../src/vehicle/Traffic";
import { BUS_STAND } from "../src/world/layout";
import { bodyScene, setupBodies } from "./boneHarness";
import { boneMap, skinOf } from "./handProbe";

setupBodies();

function noop(): any {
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

const DT = 1 / 30;
/** The skin of the seat of the body: what rests on a cushion. */
const SEAT_SKIN = /^(pelvis|thigh)()$|^(thigh)_(l|r)$/;

async function loaded(npcs: Npc[]) {
  for (let i = 0; i < 800 && npcs.some((n) => !n.model.skin); i++) await new Promise((r) => setTimeout(r, 5));
  const bad = npcs.filter((n) => !n.model.skin).map((n) => n.name);
  if (bad.length) throw new Error(`bodies did not load: ${bad.join(", ")}`);
}

let nth = 0;
function spec(name: string, glb: string, female = false): PersonSpec {
  return { ...randomTownsperson(rng(77), 900 + nth++), name, glb, female };
}

/** The seat's cushion (the solid under the hips). */
function cushionOf(cab: Cabin, seat: Seat) {
  let best: Cabin["solids"][number] | null = null;
  let bd = 1e9;
  for (const s of cab.solids) {
    if (!/cushion|^bench$|^back seat$/.test(s.name) || s.max[1] > seat.top + 0.03 || s.max[1] < seat.top - 0.03) continue;
    if (seat.x < s.min[0] - 0.05 || seat.x > s.max[0] + 0.05 || seat.z < s.min[2] - 0.3 || seat.z > s.max[2] + 0.3) continue;
    const d = Math.abs((s.min[2] + s.max[2]) / 2 - seat.z) + Math.abs((s.min[0] + s.max[0]) / 2 - seat.x) * 0.1;
    if (d < bd) (bd = d), (best = s);
  }
  return best;
}

/** The lowest skin of the body's seat over the cushion, against the cushion's top (+ floats, − sunk): under the hips
 *  (the buttocks, back to 12 cm ahead of the hip joints: what is sat on), and the thighs further forward. */
function restOnSeat(npc: Npc, f: Frame, cab: Cabin, seat: Seat) {
  const c = cushionOf(cab, seat);
  if (!c) throw new Error(`no cushion under seat ${seat.i}`);
  let hips = Infinity, thighs = Infinity;
  const fx = Math.sin(seat.yaw), fz = Math.cos(seat.yaw);
  for (const h of skinOf(npc.model, SEAT_SKIN)) {
    const l = f.toLocal(h.p);
    if (l.x < c.min[0] || l.x > c.max[0] || l.z < c.min[2] || l.z > c.max[2]) continue;
    const ahead = (l.x - seat.x) * fx + (l.z - seat.z) * fz;
    const side = (l.x - seat.x) * fz - (l.z - seat.z) * fx;
    if (Math.abs(side) > 0.26) continue; // (the next seat's place on a bench)
    // the underside of the thighs and the buttocks, facing down onto the cushion (not a kurta's or a saree's hem,
    // modelled hanging from the waist, which a seated body would be sitting on)
    if (!h.n || h.n.y > -0.6) continue;
    if (ahead < 0.12) hips = Math.min(hips, l.y);
    else thighs = Math.min(thighs, l.y);
  }
  return { hips: hips - seat.top, thighs: thighs - seat.top };
}

describe("riders on their seats (real bodies)", () => {
  it("rest on the cushion of the bus's, the auto's and the car's seats within 2 cm", async () => {
    const scene = bodyScene();
    const traffic = new Traffic(scene);
    const cases: { car: TrafficCar; seat: Seat; who: PersonSpec }[] = [];
    const bus = traffic.stbus, auto = traffic.pickupAuto, car = traffic.pickupCar;
    const bs = bus.model.cabin!.seats;
    const win = bs.find((s) => s.inner !== undefined && s.z > 0)!;
    const aisle = bs[win.inner!];
    const rear = bs[bs.length - 2];
    cases.push(
      { car: bus, seat: win, who: spec("Hansaben", "lady_saree2", true) },
      { car: bus, seat: aisle, who: spec("Bhai", "young_man") },
      { car: bus, seat: bs[0], who: spec("Chintu", "school_boy") },
      { car: bus, seat: rear, who: spec("Mira", "school_girl", true) },
      { car: bus, seat: bs[3], who: spec("Kaka", "biz_bundi") },
      { car: bus, seat: bs[5], who: spec("Savitaben", "lady_saree1", true) },
      { car: bus, seat: bs[6], who: spec("Ramanbhai", "shop_kurta") },
      { car: bus, seat: bs[9], who: spec("Lata", "lady_salwar2", true) },
      { car: auto, seat: auto.model.cabin!.seats[0], who: spec("Dinesh-bhai", "biz_tie") },
      { car: auto, seat: auto.model.cabin!.seats[1], who: spec("Ben", "lady_salwar2", true) },
      { car: car, seat: car.model.cabin!.seats[0], who: spec("Rekha-ben", "lady_salwar1", true) },
    );
    const riders = cases.map((c) => {
      const npc = new Npc(scene, c.who, c.car.model.root.position.clone(), 0);
      const ride = new Ride(npc, new Frame(c.car.model), c.car.model.cabin!);
      return { ...c, npc, ride };
    });
    await loaded(riders.map((r) => r.npc));
    for (const r of riders) {
      r.ride.placeSeated(r.seat);
      r.ride.queue({ t: "ride" });
    }
    for (let i = 0; i < 75; i++) for (const r of riders) r.ride.update(DT);
    const out: string[] = [];
    for (const r of riders) {
      const gap = restOnSeat(r.npc, r.ride.frame, r.car.model.cabin!, r.seat);
      out.push(`${r.who.name} (${r.who.glb}) in the ${r.car.kind}, seat ${r.seat.i}: hips ${(gap.hips * 100).toFixed(1)} cm, thighs ${(gap.thighs * 100).toFixed(1)} cm`);
      if (process.env.RIDER_STATS) {
        const pel = boneMap(r.npc.model).get("pelvis")!;
        pel.computeWorldMatrix(true);
        const l = r.ride.frame.toLocal(pel.getAbsolutePosition());
        const root = r.ride.frame.toLocal(r.npc.model.root.position);
        const bins = new Map<number, number>();
        const c = cushionOf(r.car.model.cabin!, r.seat)!;
        for (const h of skinOf(r.npc.model, SEAT_SKIN)) {
          const q = r.ride.frame.toLocal(h.p);
          if (q.x < c.min[0] || q.x > c.max[0] || q.z < c.min[2] || q.z > c.max[2] || Math.abs(q.x - r.seat.x) > 0.26 || !h.n || h.n.y > -0.6) continue;
          const k = Math.round((q.z - r.seat.z) / 0.05);
          bins.set(k, Math.min(bins.get(k) ?? 9, q.y - r.seat.top));
        }
        const lows = skinOf(r.npc.model, SEAT_SKIN).filter((h) => h.n && h.n.y < -0.6).map((h) => ({ h, q: r.ride.frame.toLocal(h.p) })).filter(({ q }) => q.x > c.min[0] && q.x < c.max[0] && q.z > c.min[2] && q.z < c.max[2] && Math.abs(q.x - r.seat.x) < 0.26).sort((a, b) => a.q.y - b.q.y).slice(0, 4);
        console.log(lows.map(({ h, q }) => `${h.label} ${h.mesh?.name} x${(q.x - r.seat.x).toFixed(2)} z${(q.z - r.seat.z).toFixed(2)} y${(q.y - r.seat.top).toFixed(3)}`).join(" | "));
        console.log(r.npc.model.skin!.meshes.map((m) => `${m.name}:${m.getTotalVertices()}`).join(" "));
        console.log([...bins].sort((a, b) => a[0] - b[0]).map(([k, v]) => `${(k * 5).toFixed(0)}:${(v * 100).toFixed(0)}`).join(" "));
        console.log(out[out.length - 1], `pelvis y ${l.y.toFixed(3)} z ${(l.z - r.seat.z).toFixed(3)} root y ${root.y.toFixed(3)} seat top ${r.seat.top} floor ${r.seat.floor} h ${r.npc.model.seat?.h.toFixed(3)} pose ${r.npc.model.pose} scale ${r.npc.model.root.scaling.y.toFixed(2)}`);
      }
    }
    riders.forEach((r, i) => {
      const gap = restOnSeat(r.npc, r.ride.frame, r.car.model.cabin!, r.seat);
      expect(Math.abs(gap.hips), out[i]).toBeLessThan(0.02);
      // the thighs toward the cushion's front edge: pressing in no more than a soft cushion gives (a saree's folds
      // over them may stand well clear)
      expect(gap.thighs, out[i]).toBeGreaterThan(-0.045);
    });
  }, 120_000);
});

// ------------------------------------------------------------------------------------------ the whole loop

/** Bones checked against the vehicle's solids: the trunk, the head, the limbs' joints (not the fingers). */
const BODY_BONES = /^(pelvis|spine_0\d|neck_01|head|upperarm_[lr]|lowerarm_[lr]|hand_[lr]|thigh_[lr]|calf_[lr]|foot_[lr]|ball_[lr])$/;
/** How far a bone (a joint's centre, inside the flesh) may be inside a solid before the skin round it is through it. */
const SOLID_R = -0.03;
/** Two people's trunks nearer than this: one is inside the other. */
const TRUNKS = 0.26;

interface Probe {
  npc: Npc;
  bones: [string, TransformNode][];
  last: Vector3 | null;
  /** the vehicle whose frame `last` is in (a change of frame is not a jump) */
  lastCar?: TrafficCar;
}

describe("getting on and off (real bodies, the game's traffic)", () => {
  it("the bus stand, the auto and the car: nobody inside the vehicles or each other, every chain finishes", async () => {
    const scene = bodyScene();
    const traffic = new Traffic(scene);
    // two people waiting at the stand (the crowd's own, as Pedestrians gives them)
    const walkers: Walker[] = [
      [spec("Ramanbhai", "shop_kurta"), new Vector3(BUS_STAND.stopX - 3.2, 0.1, -55.6)],
      [spec("Savitaben", "lady_saree1", true), new Vector3(BUS_STAND.stopX - 2.2, 0.1, -55.9)],
    ].map(([s, at]) => {
      const npc = new Npc(scene, s as PersonSpec, at as Vector3, 0);
      return { npc, stand: { home: (at as Vector3).clone(), yaw: 0, state: "wait" } } as unknown as Walker;
    });
    const boarding = new Boarding(scene, traffic, { walkers } as unknown as Pedestrians);
    traffic.obstacles = () => [...walkers.filter((w) => w.stand!.state !== "ride").map((w) => w.npc.position), ...boarding.onFoot()];
    const everyone = boarding.all();
    await loaded(everyone.map((p) => p.npc));

    const vehicles = [traffic.stbus, traffic.pickupAuto, traffic.pickupCar, traffic.schoolbus!];
    // the vehicle someone is in (their ride's), else the nearest of those standing within 8 m
    const lineOf = (n: Npc) => {
      const r = boarding.all().find((p) => p.npc === n)?.ride;
      if (r) return vehicles.find((c) => c.model === r.frame.model);
      return vehicles.filter((c) => dist(c.model.root.position, n.position) < 8).sort((a, b) => dist(a.model.root.position, n.position) - dist(b.model.root.position, n.position))[0];
    };
    const probes: Probe[] = everyone.map((p) => ({ npc: p.npc, bones: [...boneMap(p.npc.model)].filter(([b]) => BODY_BONES.test(b)), last: null }));
    const worst = { solid: { d: 0, what: "" }, trunks: { d: 9, what: "" }, jump: { d: 0, what: "" }, steps: { d: 0, what: "" } };
    const T = 600;
    let t = 0;
    let busLeft = 0;
    for (; t < T; t += DT) {
      traffic.update(DT);
      boarding.update(DT, traffic.stbus.model.root.position);
      for (const w of walkers) if (w.stand!.state === "wait") w.npc.update(DT);
      busLeft = boarding.done.filter((d) => d.who === "S.T. bus" && d.what === "left").length;
      // enough: the bus has been round twice (those who got on got off again) and the auto and car have dropped and picked up;
      // the school bus has let its two down twice (they were back in their seats for the second lap)
      const picked = ["Dinesh-bhai", "Rekha-ben"].every((n) => boarding.done.some((d) => d.who === n && d.what === "on"));
      const schooled = ["Kavya", "Raju"].every((n) => boarding.done.filter((d) => d.who === n && d.what === "home").length >= 2);
      if (busLeft >= 2 && picked && schooled) break;
      if (Math.round(t / DT) % 2) continue; // every other frame is plenty for the checks
      // every body's bones fresh (parents first: the root, moved with its vehicle this frame, then the skeleton)
      for (const pr of probes) {
        pr.npc.model.root.computeWorldMatrix(true);
        for (const n of pr.npc.model.skin!.root.getDescendants(false) as TransformNode[]) n.computeWorldMatrix(true);
      }
      // bones in the vehicle's solids
      for (const pr of probes) {
        if (!pr.npc.model.root.isEnabled()) continue;
        const car = lineOf(pr.npc);
        if (!car?.model.cabin) continue;
        const f = new Frame(car.model);
        for (const [b, n] of pr.bones) {
          const l = f.toLocal(n.getAbsolutePosition());
          for (const s of car.model.cabin.solids) {
            // (a thin solid, a partition or a door leaf, is shrunk less: else it would vanish)
            const thin = Math.min(s.max[0] - s.min[0], s.max[1] - s.min[1], s.max[2] - s.min[2]);
            const d = depthIn(s, l.x, l.y, l.z, Math.max(SOLID_R, -0.35 * thin));
            if (d > worst.solid.d) worst.solid = { d, what: `${pr.npc.name}'s ${b} in the ${car.kind}'s ${s.name} at ${t.toFixed(1)} s (${(boarding.all().find((p) => p.npc === pr.npc)?.ride?.doing ?? "on foot")}) bone ${l.x.toFixed(2)},${l.y.toFixed(2)},${l.z.toFixed(2)} root ${(() => { const r = boarding.all().find((p) => p.npc === pr.npc)?.ride; return r ? `${r.at.x.toFixed(2)},${r.at.z.toFixed(2)} yaw ${r.yaw.toFixed(2)}` : ""; })()} solid ${s.min.map((v) => v.toFixed(2))}..${s.max.map((v) => v.toFixed(2))}` };
          }
        }
      }
      // trunks in each other
      // (someone not drawn, far off or gone indoors, is looked at afresh when they are drawn again)
      for (const pr of probes) if (!pr.npc.model.root.isEnabled()) pr.last = null;
      const trunk = probes.filter((p) => p.npc.model.root.isEnabled()).map((p) => ({ p, at: spine(p) }));
      for (let i = 0; i < trunk.length; i++)
        for (let j = i + 1; j < trunk.length; j++) {
          const d = Vector3.Distance(trunk[i].at, trunk[j].at);
          if (d < worst.trunks.d) worst.trunks = { d, what: `${trunk[i].p.npc.name} and ${trunk[j].p.npc.name} at ${t.toFixed(1)} s` };
        }
      // the hips never jump (in the vehicle's frame while riding; the world's on foot)
      for (const { p, at } of trunk) {
        const car = lineOf(p.npc);
        const local = car ? new Frame(car.model).toLocal(at) : at;
        const v = new Vector3(local.x, local.y, local.z);
        if (p.lastCar !== car) p.last = null;
        p.lastCar = car;
        if (p.last) {
          const d = Vector3.Distance(v, p.last);
          // (a vehicle driving past changes the frame: only while it stands)
          const q = boarding.all().find((x) => x.npc === p.npc)?.ride;
          const st = q?.cabin.steps;
          const onSteps = !!st && q!.doing === "walk" && q!.at.x > st.a0 - 0.35 && q!.at.x < st.a1 + 0.25;
          // on the bus's door steps the stair gait sets the hips down onto each tread (one tread's rise, quickly)
          if (onSteps) {
            if (d > worst.steps.d && Math.abs(car!.speed) < 0.05) worst.steps = { d, what: `${p.npc.name} at ${t.toFixed(1)} s` };
          } else if (d > worst.jump.d && (!car || Math.abs(car.speed) < 0.05)) worst.jump = { d, what: `${p.npc.name} at ${t.toFixed(1)} s (${boarding.all().find((q) => q.npc === p.npc)?.ride?.doing ?? "on foot"})` };
        }
        p.last = v;
      }
    }
    const log = boarding.done.map((d) => `${d.t.toFixed(1)} ${d.who} ${d.what}`).join("\n");
    if (process.env.RIDER_OUT) writeFileSync(process.env.RIDER_OUT, `${t.toFixed(0)} s\n${log}\nsolid ${worst.solid.d.toFixed(3)} ${worst.solid.what}\ntrunks ${worst.trunks.d.toFixed(3)} ${worst.trunks.what}\njump ${worst.jump.d.toFixed(3)} ${worst.jump.what}\nsteps ${worst.steps.d.toFixed(3)} ${worst.steps.what}\n`);
    if (process.env.RIDER_STATS) console.log(`${t.toFixed(0)} s\n${log}\nsolid ${worst.solid.d.toFixed(3)} ${worst.solid.what}\ntrunks ${worst.trunks.d.toFixed(3)} ${worst.trunks.what}\njump ${worst.jump.d.toFixed(3)} ${worst.jump.what}\nsteps ${worst.steps.d.toFixed(3)} ${worst.steps.what}`);
    expect(boarding.stuck, JSON.stringify(boarding.stuck)).toEqual([]);
    expect(busLeft, log).toBeGreaterThanOrEqual(2);
    const did = (who: string, what: string) => boarding.done.some((d) => d.who === who && d.what === what);
    // the bus's first stop: the mother and son and the schoolgirl get off and go home; the two waiting get on
    for (const who of ["Hansaben", "Chintu", "Mira"]) expect(did(who, "off") && did(who, "home"), `${who}\n${log}`).toBe(true);
    for (const w of walkers) expect(did(w.npc.name, "on"), `${w.npc.name}\n${log}`).toBe(true);
    // ...and at the next, those two get off again and are back at the stand
    for (const w of walkers) expect(did(w.npc.name, "off") && did(w.npc.name, "home"), `${w.npc.name}\n${log}`).toBe(true);
    // the school bus: the brother and sister down at the north road and home, every lap
    for (const who of ["Kavya", "Raju"]) expect(boarding.done.filter((d) => d.who === who && d.what === "home").length, `${who}\n${log}`).toBeGreaterThanOrEqual(2);
    // the auto and the car: their passenger out, home, and in again
    for (const who of ["Dinesh-bhai", "Rekha-ben"]) expect(did(who, "off") && did(who, "home") && did(who, "on"), `${who}\n${log}`).toBe(true);
    expect(worst.solid.d, worst.solid.what).toBe(0);
    expect(worst.trunks.d, worst.trunks.what).toBeGreaterThan(TRUNKS);
    expect(worst.jump.d, worst.jump.what).toBeLessThan(0.12);
    // down (or up) a door step: never more than the step's rise (~22 cm) between two looks
    const rise = traffic.stbus.model.cabin!.floor / traffic.stbus.model.cabin!.steps!.n;
    expect(worst.steps.d, worst.steps.what).toBeLessThan(rise + 0.02);
    // and everyone seated at the end sits on the seat
    for (const p of boarding.all()) {
      if (!p.ride?.seated || !p.ride.riding) continue;
      const gap = restOnSeat(p.npc, p.ride.frame, p.ride.cabin, p.ride.seated);
      expect(Math.abs(gap.hips), `${p.name}: ${(gap.hips * 100).toFixed(1)} cm`).toBeLessThan(0.025);
    }
  }, 600_000);
});

function dist(a: Vector3, b: Vector3) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

function spine(p: Probe) {
  const s = p.bones.find(([b]) => b === "spine_02") ?? p.bones.find(([b]) => b === "pelvis")!;
  s[1].computeWorldMatrix(true);
  return s[1].getAbsolutePosition().clone();
}
