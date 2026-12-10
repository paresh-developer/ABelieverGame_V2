import { describe, expect, it } from "vitest";
import { VehicleAudio } from "../src/audio/VehicleAudio";

describe("engine gearbox sound", () => {
  it("idles low and climbs inside first gear", () => {
    expect(VehicleAudio.rpm("car", 0, 0)).toBeCloseTo(0.18);
    expect(VehicleAudio.rpm("car", 4, 0)).toBeGreaterThan(VehicleAudio.rpm("car", 2, 0));
  });
  it("drops when it shifts up", () => {
    expect(VehicleAudio.rpm("car", 4.6, 0)).toBeLessThan(VehicleAudio.rpm("car", 4.4, 0));
    expect(VehicleAudio.rpm("auto", 2.9, 0)).toBeLessThan(VehicleAudio.rpm("auto", 2.7, 0));
  });
  it("revs a bit higher under load and stays bounded", () => {
    expect(VehicleAudio.rpm("car", 6, 1)).toBeGreaterThan(VehicleAudio.rpm("car", 6, 0));
    expect(VehicleAudio.rpm("car", 40, 1)).toBeLessThanOrEqual(1.1);
  });
});
