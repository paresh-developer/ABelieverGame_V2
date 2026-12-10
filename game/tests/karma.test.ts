import { describe, expect, it, vi } from "vitest";
import { DHYANA_MAX_SH, KarmaSystem, type DharmaConfig } from "../src/karma/KarmaSystem";
import rulesJson from "../src/karma/dharmaRules.json";

const config = rulesJson as DharmaConfig;

describe("KarmaSystem", () => {
  it("starts at the configured spiritual health", () => {
    const k = new KarmaSystem(config);
    expect(k.sh).toBe(30);
    expect(k.state.ledger).toHaveLength(0);
  });

  it("applies punya, paap and SH from a rule and writes the ledger", () => {
    const k = new KarmaSystem(config);
    const e = k.apply("wallet_return", 10);
    expect(e).not.toBeNull();
    expect(k.sh).toBe(42);
    expect(k.state.punya).toBe(15);
    expect(k.state.ledger[0]).toMatchObject({ ruleId: "wallet_return", sh: 12, time: 10 });
  });

  it("adds calm dhyana breaths to one ledger line per sitting", () => {
    const k = new KarmaSystem(config);
    k.breathe(5, 6);
    k.breathe(5, 15);
    k.breathe(5, 24);
    expect(k.sh).toBe(33);
    expect(k.state.ledger).toHaveLength(1);
    expect(k.state.ledger[0]).toMatchObject({ ruleId: "dhyana", sh: 3, punya: 3 });
    k.breathe(100, 101); // a new sitting starts a new line
    expect(k.state.ledger).toHaveLength(2);
    expect(k.sh).toBe(34);
    for (let i = 0; i < 20; i++) k.breathe(200, 201 + i);
    expect(k.sh).toBe(30 + DHYANA_MAX_SH); // meditation alone cannot earn the Aashirvad
  });

  it("does not repeat once-only deeds", () => {
    const k = new KarmaSystem(config);
    k.apply("bell_ring", 1);
    expect(k.apply("bell_ring", 100)).toBeNull();
    expect(k.state.ledger).toHaveLength(1);
  });

  it("respects cooldowns", () => {
    const k = new KarmaSystem(config);
    expect(k.apply("honk_temple", 0)).not.toBeNull();
    expect(k.apply("honk_temple", 5)).toBeNull();
    expect(k.apply("honk_temple", 16)).not.toBeNull();
    expect(k.state.paap).toBe(12);
  });

  it("clamps SH to 0..100 and records the real change", () => {
    const k = new KarmaSystem({ ...config, startSH: 5 });
    const e = k.apply("wallet_keep", 0)!;
    expect(k.sh).toBe(0);
    expect(e.sh).toBe(-5);

    const k2 = new KarmaSystem({ ...config, startSH: 95 });
    k2.apply("wallet_return", 0);
    expect(k2.sh).toBe(100);
  });

  it("notifies listeners", () => {
    const k = new KarmaSystem(config);
    const fn = vi.fn();
    k.onDeed(fn);
    k.apply("cow_feed", 3);
    expect(fn).toHaveBeenCalledOnce();
    expect(fn.mock.calls[0][0].ruleId).toBe("cow_feed");
  });

  it("reports blessing and low states from thresholds", () => {
    const k = new KarmaSystem(config);
    expect(k.blessed).toBe(false);
    k.apply("wallet_return", 0);
    k.apply("dadi_help", 0);
    k.apply("cow_feed", 0);
    expect(k.sh).toBe(56);
    k.apply("sadhu_offer", 0);
    expect(k.blessed).toBe(true);

    const bad = new KarmaSystem(config);
    bad.apply("wallet_keep", 0);
    expect(bad.low).toBe(true);
  });

  it("gives a verdict and survives save/load", () => {
    const k = new KarmaSystem(config);
    k.apply("wallet_keep", 0);
    k.apply("chai_steal", 1);
    expect(k.verdict().title).toBe("Lost in Maya");
    const saved = JSON.parse(JSON.stringify(k.state));
    const k2 = new KarmaSystem(config);
    k2.load(saved);
    expect(k2.state.paap).toBe(28);
    expect(k2.apply("chai_steal", 2)).toBeNull();
  });

  it("throws on unknown rules", () => {
    const k = new KarmaSystem(config);
    expect(() => k.apply("nope", 0)).toThrow();
  });

  it("every rule in the JSON is well formed", () => {
    for (const r of config.rules) {
      expect(r.id).toMatch(/^[a-z_]+$/);
      expect(r.label.length).toBeGreaterThan(5);
      expect(r.punya === 0 || r.paap === 0).toBe(true);
      expect(Math.sign(r.sh)).toBe(r.punya > 0 ? 1 : -1);
    }
  });
});
