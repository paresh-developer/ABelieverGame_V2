import { describe, expect, it } from "vitest";
import { CHAPTER2, SCENES } from "../src/story/chapter2";
import { DayClock, clockText, dayPart, skyDials, sunAt } from "../src/story/DayClock";
import { QuestLog } from "../src/story/Quests";
import rules from "../src/karma/dharmaRules.json";

describe("day clock", () => {
  it("runs a game hour a real minute by day, faster in the deep night", () => {
    const c = new DayClock();
    c.running = true;
    c.setHour(10);
    c.tick(60);
    expect(c.hour).toBeCloseTo(11);
    c.setHour(1);
    c.tick(60);
    expect(c.hour).toBeCloseTo(4);
  });

  it("rolls over midnight into the next day, and sleeps to the next morning", () => {
    const c = new DayClock();
    c.running = true;
    c.setHour(23.9);
    c.tick(30);
    expect(c.day).toBe(2);
    expect(c.hour).toBeLessThan(1.5);
    c.setHour(21);
    c.sleepUntil(4 + 50 / 60);
    expect(c.day).toBe(3);
    expect(clockText(c.min)).toBe("4:50 am");
  });

  it("stands still until Mission 1 is over", () => {
    const c = new DayClock();
    c.tick(600);
    expect(c.hour).toBe(19.5);
  });

  it("puts the sun east in the morning, high in the south at noon, west at dusk, under at night", () => {
    const m = sunAt(8);
    expect(m.elev).toBeGreaterThan(5);
    expect(m.az).toBeLessThan(150);
    const n = sunAt(12.5);
    expect(n.elev).toBeGreaterThan(40);
    expect(Math.abs(n.az - 180)).toBeLessThan(10);
    expect(sunAt(18).az).toBeGreaterThan(230);
    expect(sunAt(0).elev).toBeLessThan(-30);
    expect(skyDials(sunAt(0).elev).night).toBe(1);
    expect(skyDials(sunAt(12).elev)).toEqual({ p: 0, night: 0 });
  });

  it("names the parts of the day", () => {
    expect(dayPart(5)).toBe("dawn");
    expect(dayPart(9)).toBe("morning");
    expect(dayPart(13)).toBe("noon");
    expect(dayPart(18)).toBe("dusk");
    expect(dayPart(23)).toBe("night");
  });
});

describe("quest engine", () => {
  it("plays Chapter 2 step by step, writing a diary page and a town change per milestone", () => {
    const q = new QuestLog([CHAPTER2]);
    const ev = q.begin("ch2");
    expect(ev[0]).toMatchObject({ kind: "chapter" });
    expect(q.step?.id).toBe("home");
    let pages = 0;
    for (let i = 0; i < 40 && q.active; i++) {
      const out = q.advance(2, "Pausha shukla Ekadashi");
      pages += out.filter((e) => e.kind === "milestone").length;
    }
    expect(q.active).toBe(false);
    expect(pages).toBe(CHAPTER2.milestones.length);
    expect(q.state.diary).toHaveLength(5);
    expect(q.finished("ch2")).toBe(true);
    expect(q.has("darshan_for_all")).toBe(true);
    expect(q.has("arjun_maharaj")).toBe(true);
    // a finished chapter does not begin again
    expect(q.begin("ch2")).toEqual([]);
  });

  it("keeps its place through a save", () => {
    const q = new QuestLog([CHAPTER2]);
    q.begin("ch2");
    q.advance(1, "x");
    q.advance(1, "x");
    const saved = JSON.parse(JSON.stringify(q.save()));
    const r = new QuestLog([CHAPTER2]);
    r.load(saved);
    expect(r.step?.id).toBe(q.step?.id);
    expect(r.progress()).toEqual(q.progress());
  });

  it("has a scene for every step, and a karma rule for every deed the scenes use", () => {
    for (const m of CHAPTER2.milestones) for (const s of m.steps) if (s.scene) expect(SCENES[s.scene], s.scene).toBeTypeOf("function");
    const ids = new Set(rules.rules.map((r) => r.id));
    const src = Object.values(SCENES).map((f) => f.toString()).join("\n");
    for (const m of src.matchAll(/deed\("([a-z_]+)"\)/g)) expect(ids.has(m[1]), m[1]).toBe(true);
  });
});
