import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { CLI_VERSION } from "../constants.js";

const httpGet = vi.fn();

describe("ArcanaProvider (H1: official skills come from the CLI's release tag)", () => {
  beforeEach(() => {
    vi.resetModules();
    httpGet.mockReset();
    vi.doMock("../utils/http.js", async () => ({
      ...(await vi.importActual<typeof import("../utils/http.js")>("../utils/http.js")),
      httpGet,
    }));
    vi.doMock("../utils/cache.js", () => ({ readCache: () => null, writeCache: vi.fn(), clearCacheFile: vi.fn() }));
    vi.stubEnv("ARCANA_SKILLS_REF", "");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("officialSkillsRef is v<CLI version>, or the explicit override", async () => {
    const { officialSkillsRef } = await import("./arcana.js");
    expect(officialSkillsRef({}, "5.2.0")).toBe("v5.2.0");
    expect(officialSkillsRef({ ARCANA_SKILLS_REF: " master " }, "5.2.0")).toBe("master");
  });

  it("reads the tree and every file at the tag, never at master", async () => {
    httpGet
      .mockResolvedValueOnce({ body: JSON.stringify({ tree: [{ path: "skills/s/SKILL.md", type: "blob" }] }) })
      .mockResolvedValueOnce({ body: "content" });
    const { ArcanaProvider } = await import("./arcana.js");
    await new ArcanaProvider().fetch("s");
    const urls = httpGet.mock.calls.map((c) => String(c[0]));
    expect(urls[0]).toContain(`/git/trees/v${CLI_VERSION}?recursive=1`);
    expect(urls[1]).toContain(`/arcana/v${CLI_VERSION}/skills/s/SKILL.md`);
    expect(urls.some((u) => u.includes("master"))).toBe(false);
  });

  it("a missing tag is a clear error naming the override, not a network error", async () => {
    const { HttpError } = await import("../utils/http.js");
    httpGet.mockRejectedValue(new HttpError(404, "https://api.github.com/x"));
    const { ArcanaProvider } = await import("./arcana.js");
    const err: unknown = await new ArcanaProvider().fetch("s").catch((e: unknown) => e);
    expect(err).toMatchObject({ code: "SKILLS_REF_NOT_FOUND" });
    expect((err as Error).message).toContain("ARCANA_SKILLS_REF=master");
  });

  it("refuses a truncated tree listing", async () => {
    httpGet.mockResolvedValueOnce({ body: JSON.stringify({ tree: [], truncated: true }) });
    const { ArcanaProvider } = await import("./arcana.js");
    await expect(new ArcanaProvider().fetch("s")).rejects.toThrow("too large");
  });
});
