import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { voiceKey, voiceProfile } from "../src/audio/Voice";
import RECORDED from "../src/audio/voiceLines.json";
import { tr } from "../src/i18n/lang";
import { ARJUN, panchang, sankalpa } from "../src/puja/Panchang";
import { PANCHAMRIT, SHUDDHODAKA, STEPS } from "../src/puja/PujaData";

/**
 * The puja's mantras are said in the speaker's own recorded voice (scripts/voice/make_voices.py), never left to the
 * device's voice: in English that was an English voice reading the transliteration ("Om prithvi tvaya…"), the
 * complaint about Pandit-ji's voice during the puja. A mantra is Sanskrit in every language, so it is recorded once,
 * from the Devanagari, and PujaScene passes the Devanagari whenever a recording exists.
 */
const rec = new Set(RECORDED as string[]);
const has = (who: string, text: string) => rec.has(voiceKey(`${voiceProfile(who).voice}|${text}`));
/** (the tests run from game/) */
const SRC = "src";

describe("the puja's mantras, in the speaker's recorded voice", () => {
  it("Pandit-ji says every step's mantra and every bath of the abhishek", () => {
    const steps = STEPS.filter((s) => s.mantra && !has("Pandit-ji", s.mantra)).map((s) => s.id);
    expect(steps).toEqual([]);
    const baths = [...PANCHAMRIT, SHUDDHODAKA].filter((b) => !has("Pandit-ji", b.dev)).map((b) => b.lat);
    expect(baths).toEqual([]);
  });

  it("the sankalpa on every day of the next years: today's year, month, paksha, tithi and day, in its pieces", () => {
    const missing = new Set<string>();
    for (let d = new Date(2026, 0, 1); d < new Date(2032, 0, 1); d.setDate(d.getDate() + 1)) {
      for (const full of [true, false]) {
        const sk = sankalpa(panchang(d), { ...ARJUN, full });
        // the pieces make up the whole resolve the panel shows
        expect(sk.parts.join(" ")).toBe(sk.mantra);
        for (const p of sk.parts) if (!has("Pandit-ji", p)) missing.add(p);
      }
    }
    expect([...missing]).toEqual([]);
  });

  it("the story's own pujas: each step in its speaker's voice (Arjun alone, Pappa on the phone)", () => {
    const missing: string[] = [];
    for (const f of readdirSync(`${SRC}/story`).filter((n) => n.endsWith(".ts"))) {
      const src = readFileSync(`${SRC}/story/${f}`, "utf8");
      for (const m of src.matchAll(/runCustom\(\{\s*ids:\s*\[(.*?)\]([\s\S]*?)speaker:\s*"([^"]+)"/g)) {
        const who = m[3].startsWith("Pappa") ? "Pandit-ji" : m[3];
        for (const id of [...m[1].matchAll(/"(\w+)"/g)].map((x) => x[1])) {
          const s = STEPS.find((x) => x.id === id)!;
          if (s.mantra && !has(who, s.mantra)) missing.push(`${f} ${who}: ${id}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });

  it("the havan's acharya says every Svaha in his own voice, in every language", () => {
    const src = readFileSync(`${SRC}/activity/TempleLife.ts`, "utf8");
    const lines = [...src.match(/const MANTRAS\s*=\s*\[(.*?)\];/s)![1].matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]);
    expect(lines.length).toBeGreaterThan(0);
    const missing = lines.flatMap((en) => (["en", "hi", "gu"] as const).map((l) => tr(en, l)).filter((t) => !has("Acharya-ji", t)));
    expect(missing).toEqual([]);
  });
});
