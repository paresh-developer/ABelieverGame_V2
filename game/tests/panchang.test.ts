import { describe, expect, it } from "vitest";
import { panchang, previousNewMoon, sankalpa } from "../src/puja/Panchang";
import { STEPS, stepsFor } from "../src/puja/PujaData";

describe("panchang", () => {
  it("knows Paush Purnima, 25 January 2024 (a Thursday)", () => {
    const p = panchang(new Date(2024, 0, 25));
    expect(p.tithi).toBe(15);
    expect(p.tithiName).toBe("Purnima");
    expect(p.month).toBe("Pausha");
    expect(p.vara).toBe("Guruvar");
    expect(p.samvat).toBe(2080);
  });

  it("finds the new moon of 11 January 2024 (11:57 UTC) to within an hour", () => {
    const nm = previousNewMoon(new Date(Date.UTC(2024, 0, 12, 1, 15)));
    expect(Math.abs(nm.getTime() - Date.UTC(2024, 0, 11, 11, 57))).toBeLessThan(3600000);
  });

  it("starts Chaitra at Gudi Padwa, 9 April 2024", () => {
    const p = panchang(new Date(2024, 3, 9));
    expect(p.month).toBe("Chaitra");
    expect(p.paksha).toBe("Shukla");
    expect(p.tithi).toBe(1);
  });

  it("turns the Gujarati year the day after Diwali 2024 (VS 2081 from 2 November)", () => {
    expect(panchang(new Date(2024, 9, 20)).samvat).toBe(2080);
    const ny = panchang(new Date(2024, 10, 2));
    expect(ny.month).toBe("Kartika");
    expect(ny.samvat).toBe(2081);
  });

  it("writes a sankalpa with today's date and Arjun's name", () => {
    const p = panchang(new Date(2024, 0, 25));
    const s = sankalpa(p, { name: "Arjun Sharma", nameDev: "अर्जुनशर्मा", gotra: "Bharadvaja", gotraDev: "भारद्वाज", full: true });
    expect(s.mantra).toContain("पौषमासे");
    expect(s.mantra).toContain("पूर्णिमातिथौ");
    expect(s.mantra).toContain("षोडशोपचार");
    expect(s.lat).toContain("Vikram Samvat 2080");
  });
});

describe("puja steps", () => {
  it("has the sixteen upacharas in order", () => {
    const n = STEPS.filter((s) => s.group === "upachara").map((s) => s.n);
    expect(n).toEqual(Array.from({ length: 16 }, (_, i) => i + 1));
  });
  it("short puja keeps the five offerings", () => {
    const ids = stepsFor("panch").map((s) => s.id);
    for (const id of ["gandha", "pushpa", "dhupa", "deepa", "naivedya"]) expect(ids).toContain(id);
  });
});
