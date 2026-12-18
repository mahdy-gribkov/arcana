import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

describe("verifyCommand", () => {
  let consoleLogSpy: ReturnType<typeof vi.spyOn>;
  let processExitSpy: ReturnType<typeof vi.spyOn>;

  function setupMocks(
    overrides: {
      installDirContents?: string[];
      isSkillInstalled?: (name: string) => boolean;
      verifySkillIntegrity?: (skill: string, dir: string) => "ok" | "modified" | "missing" | "stale";
      validateSlug?: (slug: string, label: string) => void;
    } = {},
  ) {
    vi.doMock("chalk", () => ({
      default: Object.assign((s: string) => s, {
        bold: (s: string) => s,
        cyan: (s: string) => s,
        dim: (s: string) => s,
        green: (s: string) => s,
        yellow: (s: string) => s,
        hex: () => (s: string) => s,
      }),
    }));

    vi.doMock("@clack/prompts", () => ({
      log: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
      intro: vi.fn(),
      cancel: vi.fn(),
      outro: vi.fn(),
      spinner: vi.fn(() => ({ start: vi.fn(), stop: vi.fn(), message: vi.fn() })),
    }));

    vi.doMock("../utils/ui.js", () => ({
      printErrorWithHint: vi.fn(),
    }));

    const dirContents = overrides.installDirContents ?? [];
    vi.doMock("../utils/fs.js", () => ({
      getInstallDir: vi.fn(() => "/fake/install"),
      isSkillInstalled: vi.fn(overrides.isSkillInstalled ?? (() => true)),
    }));

    vi.doMock("../utils/integrity.js", () => ({
      verifySkillIntegrity: vi.fn(overrides.verifySkillIntegrity ?? (() => "ok")),
      readLockfile: vi.fn(() => []),
    }));

    vi.doMock("../utils/validate.js", () => ({
      validateSlug: vi.fn(overrides.validateSlug ?? (() => {})),
    }));

    vi.doMock("../utils/help.js", () => ({
      renderBanner: vi.fn(() => "Banner"),
    }));

    // Mock readdirSync and statSync at module level via node:fs
    vi.doMock("node:fs", () => ({
      readdirSync: vi.fn(() => dirContents),
      statSync: vi.fn(() => ({ isDirectory: () => true })),
    }));
  }

  beforeEach(() => {
    vi.resetModules();
    consoleLogSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    processExitSpy = vi.spyOn(process, "exit").mockImplementation((() => {
      throw new Error("process.exit");
    }) as never);
  });

  afterEach(() => {
    vi.resetModules();
    consoleLogSpy.mockRestore();
    processExitSpy.mockRestore();
  });

  it("shows error when no skill and no --all", async () => {
    setupMocks();
    const { verifyCommand } = await import("./verify.js");

    await expect(verifyCommand([], {})).rejects.toThrow("process.exit");
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it("--all with empty install dir shows nothing to verify", async () => {
    setupMocks({ installDirContents: [] });
    const { verifyCommand } = await import("./verify.js");

    await verifyCommand([], { all: true });

    expect(processExitSpy).not.toHaveBeenCalled();
  });

  it("--all with verified skills reports OK", async () => {
    setupMocks({
      installDirContents: ["skill-a", "skill-b"],
      verifySkillIntegrity: () => "ok",
    });
    const { verifyCommand } = await import("./verify.js");

    await verifyCommand([], { all: true });

    expect(processExitSpy).not.toHaveBeenCalled();
  });

  it("single skill not installed exits with error", async () => {
    setupMocks({
      isSkillInstalled: () => false,
    });
    const { verifyCommand } = await import("./verify.js");

    await expect(verifyCommand(["missing-skill"], {})).rejects.toThrow("process.exit");
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it("single skill passes verification", async () => {
    setupMocks({
      isSkillInstalled: () => true,
      verifySkillIntegrity: () => "ok",
    });
    const { verifyCommand } = await import("./verify.js");

    await verifyCommand(["my-skill"], {});

    expect(processExitSpy).not.toHaveBeenCalled();
  });

  it("explains a stale lock entry, suggests arcana lock and exits 0", async () => {
    setupMocks({ verifySkillIntegrity: () => "stale" });
    const p = await import("@clack/prompts");
    const { verifyCommand } = await import("./verify.js");

    await verifyCommand(["my-skill"], {});

    const warned = vi.mocked(p.log.warn).mock.calls.map((c) => String(c[0]));
    const info = vi.mocked(p.log.info).mock.calls.map((c) => String(c[0]));
    expect(warned.some((m) => m.includes("[STALE LOCK]") && m.includes("my-skill"))).toBe(true);
    expect(info.some((m) => m.includes("arcana lock") && m.includes("unchanged"))).toBe(true);
    expect(processExitSpy).not.toHaveBeenCalled();
  });

  it("JSON mode carries the arcana lock hint for stale entries", async () => {
    setupMocks({ verifySkillIntegrity: () => "stale" });
    const { verifyCommand } = await import("./verify.js");

    await verifyCommand(["my-skill"], { json: true });

    const out = JSON.parse(String(consoleLogSpy.mock.calls[0]![0]));
    expect(out.summary.stale).toBe(1);
    expect(out.hint).toContain("arcana lock");
  });

  it("JSON output format matches spec", async () => {
    vi.resetModules();

    vi.doMock("chalk", () => ({
      default: Object.assign((s: string) => s, {
        bold: (s: string) => s,
        cyan: (s: string) => s,
        dim: (s: string) => s,
        green: (s: string) => s,
        yellow: (s: string) => s,
        hex: () => (s: string) => s,
      }),
    }));

    vi.doMock("@clack/prompts", () => ({
      log: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
      intro: vi.fn(),
      cancel: vi.fn(),
      outro: vi.fn(),
      spinner: vi.fn(() => ({ start: vi.fn(), stop: vi.fn(), message: vi.fn() })),
    }));

    vi.doMock("../utils/ui.js", () => ({
      printErrorWithHint: vi.fn(),
    }));

    vi.doMock("../utils/fs.js", () => ({
      getInstallDir: vi.fn(() => "/fake/install"),
      isSkillInstalled: vi.fn(() => true),
    }));

    let callCount = 0;
    vi.doMock("../utils/integrity.js", () => ({
      verifySkillIntegrity: vi.fn(() => {
        callCount++;
        if (callCount === 1) return "ok";
        if (callCount === 2) return "modified";
        return "missing";
      }),
      readLockfile: vi.fn(() => []),
    }));

    vi.doMock("../utils/validate.js", () => ({
      validateSlug: vi.fn(),
    }));

    vi.doMock("../utils/help.js", () => ({
      renderBanner: vi.fn(() => "Banner"),
    }));

    vi.doMock("node:fs", () => ({
      readdirSync: vi.fn(() => ["alpha", "beta", "gamma"]),
      statSync: vi.fn(() => ({ isDirectory: () => true })),
    }));

    const { verifyCommand } = await import("./verify.js");

    await expect(verifyCommand([], { all: true, json: true })).rejects.toThrow("process.exit");

    const jsonCall = consoleLogSpy.mock.calls.find((call: unknown[]) => {
      try {
        JSON.parse(call[0]);
        return true;
      } catch {
        return false;
      }
    });

    expect(jsonCall).toBeDefined();
    const output = JSON.parse(jsonCall[0]);

    expect(output).toHaveProperty("results");
    expect(output).toHaveProperty("summary");
    expect(output.results).toHaveLength(3);
    expect(output.results[0]).toEqual({ skill: "alpha", status: "ok" });
    expect(output.results[1]).toEqual({ skill: "beta", status: "modified" });
    expect(output.results[2]).toEqual({ skill: "gamma", status: "missing" });
    expect(output.summary).toEqual({ total: 3, ok: 1, modified: 1, stale: 0, missing: 1 });

    // Should exit 1 because there's a modified skill
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it("JSON mode with no skills and no --all shows error", async () => {
    setupMocks();
    const { verifyCommand } = await import("./verify.js");

    await expect(verifyCommand([], { json: true })).rejects.toThrow("process.exit");

    const jsonCall = consoleLogSpy.mock.calls.find((call: unknown[]) => {
      try {
        JSON.parse(call[0]);
        return true;
      } catch {
        return false;
      }
    });

    expect(jsonCall).toBeDefined();
    const output = JSON.parse(jsonCall[0]);
    expect(output.error).toBe("Specify a skill name or use --all");
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it("JSON --all with readdirSync error returns empty results", async () => {
    vi.resetModules();

    vi.doMock("chalk", () => ({
      default: Object.assign((s: string) => s, {
        bold: (s: string) => s,
        cyan: (s: string) => s,
        dim: (s: string) => s,
        green: (s: string) => s,
        yellow: (s: string) => s,
        hex: () => (s: string) => s,
      }),
    }));

    vi.doMock("@clack/prompts", () => ({
      log: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
      intro: vi.fn(),
      cancel: vi.fn(),
      outro: vi.fn(),
      spinner: vi.fn(() => ({ start: vi.fn(), stop: vi.fn(), message: vi.fn() })),
    }));

    vi.doMock("../utils/ui.js", () => ({
      printErrorWithHint: vi.fn(),
    }));

    vi.doMock("../utils/fs.js", () => ({
      getInstallDir: vi.fn(() => "/fake/install"),
      isSkillInstalled: vi.fn(() => false),
    }));

    vi.doMock("../utils/integrity.js", () => ({
      verifySkillIntegrity: vi.fn(() => "ok"),
      readLockfile: vi.fn(() => []),
    }));

    vi.doMock("../utils/validate.js", () => ({
      validateSlug: vi.fn(),
    }));

    vi.doMock("../utils/help.js", () => ({
      renderBanner: vi.fn(() => "Banner"),
    }));

    vi.doMock("node:fs", () => ({
      readdirSync: vi.fn(() => {
        throw new Error("ENOENT");
      }),
      statSync: vi.fn(() => ({ isDirectory: () => true })),
    }));

    const { verifyCommand } = await import("./verify.js");

    await verifyCommand([], { all: true, json: true });

    const jsonCall = consoleLogSpy.mock.calls.find((call: unknown[]) => {
      try {
        JSON.parse(call[0]);
        return true;
      } catch {
        return false;
      }
    });

    expect(jsonCall).toBeDefined();
    const output = JSON.parse(jsonCall[0]);
    expect(output.results).toHaveLength(0);
    expect(output.summary).toMatchObject({ total: 0, ok: 0, modified: 0, missing: 0 });
  });

  it("JSON mode verifies specific skills", async () => {
    setupMocks({
      isSkillInstalled: () => true,
      verifySkillIntegrity: () => "ok",
    });
    const { verifyCommand } = await import("./verify.js");

    await verifyCommand(["skill-a"], { json: true });

    const jsonCall = consoleLogSpy.mock.calls.find((call: unknown[]) => {
      try {
        JSON.parse(call[0]);
        return true;
      } catch {
        return false;
      }
    });

    expect(jsonCall).toBeDefined();
    const output = JSON.parse(jsonCall[0]);
    expect(output.results).toHaveLength(1);
    expect(output.results[0]).toEqual({ skill: "skill-a", status: "ok" });
    expect(output.summary).toMatchObject({ total: 1, ok: 1, modified: 0, missing: 0 });
  });
  it("JSON mode rejects a skill that is not installed instead of reporting it", async () => {
    setupMocks({ isSkillInstalled: () => false });
    const { verifyCommand } = await import("./verify.js");

    await expect(verifyCommand(["nope"], { json: true })).rejects.toThrow("process.exit");

    const output = JSON.parse(consoleLogSpy.mock.calls[0]![0] as string);
    expect(output).toEqual({ error: "Skill nope is not installed." });
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });
});
