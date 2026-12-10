import { describe, expect, it } from "vitest";
import { gujaratiToDevanagari, tr } from "../src/i18n/lang";
import { STRINGS } from "../src/i18n/strings";

describe("dialogue translation", () => {
  it("returns English unchanged", () => {
    expect(tr("Har Har Mahadev.", "en")).toBe("Har Har Mahadev.");
  });

  it("translates to Hindi and Gujarati", () => {
    expect(tr("Ram Ram!", "hi")).toBe("राम राम!");
    expect(tr("Ram Ram!", "gu")).toBe("રામ રામ!");
  });

  it("keeps rupee amounts when matching a {n} entry", () => {
    const en = "Take this ₹150. Buy the garlands from Kamla-ben and ghee from Gopal-bhai, and be back before the sun sets.";
    expect(tr(en, "hi")).toContain("₹150");
    expect(tr(en, "gu")).toContain("₹150");
  });

  it("falls back to English for unknown text", () => {
    expect(tr("Something new", "gu")).toBe("Something new");
  });

  it("every entry has both languages in the right script", () => {
    for (const [en, t] of Object.entries(STRINGS)) {
      expect(t.hi, en).toMatch(/[ऀ-ॿ]/);
      expect(t.gu, en).toMatch(/[઀-૿]/);
    }
  });

  it("shifts Gujarati letters into Devanagari for the Hindi voice", () => {
    expect(gujaratiToDevanagari("રામ")).toBe("राम");
    expect(gujaratiToDevanagari("ૐ નમઃ શિવાય")).toBe("ॐ नमः शिवाय");
  });
});
