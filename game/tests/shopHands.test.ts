/**
 * The bazaar's keepers' hands on the real Blender bodies (headless, the GLBs the game wears).
 *
 * The acts are played through ShopLife's own hand code (keeperHands: the same reaches, hand shapes and leans the game
 * uses) and the held things are seated on the real fingers by the same seat()/handFrame() as in the game, built from
 * the same shapes (PROPS). Measured:
 *  - every held thing on every keeper's body: no skin sinks into it past a squeeze, and the fingers that hold it touch
 *    it (round a fist's scoop, kettle and duster; under a palm's parcel, packet, phone and tiffin; a pinch's note and pen),
 *    and a thing carried on the palm lies on it, the palm turned up;
 *  - a whole served deal at Jay Ambe Kirana on Kantilal-bhai's body, the brain driving: it finishes (greet to bye, no
 *    step stuck), and the hands never snap: no palm moves faster than a brisk arm (against the body), and none changes
 *    its speed at once (a reach stopping dead at the elbow's limit, a target jumping between steps).
 * A failure names the body, the act, the thing, the finger and the worst value.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { LoadAssetContainerAsync, NullEngine, Quaternion, Scene, TransformNode, Vector3 } from "@babylonjs/core";
import "@babylonjs/loaders/glTF";
import { bodySource } from "../src/npc/SkinnedBody";
import { BodyContact } from "../src/npc/BodyContact";
import { PersonModel } from "../src/npc/PersonModel";
import { MODELS } from "../src/studio/models";
import { PujaRig } from "../src/puja/PujaRig";
import { type Sdf, box, cyl, measureSkin, sideOf, skinHands, union } from "./handProbe";
import {
  type Act, Bazaar, COUNTER, LOTA, STOVE, TUB, type CustomerBody, type Gesture, HOLD, type Held, SHOPS, SPOT_U, STRIP_U, type Body, outYaw, serveV, toWorld,
} from "../src/world/bazaar";
import { type ArjunAtCounter, PROPS, type PropName, arjunHands, handFrame, keeperHands, seat } from "../src/world/ShopLife";

const DT = 1 / 60;
const PEN_HELD = 0.009;
const GAP = { fist: 0.015, pinch: 0.012, palm: 0.015 };
const need = (hold: string): [string, number][] =>
  hold === "fist" ? [["index", GAP.fist], ["middle", GAP.fist], ["ring", GAP.fist], ["thumb", GAP.fist * 1.25]]
  : hold === "pinch" ? [["thumb", GAP.pinch], ["index", GAP.pinch]]
  : [["palm", GAP.palm]];

let engine: NullEngine;
let scene: Scene;

beforeAll(() => {
  (globalThis as any).OffscreenCanvas ??= class {
    constructor(public width: number, public height: number) {}
    getContext() {
      return new Proxy({}, { get: () => () => ({}) });
    }
  };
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
  m.antics = false;
  return m;
}

/** A held thing's distance field, from the same table the game builds it from. */
function sdfOf(name: PropName): Sdf {
  return union(
    ...PROPS[name].parts.map((p): Sdf => {
      if (p.k === "box") return box(p.w, p.h, p.d, [p.x ?? 0, p.y ?? 0, p.z ?? 0]);
      if (p.k === "cyl") return cyl(p.h, p.dT, p.dB, [p.x ?? 0, p.y ?? 0, p.z ?? 0]);
      return (q) => Math.hypot(Math.hypot(q.x, q.z) - p.R, q.y - (p.y ?? 0)) - p.r;
    }),
  );
}

/** A keeper standing where he serves at Jay Ambe Kirana, for the brain's acts to be played on. */
function counterKeeper(m: PersonModel) {
  const d = SHOPS.find((s) => s.id === "kirana")!;
  const bz = new Bazaar({ shops: ["kirana"], people: [], rng: () => 0.5 });
  const s = bz.shop("kirana")!;
  const at = toWorld(d, STRIP_U, serveV(d));
  m.root.position.set(at.x, 0.05, at.z);
  m.root.rotation.y = outYaw(d);
  const npc = {
    position: m.root.position,
    get yaw() {
      return m.root.rotation.y;
    },
    model: m,
  };
  return { s, d, npc, rig: new PujaRig(m) };
}

interface Case {
  /** the step, what is in the hand, and the part of it (0..1) when the hand holds it still enough to measure */
  act: Act;
  held: Exclude<Held, "none" | "crate">;
  from: number;
  to: number;
  side?: 0 | 1;
  speed?: number;
}

function cases(d: (typeof SHOPS)[number]): Case[] {
  const mid = serveV(d);
  const top = COUNTER.h;
  return [
    { act: { kind: "scoop", t: 1.8, at: { u: 0.9, v: mid - 0.6, h: 0.55 }, hold: "scoop" }, held: "scoop", from: 0.4, to: 0.7 },
    { act: { kind: "handover", t: 1.5, at: { u: SPOT_U - 0.25, v: mid, h: 1.05 } }, held: "parcel", from: 0.4, to: 0.65 },
    { act: { kind: "handover", t: 1.5, at: { u: SPOT_U - 0.25, v: mid, h: 1.05 } }, held: "packet", from: 0.4, to: 0.65 },
    { act: { kind: "takeMoney", t: 1.4, at: { u: SPOT_U - 0.3, v: mid, h: 1.05 }, holdEnd: "note" }, held: "note", from: 0.55, to: 0.68 },
    { act: { kind: "write", t: 3.0, at: { u: COUNTER.u0 + 0.25, v: mid - 0.35, h: top }, hold: "pen" }, held: "pen", from: 0.3, to: 0.8 },
    { act: { kind: "dust", t: 3.2, at: { u: COUNTER.u0 + 0.3, v: mid, h: top }, hold: "cloth" }, held: "cloth", from: 0.3, to: 0.8 },
    { act: { kind: "phone", t: 6, hold: "phone" }, held: "phone", from: 0.3, to: 0.8 },
    { act: { kind: "pour", t: 2.4, at: { u: COUNTER.u0 + 0.2, v: mid + 0.3, h: top + 0.1 }, hold: "kettle" }, held: "kettle", from: 0.35, to: 0.8 },
    { act: { kind: "eat", t: 1e9, hold: "tiffin" }, held: "tiffin", from: 0, to: 1, side: 0 },
    { act: { kind: "walk", t: 30, to: { u: STRIP_U, v: mid + 2 }, hold: "packet" }, held: "packet", from: 0.03, to: 1, speed: 1.0 },
    // Mission 1's counters: the garland held up and sprinkled, the next chai stirred, the glass taken back and rinsed
    { act: { kind: "sprinkle", t: 2.2, at: { u: LOTA.u, v: mid + LOTA.dv, h: LOTA.h }, hold: "garland" }, held: "garland", from: 0.3, to: 0.8 },
    { act: { kind: "boil", t: 6.5, at: { u: STOVE.u, v: mid + STOVE.dv, h: STOVE.h }, hold: "scoop" }, held: "scoop", from: 0.2, to: 0.85 },
    { act: { kind: "takeGlass", t: 1.5, at: { u: SPOT_U - 0.3, v: mid, h: 1.1 }, holdEnd: "glass" }, held: "glass", from: 0.55, to: 0.65 },
    { act: { kind: "rinse", t: 1.8, at: { u: TUB.u, v: mid + TUB.dv, h: TUB.h }, hold: "glass" }, held: "glass", from: 0.3, to: 0.8 },
  ];
}

describe("the bazaar's keepers hold what they hold", () => {
  for (const id of ["shop_halfshirt", "chaiwala", "flowerSeller", "dairyman", "shop_kurta"]) {
    it(`${id}: scoop, parcel, packet, note, pen, duster, phone, kettle, tiffin, carrying, garland, glass`, async () => {
      const m = await body(id);
      const { s, d, npc, rig } = counterKeeper(m);
      const problems: string[] = [];
      const report: string[] = [];
      for (const c of cases(d)) {
        s.act = c.act;
        s.held = c.held;
        const how = HOLD[c.held] === "fist" ? "fist" : HOLD[c.held] === "pinch" ? "pinch" : "palm";
        const prop = new TransformNode("prop", scene);
        prop.rotationQuaternion = new Quaternion();
        const shape = sdfOf(c.held);
        const T = c.act.t < 1e8 ? c.act.t : 3;
        let pen = 0, penAt = "";
        let tilt = 0;
        const far: Record<string, number> = {};
        const N = Math.round(T / DT);
        // (settle into the act from standing, as in the game the act before eases out)
        for (let i = 0; i < N; i++) {
          const t = i * DT;
          s.actT = t;
          rig.begin();
          const r = keeperHands({ s, rig, npc }, c.act, t, DT);
          rig.commit();
          m.update(DT, c.speed ?? 0);
          const side: 0 | 1 = c.side ?? (r.hand === 0 ? 0 : 1);
          const f = handFrame(m, side, how);
          if (!f) throw new Error("no finger bones");
          seat(prop, f, how);
          const p = c.act.t < 1e8 ? t / c.act.t : t / T;
          if (p < c.from || p > c.to || i % 2) continue;
          if (c.act.t >= 1e8 && t < 1.2) continue;
          prop.computeWorldMatrix(true);
          const h = measureSkin(sideOf(skinHands(m), side), shape, prop.getWorldMatrix());
          if (h.pen > pen) (pen = h.pen), (penAt = `${h.penAt} at ${p.toFixed(2)}`);
          for (const [dg] of need(how)) far[dg] = Math.max(far[dg] ?? -1, h.gap[dg] ?? 1);
          // a thing carried on the palm lies on it: the palm faces up (the phone at the ear excepted)
          if (how === "palm" && c.held !== "phone") tilt = Math.max(tilt, Math.acos(Math.min(1, f.axis.y)) * 57.3);
        }
        prop.dispose();
        const tag = `${c.act.kind} with the ${c.held}`;
        report.push(`${tag}: pen ${(pen * 100).toFixed(1)} cm (${penAt}), tilt ${tilt.toFixed(0)}°, ${need(how).map(([dg]) => `${dg} ${((far[dg] ?? 0) * 100).toFixed(1)}`).join(", ")}`);
        if (pen > PEN_HELD) problems.push(`${tag}: ${(pen * 100).toFixed(1)} cm into ${penAt}`);
        if (tilt > 35) problems.push(`${tag}: the palm ${tilt.toFixed(0)}° off facing up`);
        for (const [dg, lim] of need(how)) if ((far[dg] ?? 1) > lim) problems.push(`${tag}: ${dg} ${((far[dg] ?? 1) * 100).toFixed(1)} cm off`);
        // (back to standing between cases)
        s.act = { kind: "idle", t: 1e9 };
        s.held = "none";
        for (let i = 0; i < 40; i++) {
          rig.begin();
          rig.commit();
          m.update(DT, 0);
        }
      }
      if (process.env.SHOP_HANDS) console.log(`${id}\n  ${report.join("\n  ")}`);
      m.root.dispose();
      expect(problems, `${id}:\n  ${report.join("\n  ")}`).toEqual([]);
    }, 240000);
  }
});

/** The customer, walking straight where the brain sends her. */
class Stand implements CustomerBody {
  x = 0;
  z = -500;
  tx: number | null = null;
  tz = 0;
  log: string[] = [];
  walkTo(x: number, z: number) {
    if (Math.hypot(x - this.x, z - this.z) < 1e-4) return void (this.tx = null);
    this.tx = x;
    this.tz = z;
  }
  arrived() {
    return this.tx === null;
  }
  appear(x: number, z: number) {
    this.x = x;
    this.z = z;
    this.tx = null;
  }
  vanish() {
    this.tx = null;
    this.z = -500;
  }
  face() {}
  say() {}
  gesture(_g: Gesture) {}
  step(dt: number, speed = 1.1) {
    if (this.tx === null) return;
    const dx = this.tx - this.x, dz = this.tz - this.z;
    const d = Math.hypot(dx, dz);
    if (d <= speed * dt) {
      this.x = this.tx;
      this.z = this.tz;
      this.tx = null;
      return;
    }
    this.x += (dx / d) * speed * dt;
    this.z += (dz / d) * speed * dt;
  }
}

/** The keeper's real body, walked in a straight line and turned smoothly where the brain sends him. */
class KeeperBody implements Body {
  tx: number | null = null;
  tz = 0;
  speed = 0;
  wantYaw: number | null = null;
  constructor(readonly m: PersonModel) {}
  get x() {
    return this.m.root.position.x;
  }
  get z() {
    return this.m.root.position.z;
  }
  walkTo(x: number, z: number) {
    if (Math.hypot(x - this.x, z - this.z) < 1e-4) return void (this.tx = null);
    this.tx = x;
    this.tz = z;
  }
  arrived() {
    return this.tx === null;
  }
  appear(x: number, z: number, yaw: number) {
    this.m.root.position.set(x, 0.05, z);
    this.m.root.rotation.y = yaw;
  }
  vanish() {}
  face(x: number, z: number) {
    this.wantYaw = Math.atan2(x - this.x, z - this.z);
  }
  say() {}
  step(dt: number) {
    const p = this.m.root.position;
    if (this.tx !== null) {
      const dx = this.tx - p.x, dz = this.tz - p.z;
      const d = Math.hypot(dx, dz);
      // as an Npc walks: picks up speed, and slows to a stop on its mark
      const v = Math.max(0.15, Math.min(1.05, this.speed + 2.5 * dt, Math.sqrt(2 * 2.5 * d)));
      this.wantYaw = Math.atan2(dx, dz);
      if (d <= v * dt) {
        p.x = this.tx;
        p.z = this.tz;
        this.tx = null;
        this.speed = 0;
      } else {
        p.x += (dx / d) * v * dt;
        p.z += (dz / d) * v * dt;
        this.speed = v;
      }
    } else this.speed = 0;
    if (this.wantYaw !== null) {
      let a = this.wantYaw - this.m.root.rotation.y;
      while (a > Math.PI) a -= 2 * Math.PI;
      while (a < -Math.PI) a += 2 * Math.PI;
      this.m.root.rotation.y += Math.sign(a) * Math.min(Math.abs(a), dt * 4);
    }
  }
}

describe("a whole deal on the real body", () => {
  it("Kantilal-bhai serves a customer start to finish: every step ends, the hands never snap", async () => {
    const m = await body("shop_halfshirt");
    const kb = new KeeperBody(m);
    const cust = new Stand();
    let seed = 7;
    const R = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const bz = new Bazaar({ shops: ["kirana"], people: [], rng: R });
    const s = bz.shop("kirana")!;
    s.body = kb;
    const c = bz.addCustomer({ kind: "ben", name: "Sharda-ben", door: 1, regular: ["kirana"] }, cust);
    c.cool = 0.5;
    bz.player = { x: -2, z: -90 };
    const rig = new PujaRig(m);
    const npc = {
      position: m.root.position,
      get yaw() {
        return m.root.rotation.y;
      },
      model: m,
    };
    // the palm in the body's own frame: the body's walk and turn carry the arm with them, and are not a snap
    const rel = (side: 0 | 1) => {
      const pn = side ? m.palmR : m.palmL;
      m.root.computeWorldMatrix(true);
      pn.computeWorldMatrix(true);
      return Vector3.TransformCoordinates(pn.getAbsolutePosition(), m.root.getWorldMatrix().clone().invert());
    };
    let last: [Vector3, Vector3] | null = null;
    let lastV: [Vector3, Vector3] | null = null;
    let worst = 0, worstAt = "";
    let kick = 0, kickAt = "";
    let lastKind = "";
    const kinds: string[] = [];
    const t0 = 10.5;
    for (let i = 0; i < 200 / DT; i++) {
      bz.update(DT, t0);
      kb.step(DT);
      cust.step(DT);
      rig.begin();
      keeperHands({ s, rig, npc }, s.act, s.actT, DT);
      rig.commit();
      m.update(DT, kb.speed);
      if (s.act.kind !== lastKind) kinds.push((lastKind = s.act.kind));
      const now: [Vector3, Vector3] = [rel(0), rel(1)];
      if (last && i > 30) {
        const vel: [Vector3, Vector3] = [now[0].subtract(last[0]).scale(1 / DT), now[1].subtract(last[1]).scale(1 / DT)];
        if (lastV)
          for (const side of [0, 1] as const) {
            // a snap: the hand's velocity changing at once (a jump to full speed in one frame)
            const a = Vector3.Distance(vel[side], lastV[side]) / DT;
            if (a > kick) (kick = a), (kickAt = `${side ? "right" : "left"} palm in ${s.act.kind} (after ${kinds[kinds.length - 2]}, ${s.actT.toFixed(2)} s in) at ${(i * DT).toFixed(2)} s`);
          }
        lastV = vel;
        for (const side of [0, 1] as const) {
          // the palm against the body (the body's own turn takes the arm round with it: a turn of the root is not a snap)
          const v = Vector3.Distance(now[side], last[side]) / DT;
          if (v > worst) (worst = v), (worstAt = `${side ? "right" : "left"} palm in ${s.act.kind} (after ${kinds[kinds.length - 2]}, ${s.actT.toFixed(2)} s in) at ${(i * DT).toFixed(2)} s`);
        }
      }
      last = now;
      if (c.log.includes("bye") && s.chain.length === 0 && s.act.kind === "idle" && s.actT > 1) break;
    }
    const stuck = s.events.filter((e) => e.what.startsWith("stuck"));
    m.root.dispose();
    expect(c.log, `deal: ${c.log.join(" ")}`).toEqual(expect.arrayContaining(["greet", "ask", "fetch", "take", "total", "bye"]));
    expect(stuck, `steps: ${kinds.join(" > ")}`).toEqual([]);
    // an arm's fastest natural swing is about 3 m/s at the hand; a snap is a jump of centimetres in a frame (> 6 m/s)
    if (process.env.SHOP_HANDS) console.log(`fastest ${worst.toFixed(2)} m/s (${worstAt}); sharpest ${kick.toFixed(0)} m/s² (${kickAt})`);
    expect(worst, `fastest palm ${worst.toFixed(2)} m/s (${worstAt}); steps: ${kinds.join(" > ")}`).toBeLessThan(3.5);
    // and no hand jerks off at once: a hand taken up or let go may start briskly (the body eases its joints at a fixed
    // rate, so a new pose starts at its fastest: measured ~75 m/s², 1.2 m/s gained in a frame, position unbroken), but
    // a hand stopping dead against a limit or a target jumping was 144 and more
    expect(kick, `sharpest ${kick.toFixed(0)} m/s² (${kickAt})`).toBeLessThan(95);
  }, 240000);
});

describe("Arjun's hands at a counter (his own body)", () => {
  it("the garland, the note, the phone at the QR, the chai sipped and the glass handed back: held, not sunk", async () => {
    const m = await body("arjun");
    const bz = new Bazaar({ shops: ["chai"], people: [], rng: () => 0.5 });
    const s = bz.shop("chai")!;
    const d = s.def;
    const mid = serveV(d);
    // where Arjun stands to be served, facing the counter; the keeper behind it
    const at = toWorld(d, SPOT_U + 0.25, mid);
    m.root.position.set(at.x, 0.05, at.z);
    m.root.rotation.y = outYaw(d) + Math.PI;
    const kp = toWorld(d, STRIP_U, mid);
    s.body = { x: kp.x, z: kp.z } as unknown as Body;
    const A: ArjunAtCounter = { m, rig: new PujaRig(m), has: "none", hasT: 0 };
    const meet = { u: SPOT_U - 0.25, v: mid, h: 1.05 };
    const steps: { act: Act; keeper: Held; his: Held; held: Exclude<Held, "none" | "crate">; from: number; to: number; tilt: number; t?: number }[] = [
      { act: { kind: "handover", t: 1.5, at: meet }, keeper: "garland", his: "none", held: "garland", from: 0.75, to: 1, tilt: 35 },
      { act: { kind: "takeMoney", t: 1.4, at: meet }, keeper: "none", his: "none", held: "note", from: 0.2, to: 0.48, tilt: 999 },
      { act: { kind: "checkUpi", t: 2.6, at: meet }, keeper: "phone", his: "none", held: "phone", from: 0.3, to: 0.75, tilt: 999 },
      // the sip tips the glass to the lips (37° asked of the wrist, a little more as the arm comes up): over two sips
      { act: { kind: "boil", t: 6.5, at: meet }, keeper: "scoop", his: "glass", held: "glass", from: 0.05, to: 1, tilt: 60 },
      { act: { kind: "takeGlass", t: 1.5, at: meet }, keeper: "none", his: "glass", held: "glass", from: 0.15, to: 0.48, tilt: 35 },
    ];
    const problems: string[] = [];
    const report: string[] = [];
    for (const c of steps) {
      s.act = c.act;
      s.held = c.keeper;
      s.arjunHas = c.his;
      const how = HOLD[c.held] === "fist" ? "fist" : HOLD[c.held] === "pinch" ? "pinch" : "palm";
      const prop = new TransformNode("prop", scene);
      prop.rotationQuaternion = new Quaternion();
      const shape = sdfOf(c.held);
      let pen = 0, penAt = "", tilt = 0, n = 0;
      const far: Record<string, number> = {};
      const N = Math.round(c.act.t / DT);
      for (let i = 0; i < N; i++) {
        s.actT = i * DT;
        A.rig.begin();
        const held = arjunHands(A, s, DT);
        A.rig.commit();
        m.update(DT, 0);
        const p = i / N;
        if (p < c.from || p > c.to || i % 2) continue;
        if (held !== c.held) {
          problems.push(`${c.act.kind}: ${held} in his hand at ${p.toFixed(2)}, wanted the ${c.held}`);
          break;
        }
        const f = handFrame(m, 1, how);
        if (!f) throw new Error("no finger bones");
        seat(prop, f, how);
        prop.computeWorldMatrix(true);
        const h = measureSkin(sideOf(skinHands(m), 1), shape, prop.getWorldMatrix());
        n++;
        if (h.pen > pen) (pen = h.pen), (penAt = `${h.penAt} at ${p.toFixed(2)}`);
        for (const [dg] of need(how)) far[dg] = Math.max(far[dg] ?? -1, h.gap[dg] ?? 1);
        if (how === "palm") tilt = Math.max(tilt, Math.acos(Math.min(1, f.axis.y)) * 57.3);
      }
      prop.dispose();
      const tag = `${c.act.kind} with the ${c.held}`;
      report.push(`${tag}: ${n} frames, pen ${(pen * 100).toFixed(1)} cm (${penAt}), tilt ${tilt.toFixed(0)}°, ${need(how).map(([dg]) => `${dg} ${((far[dg] ?? 0) * 100).toFixed(1)}`).join(", ")}`);
      if (!n) problems.push(`${tag}: never measured`);
      if (pen > PEN_HELD) problems.push(`${tag}: ${(pen * 100).toFixed(1)} cm into ${penAt}`);
      if (how === "palm" && tilt > c.tilt) problems.push(`${tag}: the palm ${tilt.toFixed(0)}° off facing up`);
      for (const [dg, lim] of need(how)) if ((far[dg] ?? 1) > lim) problems.push(`${tag}: ${dg} ${((far[dg] ?? 1) * 100).toFixed(1)} cm off`);
    }
    // (and the hand reached the counter: at the height of the handover his palm is out over it)
    if (process.env.SHOP_HANDS) console.log(`arjun\n  ${report.join("\n  ")}`);
    m.root.dispose();
    expect(problems, `arjun:\n  ${report.join("\n  ")}`).toEqual([]);
  }, 240000);
});
