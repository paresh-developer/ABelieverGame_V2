/**
 * The sabzi-wala's lane, headless (src/world/sabziLane.ts): its customers come out of their doors, are served (or only
 * ask) and go home, again and again, with stand-in bodies that walk in straight lines exactly where the lane sends them
 * (the game's Npcs add their own sidestepping on top). Checked every frame of a long afternoon:
 *  - nobody ever stands or walks inside the cart (bed and handles), whether it is standing or rolling;
 *  - people standing at the cart never stand inside each other or inside the vendor;
 *  - nobody gets stuck: every visit ends at their own door within a few minutes;
 *  - a visit that buys goes through the whole deal in order: ask, price, bargain, weigh, greens, pay, take, bye;
 *  - notes, coins and UPI are all seen, and so is someone who only asks and goes;
 *  - a call of "Sabziwale!" stops a rolling cart within a couple of seconds, and the cart never moves while anyone
 *    is at it;
 *  - the cow comes for the greens, is shooed (with a leaf) and goes back to her grass;
 *  - Arjun stepping up stops the cart and holds the vendor; standing in its way stops it short of him;
 *  - far from Arjun nobody comes out at all.
 */
import { describe, expect, it } from "vitest";
import { BODY_R, type Body, type CowBody, type Gesture, LANE, type P, SabziLane, SHRUBS, type VGesture } from "../src/world/sabziLane";

const DT = 1 / 30;
const CALLS = ["Shaak le lo!", "Sabzi le lo!"];

/** A seeded random, so every run is the same afternoon. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

class Stand implements Body {
  x = 0;
  z = 0;
  visible = false;
  tx: number | null = null;
  tz = 0;
  g: Gesture = "none";
  said: string[] = [];
  constructor(readonly speed = 1.25) {}
  walkTo(x: number, z: number) {
    this.tx = x;
    this.tz = z;
  }
  arrived() {
    return this.tx === null;
  }
  appear(x: number, z: number) {
    this.x = x;
    this.z = z;
    this.visible = true;
    this.tx = null;
  }
  vanish() {
    this.visible = false;
    this.tx = null;
  }
  face() {}
  say(t: string) {
    this.said.push(t);
  }
  gesture(g: Gesture) {
    this.g = g;
  }
  get walking() {
    return this.tx !== null;
  }
  /** as the lane's Npcs: straight at the target, and onto it (Laari's NpcBody finishes the last steps exactly) */
  step(dt: number) {
    if (this.tx === null) return;
    const dx = this.tx - this.x;
    const dz = this.tz - this.z;
    const d = Math.hypot(dx, dz);
    if (d <= this.speed * dt) {
      this.x = this.tx;
      this.z = this.tz;
      this.tx = null;
      return;
    }
    const s = this.speed * dt;
    this.x += (dx / d) * s;
    this.z += (dz / d) * s;
  }
}

class StandCow implements CowBody {
  x = 24.6;
  z = 10;
  tx: number | null = null;
  tz = 0;
  nibbling = false;
  ate = 0;
  roaming = true;
  goTo(x: number, z: number) {
    this.tx = x;
    this.tz = z;
  }
  arrived() {
    return this.tx === null;
  }
  face() {}
  nibble(on: boolean) {
    this.nibbling = on;
  }
  eat(s: number) {
    this.ate += s;
  }
  roam(on: boolean) {
    this.roaming = on;
  }
  step(dt: number) {
    if (this.tx === null) return;
    const dx = this.tx - this.x;
    const dz = this.tz - this.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.15) {
      this.tx = null;
      return;
    }
    const s = Math.min(d, 0.8 * dt);
    this.x += (dx / d) * s;
    this.z += (dz / d) * s;
  }
}

function makeLane(seed: number, player: P) {
  const lane = new SabziLane({ calls: CALLS, rng: rng(seed) });
  const bodies = { ben: new Stand(), kaka: new Stand(1.0), kid: new Stand(1.6) };
  for (const k of ["ben", "kaka", "kid"] as const) lane.addCustomer(k, bodies[k]);
  const cow = new StandCow();
  lane.cow = cow;
  const vendorSaid: string[] = [];
  const vendorG: VGesture[] = [];
  lane.vendor = { say: (t) => vendorSaid.push(t), gesture: (g) => vendorG.push(g) };
  const doors: string[] = [];
  lane.stage = { door: (z, open) => doors.push(`${z}:${open}`) };
  lane.player = player;
  return { lane, bodies, cow, vendorSaid, vendorG, doors };
}

function run(seed: number, minutes: number, player: P, each?: (lane: SabziLane, t: number) => void) {
  const w = makeLane(seed, player);
  const steps = Math.round((minutes * 60) / DT);
  for (let i = 0; i < steps; i++) {
    w.lane.update(DT);
    for (const b of Object.values(w.bodies)) b.step(DT);
    w.cow.step(DT);
    each?.(w.lane, i * DT);
  }
  return w;
}

describe("the sabzi-wala's lane", () => {
  it("serves customers all afternoon: nobody inside the cart or each other, nobody stuck, every deal whole", () => {
    let worstCart = Infinity;
    let worstPair = Infinity;
    let worstVendor = Infinity;
    let worstBush = Infinity;
    const since = new Map<string, number>();
    let longest = 0;
    let movedWhileHeld = 0;
    let lastZ = NaN;
    const visits: string[][] = [];
    const prevState = new Map<string, string>();
    const w = run(7, 25, { x: 24, z: 0 }, (lane, t) => {
      for (const c of lane.customers) {
        const b = c.body as Stand;
        // a visit: from the door out to the door in
        const was = prevState.get(c.kind);
        if (was === "home" && c.state !== "home") since.set(c.kind, t);
        if (was && was !== "home" && c.state === "home") {
          longest = Math.max(longest, t - (since.get(c.kind) ?? t));
          visits.push([...c.log]);
        }
        prevState.set(c.kind, c.state);
        if (!b.visible) continue;
        worstCart = Math.min(worstCart, lane.footprintDist(b));
        for (const sh of SHRUBS) worstBush = Math.min(worstBush, Math.hypot(b.x - sh.x, b.z - sh.z));
        if (lane.serveK >= 1 && !b.walking) worstVendor = Math.min(worstVendor, Math.hypot(b.x - lane.vendorX, b.z - lane.vendorZ));
        for (const o of lane.customers) {
          const ob = o.body as Stand;
          if (o === c || !ob.visible || b.walking || ob.walking) continue;
          worstPair = Math.min(worstPair, Math.hypot(b.x - ob.x, b.z - ob.z));
        }
      }
      // the cart rolls only when nobody is at it
      const atCart = lane.customers.some((c) => ["walk", "wait", "browse", "deal", "toCounter", "counter"].includes(c.state));
      if (atCart && !Number.isNaN(lastZ) && lane.z !== lastZ) movedWhileHeld++;
      lastZ = lane.z;
    });
    if (process.env.LANE_STATS) console.log({ worstCart, worstPair, worstVendor, worstBush, longest, visits: visits.length, bought: visits.filter((v) => v.includes("take")).length, asked: visits.filter((v) => v.includes("leaveAsked")).length, events: w.lane.events.length });
    expect(worstCart, "a customer's middle came this close to the cart").toBeGreaterThanOrEqual(BODY_R - 0.01);
    expect(worstPair, "two people standing at the cart this close").toBeGreaterThanOrEqual(0.55);
    expect(worstVendor, "a customer this close to the vendor").toBeGreaterThanOrEqual(0.55);
    expect(worstBush, "a customer walked into a garden shrub").toBeGreaterThanOrEqual(1.2);
    expect(movedWhileHeld, "frames the cart rolled with someone at it").toBe(0);
    expect(longest, "the longest visit (s)").toBeLessThan(150);

    // plenty of visits, each from the door and back to it
    expect(visits.length).toBeGreaterThanOrEqual(12);
    for (const v of visits) {
      expect(v[0]).toBe("out");
      expect(v[v.length - 1]).toBe("in");
    }
    for (const kind of ["ben", "kaka", "kid"] as const) {
      expect(w.lane.events.filter((e) => e.who === kind && e.what === "in").length, `${kind} visits`).toBeGreaterThanOrEqual(2);
    }
    // a deal in order
    const bought = visits.filter((v) => v.includes("take"));
    expect(bought.length).toBeGreaterThanOrEqual(6);
    for (const v of bought) {
      const order = ["ask", "weigh", "greens", "take", "bye"].map((s) => v.indexOf(s));
      expect(order.every((i) => i >= 0), v.join(",")).toBe(true);
      expect([...order].sort((a, b) => a - b)).toEqual(order);
      const paid = v.findIndex((s) => s.startsWith("pay"));
      expect(paid > order[2] && paid < order[3], v.join(",")).toBe(true);
    }
    for (const how of ["payNote", "payUpi", "payCoin"]) expect(visits.some((v) => v.includes(how)), how).toBe(true);
    expect(visits.some((v) => v.includes("leaveAsked")), "someone only asks").toBe(true);
    expect(visits.some((v) => v.includes("squeeze") && v.includes("bargain")), "tomatoes squeezed, a bargain struck").toBe(true);
    // the doors open for everyone going out and in, and close again
    expect(w.doors.filter((d) => d.endsWith(":true")).length).toBe(w.doors.filter((d) => d.endsWith(":false")).length);

    // the cow came for the greens, was shooed with a leaf, and went back to her grass
    const cow = w.lane.events.filter((e) => e.who === "cow").map((e) => e.what);
    expect(cow).toContain("nibble");
    const i = cow.indexOf("nibble");
    expect(cow.slice(i, i + 5)).toEqual(["nibble", "shoo", "eat", "go", "graze"]);
    expect(w.cow.ate).toBeGreaterThan(0);
    expect(w.vendorG).toContain("shoo");
    // he called his wares, pushed, weighed, poured
    for (const g of ["push", "call", "weigh", "pour", "greens", "takeMoney"] as VGesture[]) expect(w.vendorG, g).toContain(g);
    expect(w.vendorSaid.filter((s) => CALLS.includes(s)).length).toBeGreaterThan(10);
    // and went up and down the lane
    expect(w.lane.events.filter((e) => e.what === "turn").length).toBeGreaterThanOrEqual(1);
  });

  it("on a dozen other afternoons too: never inside the cart or each other, never stuck", () => {
    for (let seed = 101; seed <= 112; seed++) {
      let worstCart = Infinity;
      let worstPair = Infinity;
      let worstBush = Infinity;
      let longest = 0;
      const since = new Map<string, number>();
      let visits = 0;
      run(seed, 15, { x: 24, z: (seed % 5) * 15 - 30 }, (lane, t) => {
        for (const c of lane.customers) {
          const b = c.body as Stand;
          if (c.state !== "home") {
            if (!since.has(c.kind)) since.set(c.kind, t);
            longest = Math.max(longest, t - since.get(c.kind)!);
          } else if (since.delete(c.kind)) visits++;
          if (!b.visible) continue;
          worstCart = Math.min(worstCart, lane.footprintDist(b));
          for (const sh of SHRUBS) worstBush = Math.min(worstBush, Math.hypot(b.x - sh.x, b.z - sh.z));
          for (const o of lane.customers) {
            const ob = o.body as Stand;
            if (o !== c && ob.visible && !b.walking && !ob.walking) worstPair = Math.min(worstPair, Math.hypot(b.x - ob.x, b.z - ob.z));
          }
        }
      });
      expect(worstCart, `seed ${seed}: closest to the cart`).toBeGreaterThanOrEqual(BODY_R - 0.01);
      expect(worstPair, `seed ${seed}: two standing people`).toBeGreaterThanOrEqual(0.55);
      expect(worstBush, `seed ${seed}: closest to a garden shrub`).toBeGreaterThanOrEqual(1.2);
      expect(longest, `seed ${seed}: longest visit (s)`).toBeLessThan(150);
      expect(visits, `seed ${seed}: visits`).toBeGreaterThanOrEqual(5);
    }
  });

  it("stops for a call of 'Sabziwale!' within two seconds", () => {
    let hails = 0;
    let late = 0;
    let hailAt = -1;
    const w = run(11, 25, { x: 24, z: 0 }, (lane, t) => {
      const calling = lane.customers.some((c) => c.state === "hail");
      if (calling && hailAt < 0 && lane.moving) {
        hailAt = t;
        hails++;
      }
      if (hailAt >= 0 && !lane.moving) hailAt = -1;
      if (hailAt >= 0 && t - hailAt > 2) {
        late++;
        hailAt = -1;
      }
    });
    expect(hails, "calls to a rolling cart").toBeGreaterThanOrEqual(1);
    expect(late).toBe(0);
    expect(w.lane.events.some((e) => e.what === "stop:hail")).toBe(true);
  });

  it("keeps the cow and the customers apart, and the cow out of the cart", () => {
    let worst = Infinity;
    let inCart = Infinity;
    run(3, 30, { x: 24, z: 0 }, (lane) => {
      const cow = lane.cow as StandCow;
      if (lane.cowState !== "graze") {
        inCart = Math.min(inCart, lane.footprintDist(cow));
        for (const c of lane.customers) {
          const b = c.body as Stand;
          if (b.visible) worst = Math.min(worst, Math.hypot(b.x - cow.x, b.z - cow.z));
        }
      }
    });
    expect(worst).toBeGreaterThan(1.2);
    expect(inCart).toBeGreaterThan(0.45);
  });

  it("Arjun steps up: the cart stops and the vendor is his; in the cart's way, it stops short of him", () => {
    const w = makeLane(5, { x: 24, z: 0 });
    const L = w.lane;
    for (let i = 0; i < 200 && !L.moving; i++) L.update(DT);
    expect(L.moving).toBe(true);
    L.engage();
    expect(L.moving).toBe(false);
    for (let i = 0; i < 30 * 40; i++) {
      L.update(DT);
      for (const b of Object.values(w.bodies)) b.step(DT);
      expect(L.moving).toBe(false);
      expect(L.customers.some((c) => c.state === "deal" || c.state === "counter")).toBe(false);
    }
    L.release();
    let moved = false;
    for (let i = 0; i < 30 * 200 && !moved; i++) {
      L.update(DT);
      for (const b of Object.values(w.bodies)) b.step(DT);
      moved = L.moving;
    }
    expect(moved).toBe(true);

    // standing in the lane ahead of the rolling cart
    const v = makeLane(9, { x: 24, z: 0 });
    const M = v.lane;
    M.customers.length = 0; // (nobody else today)
    for (let i = 0; i < 30 * 30 && !M.moving; i++) M.update(DT);
    M.player = { x: LANE.X, z: M.z + M.dir * 3.2 };
    const before = M.z;
    let closest = Infinity;
    for (let i = 0; i < 30 * 20; i++) {
      M.update(DT);
      closest = Math.min(closest, M.footprintDist(M.player));
    }
    expect(M.z).not.toBe(before); // rolled up to him...
    expect(closest).toBeGreaterThan(0.9); // ...and stopped short
    expect(v.vendorSaid).toContain("Zara side dena, bhaiya!");
  });

  it("far from Arjun nobody comes out, and the cart still goes its rounds", () => {
    const w = run(2, 12, { x: 400, z: 400 });
    expect(w.lane.events.filter((e) => e.what === "out").length).toBe(0);
    expect(w.lane.events.filter((e) => e.what === "turn").length).toBeGreaterThanOrEqual(1);
    expect(w.vendorSaid.length).toBe(0); // (and he is not heard)
  });
});
