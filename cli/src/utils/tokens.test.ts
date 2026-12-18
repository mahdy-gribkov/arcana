import { describe, it, expect, vi } from "vitest";

const read = vi.hoisted(() => vi.fn());
vi.mock("./installed.js", () => ({ readSkillContent: read }));

import { estimateTokens, skillTokenEstimate } from "./tokens.js";

describe("tokens", () => {
  it("estimates one token per 4 bytes, rounding up", () => {
    expect(estimateTokens(0)).toBe(0);
    expect(estimateTokens(1)).toBe(1);
    expect(estimateTokens(1024)).toBe(256);
    expect(estimateTokens(1025)).toBe(257);
  });

  it("sizes a skill from the text an agent loads", () => {
    read.mockReturnValueOnce({ content: "x", files: 1, bytes: 4096 });
    expect(skillTokenEstimate("go-dev")).toEqual({ tokens: 1024, kb: 4 });
    read.mockReturnValueOnce(null);
    expect(skillTokenEstimate("missing")).toEqual({ tokens: 0, kb: 0 });
  });
});
