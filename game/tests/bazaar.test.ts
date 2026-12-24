/**
 * The bazaar's shops, headless (src/world/bazaar.ts): a whole day of Ratnapur's market street with stand-in bodies that
 * walk in straight lines exactly where the bazaar sends them (the game's Npcs add their own sidestepping on top).
 * Checked every frame:
 *  - nobody stands or walks inside a counter, a wall, the crates, the sacks, the shelves or a shut shutter;
 *  - customers never stand inside each other, nor the keepers or the helper boy outside their counters;
 *  - every keeper's day runs whole: down from the flats, shutter unlocked and lifted, crates out, agarbatti and pranam,
 *    lunch with the shutter half down (where they take one), the tube light at dusk, crates in, shutter down and locked;
 *  - every chain of steps finishes (no walk held up past its limit, no deal left hanging), and every customer who came
 *    down got home again;
 *  - a deal goes in order: greet, ask, fetch, weigh (loose goods), pack, hand over, total, pay, bye; regulars are greeted
 *    by name; a finished item gets a substitute; "kuch aur?" is asked; notes, coins, UPI and the khata are all seen, so
 *    are change and toffees, light haggling, restocking from the back, the supplier's call and the boy's errand;
 *  - Arjun steps up: the keeper is his, the customers wait their turn, the parcel reaches his hand;
 *  - far from Arjun nobody comes down; a jump of the clock (sleep) puts every shop straight into its hour's state.
 */
import { describe, expect, it } from "vitest";
import {
  BODY_R, Bazaar, COUNTER, type CustomerBody, type Gesture, PEOPLE, SHOPS, type Body, type Shop, boxDist, solids, toLocal, type P,
} from "../src/world/bazaar";

const DT = 1 / 30;

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

class Stand implements CustomerBody {
  x = 0;
  z = -500;
  visible = false;
  tx: number | null = null;
  tz = 0;
  said: string[] = [];
  g: Gesture = "none";
  constructor(readonly name: string, readonly speed = 1.2) {}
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
    this.visible = true;
    this.tx = null;
  }
  vanish() {
    this.visible = false;
    this.tx = null;
    this.z = -500 - Math.random();
  }
  face() {}
  say(t: string) {
    this.said.push(t);
  }
  gesture(g: Gesture) {
    this.g = g;
  }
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
    this.x += (dx / d) * this.speed * dt;
    this.z += (dz / d) * this.speed * dt;
  }
}

interface World {
  bz: Bazaar;
  bodies: Stand[];
  keepers: Map<Shop, Stand>;
  boys: Map<Shop, Stand>;
}

function makeWorld(seed: number, player: P = { x: 0, z: -78 }): World {
  const bz = new Bazaar({ rng: rng(seed) });
  const bodies: Stand[] = [];
  PEOPLE.forEach((p, i) => {
    const b = new Stand(p.name, [1.2, 0.95, 1.3, 1.45][i % 4]);
    bodies.push(b);
    bz.addCustomer(p, b);
  });
  const keepers = new Map<Shop, Stand>();
  const boys = new Map<Shop, Stand>();
  for (const s of bz.shops) {
    const k = new Stand(s.def.keeper, 1.0);
    keepers.set(s, k);
    s.body = k;
    if (s.def.boy) {
      const b = new Stand("Chhotu", 1.3);
      boys.set(s, b);
      s.boyBody = b;
    }
  }
  bz.player = player;
  return { bz, bodies, keepers, boys };
}

/** Everything solid at every shop now (as the shop stands: crates out or in, shutter up or down). */
function allSolids(bz: Bazaar) {
  return bz.shops.flatMap((s) => solids(s.def, { crates: s.crates === "out" ? "out" : "in", shutter: s.shutter }).map((b) => ({ s, b })));
}

function check(w: World, problems: Map<string, string>, t: number) {
  const { bz } = w;
  const note = (k: string, msg: string) => problems.has(k) || problems.set(k, msg);
  const sol = allSolids(bz);
  const people: { name: string; x: number; z: number; keeper?: Shop }[] = [];
  for (const c of bz.customers) if (c.state !== "home" && c.state !== "in" && (c.body as Stand).visible) people.push({ name: c.name, x: c.body.x, z: c.body.z });
  for (const s of bz.shops) {
    const k = w.keepers.get(s)!;
    if (s.present && k.visible) people.push({ name: s.def.keeper, x: k.x, z: k.z, keeper: s });
    const b = w.boys.get(s);
    if (b?.visible) people.push({ name: "Chhotu", x: b.x, z: b.z });
  }
  for (const p of people) {
    for (const { s, b } of sol) {
      // a keeper's own room is his: only the boxes themselves count (he stands among them)
      const l = toLocal(s.def, p.x, p.z);
      const d = boxDist(b, l);
      if (d < BODY_R - 0.02) note(`solid:${p.name}:${s.id}:${b.what}`, `${p.name} ${((BODY_R - d) * 100).toFixed(0)} cm into ${s.id}'s ${b.what} at ${t.toFixed(1)} s (hour ${bz.hour.toFixed(2)})`);
    }
  }
  for (let i = 0; i < people.length; i++)
    for (let j = i + 1; j < people.length; j++) {
      const a = people[i], b = people[j];
      const d = Math.hypot(a.x - b.x, a.z - b.z);
      // a keeper behind his counter and a customer in front of it are a counter apart (the counter is checked above)
      if (d < 2 * BODY_R - 0.02 && process.env.BAZAAR_DBG === "touch") console.log(t.toFixed(2), a.name, a.x.toFixed(2), a.z.toFixed(2), b.name, b.x.toFixed(2), b.z.toFixed(2), JSON.stringify(bz.customers.find((c) => c.name === a.name || c.name === b.name)?.goal), JSON.stringify(bz.shops.find((s) => s.boyOut)?.boyGoal));
      if (d < 2 * BODY_R - 0.02) note(`touch:${[a.name, b.name].sort().join("+")}`, `${a.name} and ${b.name} ${(d * 100).toFixed(0)} cm apart at ${t.toFixed(1)} s (hour ${bz.hour.toFixed(2)})`);
    }
}

/** Play the street from `h0` to `h1` (one game hour a real minute, as the DayClock by day). */
function play(w: World, h0: number, h1: number, each?: (t: number) => void) {
  const steps = Math.round(((h1 - h0) * 60) / DT);
  for (let i = 0; i < steps; i++) {
    const t = i * DT;
    w.bz.update(DT, h0 + t / 60);
    for (const b of w.bodies) b.step(DT);
    for (const k of w.keepers.values()) k.step(DT);
    for (const b of w.boys.values()) b.step(DT);
    each?.(t);
  }
}

describe("the bazaar's shops", () => {
  it("runs a whole day: every keeper's routine whole, nobody inside anything or anyone, every chain finished", () => {
    const w = makeWorld(7);
    const problems = new Map<string, string>();
    const visits: { name: string; shop: string; log: string[] }[] = [];
    const out = new Map<number, number>(); // customer id -> time they came down
    play(w, 5.5, 24.4, (t) => {
      if (Math.round(t / DT) % 2 === 0) check(w, problems, t);
      for (const c of w.bz.customers) {
        if (c.state === "out" && !out.has(c.id)) out.set(c.id, t);
        if (c.state === "home" && out.has(c.id)) {
          const took = t - out.get(c.id)!;
          if (took > 240) problems.set(`slow:${c.name}`, `${c.name} took ${took.toFixed(0)} s to get home`);
          out.delete(c.id);
          visits.push({ name: c.name, shop: c.log.join(","), log: c.log.slice() });
        }
      }
    });
    const ev = (s: Shop) => s.events.map((e) => e.what);
    if (process.env.BAZAAR_DBG) for (const s of w.bz.shops) if (s.id === process.env.BAZAAR_DBG) console.log(s.events.filter((e) => !e.what.startsWith("act:walk")).map((e) => `${e.t.toFixed(1)} ${e.what}`).join("\n"), s.act, s.chain, s.serving, s.queue.map((c) => c.name + ":" + c.state + ":" + c.spot));
    for (const s of w.bz.shops) {
      const e = ev(s);
      const need = ["open:start", "shutter:up", "agarbatti", "open:done", "light:on", "close:start", "light:off", "shutter:down", "close:done"];
      if (s.def.crates) need.push("crates:out", "crates:in");
      if (s.def.lunch) need.push("lunch:start", "shutter:half", "lunch:end");
      for (const n of need) if (!e.includes(n)) problems.set(`day:${s.id}:${n}`, `${s.id}: never ${n} (${e.filter((x) => !x.startsWith("act:")).join(" ")})`);
      // the order of the day
      const order = ["open:start", "shutter:up", "open:done", "close:start", "shutter:down", "close:done"].map((n) => e.indexOf(n));
      if (order.some((x, i) => i && x < order[i - 1])) problems.set(`order:${s.id}`, `${s.id}: the day out of order ${order}`);
      for (const x of e) if (x.startsWith("stuck")) problems.set(`stuck:${s.id}`, `${s.id}: ${x}`);
      expect(s.phase, `${s.id} at the end of the day`).toBe("closed");
      expect(s.shutter, `${s.id}'s shutter at night`).toBe(0);
    }
    for (const e of w.bz.events) if (e.what.startsWith("stuck")) problems.set(`stuck:${e.who}`, `${e.who}: ${e.what} at ${e.t.toFixed(0)} s`);
    // every bought deal whole and in order
    const seq = ["greet", "ask", "fetch", "take", "total", "bye"];
    let bought = 0;
    for (const v of visits) {
      if (!v.log.includes("take")) continue;
      bought++;
      const idx = seq.map((x) => v.log.indexOf(x));
      if (idx.some((x, i) => x < 0 || (i && x < idx[i - 1]))) problems.set(`deal:${v.name}:${bought}`, `${v.name}: deal out of order: ${v.log.join(" ")}`);
      if (!v.log.some((x) => ["note", "coin", "upi", "khata"].includes(x))) problems.set(`pay:${v.name}:${bought}`, `${v.name}: never paid: ${v.log.join(" ")}`);
    }
    const all = visits.flatMap((v) => v.log);
    for (const n of ["note", "coin", "upi", "khata", "weigh", "pack", "upsell", "upsellYes", "haggleOk", "haggleNo", "out", "sub", "noBuy"]) if (!all.includes(n)) problems.set(`seen:${n}`, `never seen: ${n}`);
    if (!all.includes("toffee") && !all.includes("change")) problems.set("seen:change", "never any change given");
    const evs = w.bz.shops.flatMap(ev);
    for (const n of ["phone:supplier", "boy:delivered", "boy:back", "act:dust", "act:arrange", "act:write"]) if (!evs.some((x) => x.startsWith(n))) problems.set(`seen:${n}`, `never seen: ${n}`);
    if (process.env.BAZAAR_STATS) {
      console.log(`visits ${visits.length}, bought ${bought}`);
      const counts: Record<string, number> = {};
      for (const x of all) counts[x] = (counts[x] ?? 0) + 1;
      console.log(counts);
    }
    expect(bought, "deals in a day").toBeGreaterThan(25);
    expect([...problems.values()]).toEqual([]);
  }, 240000);

  it("a busy street through Mission 1's evening: about half the counters with someone at them, every shop selling", () => {
    for (const seed of [7, 11]) {
      const w = makeWorld(seed);
      let samples = 0;
      let serving = 0;
      const sold = new Set<string>();
      play(w, 17.4, 18.9, (t) => {
        if (Math.round(t / DT) % 30) return;
        samples++;
        for (const s of w.bz.shops) if (s.serving) (serving++, sold.add(s.id));
      });
      expect(serving / samples, `seed ${seed}: counters busy on average`).toBeGreaterThan(3);
      expect([...sold].sort(), `seed ${seed}: shops that served someone`).toEqual(w.bz.shops.map((s) => s.id).sort());
    }
  }, 240000);

  it("on other days too (other customers, other choices): never inside anything, never stuck", () => {
    const problems = new Map<string, string>();
    for (const seed of [11, 23, 42]) {
      const w = makeWorld(seed);
      play(w, 15.5, 19.5, (t) => Math.round(t / DT) % 3 === 0 && check(w, problems, t));
      for (const e of [...w.bz.events, ...w.bz.shops.flatMap((s) => s.events.map((x) => ({ ...x, who: s.id })))]) if (e.what.startsWith("stuck")) problems.set(`stuck:${seed}:${e.who}`, `seed ${seed}: ${e.who} ${e.what}`);
    }
    expect([...problems.values()]).toEqual([]);
  }, 240000);

  it("a regular is greeted by name, and the khata is written", () => {
    const w = makeWorld(5);
    const kirana = w.bz.shop("kirana")!;
    const said: string[] = [];
    const k = w.keepers.get(kirana)!;
    play(w, 8, 21);
    said.push(...k.said);
    expect(said.some((x) => /Sharda-ben|Jethalal-kaka/.test(x)), "a regular greeted by name").toBe(true);
    // the khata: a regular's purchase written against their name
    expect([...w.bz.shops].some((s) => s.khata.size > 0), "something written in a khata").toBe(true);
  }, 120000);

  it("Arjun steps up: the keeper is his, customers wait, the parcel reaches his hand", async () => {
    const w = makeWorld(3, { x: -8.4, z: -95 }); // at Jay Ambe Kirana's counter
    play(w, 10, 10.5);
    const kirana = w.bz.shop("kirana")!;
    // wait for the keeper to be free, then step up
    let tries = 0;
    while (!w.bz.canEngage("kirana") && tries++ < 3000) play(w, 10.5, 10.5 + DT / 60);
    expect(w.bz.canEngage("kirana")).toBe(true);
    expect(w.bz.engage("kirana")).toBe(true);
    const { total, handed } = w.bz.serveArjun("kirana", "khand");
    let gotTotal = false, gotHand = false;
    void total.then(() => (gotTotal = true));
    void handed.then(() => (gotHand = true));
    const problems = new Map<string, string>();
    for (let i = 0; i < 900 && !gotHand; i++) {
      play(w, 10.6, 10.6 + DT / 60, () => check(w, problems, i * DT));
      await Promise.resolve();
      if (kirana.serving !== "arjun") problems.set("served", `someone else served while Arjun was at the counter: ${String(kirana.serving && (kirana.serving as { name: string }).name)}`);
    }
    expect(gotTotal, "the total said").toBe(true);
    expect(gotHand, "the parcel in his hand").toBe(true);
    w.bz.arjunPays("kirana", "upi", 45);
    w.bz.release("kirana");
    play(w, 10.7, 10.8);
    expect(kirana.upi).toBe(45);
    expect([...problems.values()]).toEqual([]);
  }, 120000);

  it("Mission 1 at the counters: the garland sprinkled, the ghee ladled and weighed, the chai glass back and rinsed", async () => {
    for (const [id, item, x, z, want] of [
      ["flowers", "haar", -8.4, -73, ["sprinkle", "total", "handover"]],
      ["dairy", "ghee", 8.4, -85, ["scoop", "weigh", "pack", "total", "handover"]],
      ["chai", "chai", -8.4, -61, ["pour", "handover", "boil", "takeGlass", "rinse", "total"]],
    ] as const) {
      const w = makeWorld(5, { x, z });
      play(w, 17.3, 17.5);
      const s = w.bz.shop(id)!;
      let tries = 0;
      while (!w.bz.canEngage(id) && tries++ < 3000) play(w, 17.5, 17.5 + DT / 60);
      expect(w.bz.engage(id), id).toBe(true);
      const { total, handed } = w.bz.serveArjun(id, item);
      let gotTotal = false, gotHand = false;
      void total.then(() => (gotTotal = true));
      void handed.then(() => (gotHand = true));
      const kinds: string[] = [];
      const problems = new Map<string, string>();
      for (let i = 0; i < 1500 && !(gotHand && gotTotal); i++) {
        play(w, 17.6, 17.6 + DT / 60, () => check(w, problems, i * DT));
        await Promise.resolve();
        if (kinds[kinds.length - 1] !== s.act.kind) kinds.push(s.act.kind);
      }
      expect(gotTotal && gotHand, `${id}: ${kinds.join(" ")}`).toBe(true);
      // the steps in this order (others may come between: walks, turns)
      let k = 0;
      for (const a of kinds) if (a === want[k]) k++;
      expect(k, `${id} chain ${kinds.join(" ")}`).toBe(want.length);
      if (id === "chai") {
        // the glass came back before the bill: nothing left in Arjun's hand, his glass rinsed
        expect(s.arjunHas).toBe("none");
      } else expect(s.arjunHas).toBe(id === "flowers" ? "garland" : "tin");
      w.bz.arjunPays(id, "cash", item === "haar" ? 60 : item === "ghee" ? 120 : 10);
      w.bz.release(id);
      play(w, 17.7, 17.8);
      expect([...problems.values()], id).toEqual([]);
    }
  }, 240000);

  it("a customer's cutting chai: drunk at the stall, the glass handed back and rinsed before the next", () => {
    const w = makeWorld(11, { x: -8, z: -62 });
    let back = 0, rinse = 0;
    play(w, 7.5, 10.5);
    for (const c of w.bz.customers) {
      back += c.log.filter((e) => e === "glassBack").length;
      rinse += c.log.filter((e) => e === "rinse").length;
    }
    const chai = w.bz.shop("chai")!;
    expect(chai.sold, "chai sold").toBeGreaterThan(0);
    expect(back, "glasses back").toBeGreaterThan(0);
    expect(rinse).toBe(back);
  }, 120000);

  it("far from Arjun nobody comes down; the keepers keep their hours", () => {
    const w = makeWorld(9, { x: 0, z: 30 });
    play(w, 7.5, 10);
    expect(w.bz.customers.every((c) => c.state === "home")).toBe(true);
    expect(w.bz.shop("kirana")!.phase).toBe("open");
  }, 60000);

  it("a jump of the clock (sleeping at home) puts each shop straight into its state", () => {
    const w = makeWorld(4);
    play(w, 11, 11.2);
    w.bz.update(DT, 23.2);
    for (const s of w.bz.shops) {
      expect(s.phase, s.id).toBe("closed");
      expect(s.present).toBe(false);
    }
    w.bz.update(DT, 14);
    expect(w.bz.shop("kirana")!.phase).toBe("lunch");
    expect(w.bz.shop("kirana")!.shutter).toBeCloseTo(0.45);
    expect(w.bz.shop("sweets")!.phase).toBe("open");
    void COUNTER;
    void SHOPS;
    void ({} as Body);
  });
});
