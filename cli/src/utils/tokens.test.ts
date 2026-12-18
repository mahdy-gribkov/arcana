import { describe, it, expect } from "vitest";
import { estimateTokens } from "./tokens.js";

describe("tokens", () => {
  it("estimates one token per 4 bytes, rounding up", () => {
    expect(estimateTokens(0)).toBe(0);
    expect(estimateTokens(1)).toBe(1);
    expect(estimateTokens(1024)).toBe(256);
    expect(estimateTokens(1025)).toBe(257);
  });
});
