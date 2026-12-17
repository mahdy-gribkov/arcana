import { describe, it, expect } from "vitest";
import { AUDIT_MAX_POINTS, rateScore, toPercent } from "./score-scale.js";

describe("score scale", () => {
  it("maps audit points to a clamped percent", () => {
    expect(toPercent(AUDIT_MAX_POINTS)).toBe(100);
    expect(toPercent(90)).toBe(82);
    expect(toPercent(-10)).toBe(0);
    expect(toPercent(0)).toBe(0);
  });

  it("calls a skill PERFECT only when every check passed", () => {
    expect(rateScore(100)).toBe("PERFECT");
    expect(rateScore(99)).toBe("STRONG");
    expect(rateScore(80)).toBe("STRONG");
    expect(rateScore(79)).toBe("ADEQUATE");
    expect(rateScore(50)).toBe("ADEQUATE");
    expect(rateScore(49)).toBe("WEAK");
  });
});
