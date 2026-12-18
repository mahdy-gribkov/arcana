import { describe, it, expect, beforeEach, afterEach, vi, type Mock, type MockInstance } from "vitest";
import { parseJson } from "../testing/json.js";

describe("updateCommand", () => {
  let updateCommand: typeof import("./update.js").updateCommand;
  let consoleLogSpy: MockInstance;
  let processExitSpy: MockInstance;
  let mockProvider: {
    name: string;
    fetch: Mock;
    info: Mock;
    list: Mock;
    search: Mock;
  };

  beforeEach(async () => {
    vi.resetModules();

    consoleLogSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    processExitSpy = vi.spyOn(process, "exit").mockImplementation((() => {}) as never);

    mockProvider = {
      name: "test-provider",
      fetch: vi.fn(() => Promise.resolve([{ path: "SKILL.md", content: "---\nname: test\n---\nBody" }])),
      info: vi.fn(() => Promise.resolve({ name: "test", version: "2.0.0", description: "Test skill" })),
      list: vi.fn(() =>
        Promise.resolve([
          { name: "skill-a", version: "2.0.0", description: "Skill A" },
          { name: "skill-b", version: "1.0.0", description: "Skill B" },
        ]),
      ),
      search: vi.fn(() => Promise.resolve([])),
    };

    vi.doMock("../utils/ui.js", async (importOriginal) => ({
      ...(await importOriginal<typeof import("../utils/ui.js")>()),
    }));
    vi.doMock("../utils/prompt.js", async (importOriginal) => ({
      ...(await importOriginal<typeof import("../utils/prompt.js")>()),
      spinner: vi.fn(() => ({ start: vi.fn(), message: vi.fn(), stop: vi.fn(), fail: vi.fn() })),
    }));

    vi.doMock("../utils/fs.js", () => ({
      getInstallDir: vi.fn(() => "/fake/skills"),
      installSkill: vi.fn(),
      readSkillMeta: vi.fn(() => ({ version: "1.0.0", source: "test-provider" })),
      writeSkillMeta: vi.fn(),
    }));

    vi.doMock("node:fs", () => ({
      existsSync: vi.fn(() => true),
      readdirSync: vi.fn(() => ["skill-a", "skill-b"]),
      statSync: vi.fn(() => ({ isDirectory: () => true })),
    }));

    vi.doMock("../registry.js", () => ({
      getProvider: vi.fn(() => mockProvider),
      getProviders: vi.fn(() => [mockProvider]),
    }));

    vi.doMock("../utils/config.js", () => ({
      loadConfig: vi.fn(() => ({ defaultProvider: "test-provider" })),
    }));

    vi.doMock("../utils/validate.js", () => ({
      validateSlug: vi.fn(),
    }));

    vi.doMock("../utils/integrity.js", () => ({
      updateLockEntry: vi.fn(),
    }));

    const mod = await import("./update.js");
    updateCommand = mod.updateCommand;
  });

  afterEach(() => {
    vi.resetModules();
    consoleLogSpy.mockRestore();
    processExitSpy.mockRestore();
  });

  it("exits with error when no skills specified and not --all", async () => {
    await updateCommand([], { json: true });
    expect(consoleLogSpy).toHaveBeenCalledWith(JSON.stringify({ error: "Specify a skill name or use --all" }));
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it("returns empty result when install dir missing (JSON)", async () => {
    vi.resetModules();

    vi.doMock("../utils/ui.js", async (importOriginal) => ({
      ...(await importOriginal<typeof import("../utils/ui.js")>()),
    }));
    vi.doMock("../utils/prompt.js", async (importOriginal) => ({
      ...(await importOriginal<typeof import("../utils/prompt.js")>()),
      spinner: vi.fn(() => ({ start: vi.fn(), message: vi.fn(), stop: vi.fn(), fail: vi.fn() })),
    }));

    vi.doMock("../utils/fs.js", () => ({
      getInstallDir: vi.fn(() => "/nonexistent"),
      installSkill: vi.fn(),
      readSkillMeta: vi.fn(() => null),
      writeSkillMeta: vi.fn(),
    }));

    vi.doMock("node:fs", () => ({
      existsSync: vi.fn(() => false),
      readdirSync: vi.fn(() => []),
      statSync: vi.fn(() => ({ isDirectory: () => true })),
    }));

    vi.doMock("../registry.js", () => ({
      getProvider: vi.fn(() => mockProvider),
      getProviders: vi.fn(() => [mockProvider]),
    }));

    vi.doMock("../utils/config.js", () => ({
      loadConfig: vi.fn(() => ({ defaultProvider: "test-provider" })),
    }));

    vi.doMock("../utils/validate.js", () => ({ validateSlug: vi.fn() }));
    vi.doMock("../utils/integrity.js", () => ({ updateLockEntry: vi.fn() }));

    const mod = await import("./update.js");
    await mod.updateCommand([], { all: true, json: true });

    expect(consoleLogSpy).toHaveBeenCalledWith(JSON.stringify({ updated: [], upToDate: [], failed: [] }));
  });

  it("a named skill with nothing installed fails with exit 1", async () => {
    vi.resetModules();
    vi.doMock("../utils/fs.js", () => ({
      getInstallDir: vi.fn(() => "/nonexistent"),
      installSkill: vi.fn(),
      readSkillMeta: vi.fn(() => null),
      writeSkillMeta: vi.fn(),
    }));
    vi.doMock("node:fs", () => ({ existsSync: vi.fn(() => false) }));
    vi.doMock("../registry.js", () => ({ getProvider: vi.fn(), getProviders: vi.fn() }));
    vi.doMock("../utils/config.js", () => ({ loadConfig: vi.fn(() => ({ defaultProvider: "arcana" })) }));
    vi.doMock("../utils/validate.js", () => ({ validateSlug: vi.fn() }));
    vi.doMock("../utils/integrity.js", () => ({ updateLockEntry: vi.fn() }));

    const mod = await import("./update.js");
    await mod.updateCommand(["ts-dev"], { json: true });
    expect(processExitSpy).toHaveBeenCalledWith(1);
    expect(consoleLogSpy).toHaveBeenCalledWith(
      JSON.stringify({ updated: [], upToDate: [], failed: ["ts-dev"], error: "Not installed" }),
    );
  });

  it("--all --dry-run reports available updates (JSON)", async () => {
    await updateCommand([], { all: true, dryRun: true, json: true });

    const output = consoleLogSpy.mock.calls.find(
      (call: unknown[]) => typeof call[0] === "string" && call[0].includes("wouldUpdate"),
    );
    expect(output).toBeDefined();
    const parsed = parseJson(output![0]);
    expect(parsed.dryRun).toBe(true);
    expect(parsed.wouldUpdate).toBeInstanceOf(Array);
    // skill-a has remote 2.0.0 vs local 1.0.0
    expect(parsed.wouldUpdate.some((u: { name: string }) => u.name === "skill-a")).toBe(true);
  });

  it("updates a single skill (JSON)", async () => {
    await updateCommand(["skill-a"], { json: true });

    expect(mockProvider.info).toHaveBeenCalledWith("skill-a");
    const output = consoleLogSpy.mock.calls.find(
      (call: unknown[]) => typeof call[0] === "string" && call[0].includes("updated"),
    );
    expect(output).toBeDefined();
  });

  it("reports up-to-date for current skill (JSON)", async () => {
    mockProvider.info.mockResolvedValueOnce({ name: "test", version: "1.0.0", description: "Test" });

    await updateCommand(["test"], { json: true });

    const output = consoleLogSpy.mock.calls.find(
      (call: unknown[]) => typeof call[0] === "string" && call[0].includes("upToDate"),
    );
    expect(output).toBeDefined();
    const parsed = parseJson(output![0]);
    expect(parsed.upToDate).toContain("test");
  });

  it("single skill dry-run shows would-update (JSON)", async () => {
    await updateCommand(["skill-a"], { dryRun: true, json: true });

    const output = consoleLogSpy.mock.calls.find(
      (call: unknown[]) => typeof call[0] === "string" && call[0].includes("wouldUpdate"),
    );
    expect(output).toBeDefined();
    const parsed = parseJson(output![0]);
    expect(parsed.dryRun).toBe(true);
  });

  it("reports not-found for skill not on provider (JSON)", async () => {
    vi.resetModules();

    const localProvider = {
      name: "test-provider",
      fetch: vi.fn(() => Promise.resolve([])),
      info: vi.fn(() => Promise.resolve(null)),
      list: vi.fn(() => Promise.resolve([])),
      search: vi.fn(() => Promise.resolve([])),
    };

    vi.doMock("../utils/ui.js", async (importOriginal) => ({
      ...(await importOriginal<typeof import("../utils/ui.js")>()),
    }));
    vi.doMock("../utils/prompt.js", async (importOriginal) => ({
      ...(await importOriginal<typeof import("../utils/prompt.js")>()),
      spinner: vi.fn(() => ({ start: vi.fn(), message: vi.fn(), stop: vi.fn(), fail: vi.fn() })),
    }));
    vi.doMock("../utils/fs.js", () => ({
      getInstallDir: vi.fn(() => "/fake/skills"),
      installSkill: vi.fn(),
      readSkillMeta: vi.fn(() => ({ version: "1.0.0", source: "test-provider" })),
      writeSkillMeta: vi.fn(),
    }));
    vi.doMock("node:fs", () => ({
      existsSync: vi.fn(() => true),
      readdirSync: vi.fn(() => []),
      statSync: vi.fn(() => ({ isDirectory: () => true })),
    }));
    vi.doMock("../registry.js", () => ({
      getProvider: vi.fn(() => localProvider),
      getProviders: vi.fn(() => [localProvider]),
    }));
    vi.doMock("../utils/config.js", () => ({ loadConfig: vi.fn(() => ({ defaultProvider: "test-provider" })) }));
    vi.doMock("../utils/validate.js", () => ({ validateSlug: vi.fn() }));
    vi.doMock("../utils/integrity.js", () => ({ updateLockEntry: vi.fn() }));

    const mod = await import("./update.js");
    await mod.updateCommand(["unknown"], { json: true });

    const output = consoleLogSpy.mock.calls.find(
      (call: unknown[]) => typeof call[0] === "string" && call[0].includes("failed"),
    );
    expect(output).toBeDefined();
    const parsed = parseJson(output![0]);
    expect(parsed.failed).toContain("unknown");
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it("reports invalid slug error (JSON)", async () => {
    vi.resetModules();

    vi.doMock("../utils/ui.js", async (importOriginal) => ({
      ...(await importOriginal<typeof import("../utils/ui.js")>()),
    }));
    vi.doMock("../utils/prompt.js", async (importOriginal) => ({
      ...(await importOriginal<typeof import("../utils/prompt.js")>()),
      spinner: vi.fn(() => ({ start: vi.fn(), message: vi.fn(), stop: vi.fn(), fail: vi.fn() })),
    }));
    vi.doMock("../utils/fs.js", () => ({
      getInstallDir: vi.fn(() => "/fake/skills"),
      installSkill: vi.fn(),
      readSkillMeta: vi.fn(() => ({ version: "1.0.0", source: "test-provider" })),
      writeSkillMeta: vi.fn(),
    }));
    vi.doMock("node:fs", () => ({
      existsSync: vi.fn(() => true),
      readdirSync: vi.fn(() => []),
      statSync: vi.fn(() => ({ isDirectory: () => true })),
    }));
    vi.doMock("../registry.js", () => ({
      getProvider: vi.fn(() => mockProvider),
      getProviders: vi.fn(() => [mockProvider]),
    }));
    vi.doMock("../utils/config.js", () => ({ loadConfig: vi.fn(() => ({ defaultProvider: "test-provider" })) }));
    vi.doMock("../utils/validate.js", () => ({
      validateSlug: vi.fn(() => {
        throw new Error("Invalid: contains uppercase");
      }),
    }));
    vi.doMock("../utils/integrity.js", () => ({ updateLockEntry: vi.fn() }));

    const mod = await import("./update.js");
    await mod.updateCommand(["INVALID!"], { json: true });

    const output = consoleLogSpy.mock.calls.find(
      (call: unknown[]) => typeof call[0] === "string" && call[0].includes("Invalid"),
    );
    expect(output).toBeDefined();
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it("reports skill not installed (JSON)", async () => {
    vi.resetModules();

    vi.doMock("../utils/ui.js", async (importOriginal) => ({
      ...(await importOriginal<typeof import("../utils/ui.js")>()),
    }));
    vi.doMock("../utils/prompt.js", async (importOriginal) => ({
      ...(await importOriginal<typeof import("../utils/prompt.js")>()),
      spinner: vi.fn(() => ({ start: vi.fn(), message: vi.fn(), stop: vi.fn(), fail: vi.fn() })),
    }));
    vi.doMock("../utils/fs.js", () => ({
      getInstallDir: vi.fn(() => "/fake/skills"),
      installSkill: vi.fn(),
      readSkillMeta: vi.fn(() => null),
      writeSkillMeta: vi.fn(),
    }));
    vi.doMock("node:fs", () => ({
      existsSync: vi.fn((p: string) => {
        if (p === "/fake/skills") return true;
        return false; // skill dir does not exist
      }),
      readdirSync: vi.fn(() => []),
      statSync: vi.fn(() => ({ isDirectory: () => true })),
    }));
    vi.doMock("../registry.js", () => ({
      getProvider: vi.fn(() => mockProvider),
      getProviders: vi.fn(() => [mockProvider]),
    }));
    vi.doMock("../utils/config.js", () => ({ loadConfig: vi.fn(() => ({ defaultProvider: "test-provider" })) }));
    vi.doMock("../utils/validate.js", () => ({ validateSlug: vi.fn() }));
    vi.doMock("../utils/integrity.js", () => ({ updateLockEntry: vi.fn() }));

    const mod = await import("./update.js");
    await mod.updateCommand(["missing"], { json: true });

    const output = consoleLogSpy.mock.calls.find(
      (call: unknown[]) => typeof call[0] === "string" && call[0].includes("Not installed"),
    );
    expect(output).toBeDefined();
    const parsed = parseJson(output![0]);
    expect(parsed.failed).toContain("missing");
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it("batch update with explicit names (JSON)", async () => {
    vi.resetModules();

    const batchProvider = {
      name: "test-provider",
      fetch: vi.fn(() => Promise.resolve([{ path: "SKILL.md", content: "---\nname: test\n---\nBody" }])),
      info: vi.fn((name: string) => Promise.resolve({ name, version: "2.0.0", description: `${name} desc` })),
      list: vi.fn(() => Promise.resolve([])),
      search: vi.fn(() => Promise.resolve([])),
    };

    vi.doMock("../utils/ui.js", async (importOriginal) => ({
      ...(await importOriginal<typeof import("../utils/ui.js")>()),
    }));
    vi.doMock("../utils/prompt.js", async (importOriginal) => ({
      ...(await importOriginal<typeof import("../utils/prompt.js")>()),
      spinner: vi.fn(() => ({ start: vi.fn(), message: vi.fn(), stop: vi.fn(), fail: vi.fn() })),
    }));
    vi.doMock("../utils/fs.js", () => ({
      getInstallDir: vi.fn(() => "/fake/skills"),
      installSkill: vi.fn(),
      readSkillMeta: vi.fn(() => ({ version: "1.0.0", source: "test-provider" })),
      writeSkillMeta: vi.fn(),
    }));
    vi.doMock("node:fs", () => ({
      existsSync: vi.fn(() => true),
      readdirSync: vi.fn(() => ["skill-a", "skill-b"]),
      statSync: vi.fn(() => ({ isDirectory: () => true })),
    }));
    vi.doMock("../registry.js", () => ({
      getProvider: vi.fn(() => batchProvider),
      getProviders: vi.fn(() => [batchProvider]),
    }));
    vi.doMock("../utils/config.js", () => ({ loadConfig: vi.fn(() => ({ defaultProvider: "test-provider" })) }));
    vi.doMock("../utils/validate.js", () => ({ validateSlug: vi.fn() }));
    vi.doMock("../utils/integrity.js", () => ({ updateLockEntry: vi.fn() }));

    const mod = await import("./update.js");
    await mod.updateCommand(["skill-a", "skill-b"], { json: true });

    expect(batchProvider.info).toHaveBeenCalledWith("skill-a");
    expect(batchProvider.info).toHaveBeenCalledWith("skill-b");

    const output = consoleLogSpy.mock.calls.find(
      (call: unknown[]) => typeof call[0] === "string" && call[0].includes("updated"),
    );
    expect(output).toBeDefined();
    const parsed = parseJson(output![0]);
    expect(parsed.updated).toContain("skill-a");
    expect(parsed.updated).toContain("skill-b");
  });

  it("batch update with some failures (JSON)", async () => {
    vi.resetModules();

    const failProvider = {
      name: "test-provider",
      fetch: vi.fn(() => Promise.resolve([{ path: "SKILL.md", content: "---\nname: test\n---\nBody" }])),
      info: vi.fn((name: string) => {
        if (name === "skill-fail") throw new Error("Provider error");
        return Promise.resolve({ name, version: "2.0.0", description: `${name} desc` });
      }),
      list: vi.fn(() => Promise.resolve([])),
      search: vi.fn(() => Promise.resolve([])),
    };

    vi.doMock("../utils/ui.js", async (importOriginal) => ({
      ...(await importOriginal<typeof import("../utils/ui.js")>()),
    }));
    vi.doMock("../utils/prompt.js", async (importOriginal) => ({
      ...(await importOriginal<typeof import("../utils/prompt.js")>()),
      spinner: vi.fn(() => ({ start: vi.fn(), message: vi.fn(), stop: vi.fn(), fail: vi.fn() })),
    }));
    vi.doMock("../utils/fs.js", () => ({
      getInstallDir: vi.fn(() => "/fake/skills"),
      installSkill: vi.fn(),
      readSkillMeta: vi.fn(() => ({ version: "1.0.0", source: "test-provider" })),
      writeSkillMeta: vi.fn(),
    }));
    vi.doMock("node:fs", () => ({
      existsSync: vi.fn(() => true),
      readdirSync: vi.fn(() => ["skill-ok", "skill-fail"]),
      statSync: vi.fn(() => ({ isDirectory: () => true })),
    }));
    vi.doMock("../registry.js", () => ({
      getProvider: vi.fn(() => failProvider),
      getProviders: vi.fn(() => [failProvider]),
    }));
    vi.doMock("../utils/config.js", () => ({ loadConfig: vi.fn(() => ({ defaultProvider: "test-provider" })) }));
    vi.doMock("../utils/validate.js", () => ({ validateSlug: vi.fn() }));
    vi.doMock("../utils/integrity.js", () => ({ updateLockEntry: vi.fn() }));

    const mod = await import("./update.js");
    await mod.updateCommand(["skill-ok", "skill-fail"], { json: true });

    const output = consoleLogSpy.mock.calls.find(
      (call: unknown[]) => typeof call[0] === "string" && call[0].includes("updated"),
    );
    expect(output).toBeDefined();
    const parsed = parseJson(output![0]);
    expect(parsed.updated).toContain("skill-ok");
    expect(parsed.failed).toContain("skill-fail");
  });

  it("batch --all skips skills not on provider (JSON)", async () => {
    vi.resetModules();

    const allProvider = {
      name: "test-provider",
      fetch: vi.fn(() => Promise.resolve([{ path: "SKILL.md", content: "---\nname: test\n---\nBody" }])),
      info: vi.fn(() => Promise.resolve(null)),
      list: vi.fn(() => Promise.resolve([{ name: "skill-a", version: "2.0.0", description: "Skill A" }])),
      search: vi.fn(() => Promise.resolve([])),
    };

    vi.doMock("../utils/ui.js", async (importOriginal) => ({
      ...(await importOriginal<typeof import("../utils/ui.js")>()),
    }));
    vi.doMock("../utils/prompt.js", async (importOriginal) => ({
      ...(await importOriginal<typeof import("../utils/prompt.js")>()),
      spinner: vi.fn(() => ({ start: vi.fn(), message: vi.fn(), stop: vi.fn(), fail: vi.fn() })),
    }));
    vi.doMock("../utils/fs.js", () => ({
      getInstallDir: vi.fn(() => "/fake/skills"),
      installSkill: vi.fn(),
      readSkillMeta: vi.fn(() => ({ version: "1.0.0", source: "test-provider" })),
      writeSkillMeta: vi.fn(),
    }));
    vi.doMock("node:fs", () => ({
      existsSync: vi.fn(() => true),
      readdirSync: vi.fn(() => ["skill-a", "skill-b"]),
      statSync: vi.fn(() => ({ isDirectory: () => true })),
    }));
    vi.doMock("../registry.js", () => ({
      getProvider: vi.fn(() => allProvider),
      getProviders: vi.fn(() => [allProvider]),
    }));
    vi.doMock("../utils/config.js", () => ({ loadConfig: vi.fn(() => ({ defaultProvider: "test-provider" })) }));
    vi.doMock("../utils/validate.js", () => ({ validateSlug: vi.fn() }));
    vi.doMock("../utils/integrity.js", () => ({ updateLockEntry: vi.fn() }));

    const mod = await import("./update.js");
    await mod.updateCommand([], { all: true, json: true });

    const output = consoleLogSpy.mock.calls.find(
      (call: unknown[]) => typeof call[0] === "string" && call[0].includes("skipped"),
    );
    expect(output).toBeDefined();
    const parsed = parseJson(output![0]);
    expect(parsed.skipped).toContain("skill-b");
  });

  it("reports update failure in catch block (JSON)", async () => {
    vi.resetModules();

    const fetchFailProvider = {
      name: "test-provider",
      fetch: vi.fn(() => Promise.reject(new Error("Fetch exploded"))),
      info: vi.fn((name: string) => Promise.resolve({ name, version: "2.0.0", description: "desc" })),
      list: vi.fn(() => Promise.resolve([])),
      search: vi.fn(() => Promise.resolve([])),
    };

    vi.doMock("../utils/ui.js", async (importOriginal) => ({
      ...(await importOriginal<typeof import("../utils/ui.js")>()),
    }));
    vi.doMock("../utils/prompt.js", async (importOriginal) => ({
      ...(await importOriginal<typeof import("../utils/prompt.js")>()),
      spinner: vi.fn(() => ({ start: vi.fn(), message: vi.fn(), stop: vi.fn(), fail: vi.fn() })),
    }));
    vi.doMock("../utils/fs.js", () => ({
      getInstallDir: vi.fn(() => "/fake/skills"),
      installSkill: vi.fn(),
      readSkillMeta: vi.fn(() => ({ version: "1.0.0", source: "test-provider" })),
      writeSkillMeta: vi.fn(),
    }));
    vi.doMock("node:fs", () => ({
      existsSync: vi.fn(() => true),
      readdirSync: vi.fn(() => []),
      statSync: vi.fn(() => ({ isDirectory: () => true })),
    }));
    vi.doMock("../registry.js", () => ({
      getProvider: vi.fn(() => fetchFailProvider),
      getProviders: vi.fn(() => [fetchFailProvider]),
    }));
    vi.doMock("../utils/config.js", () => ({ loadConfig: vi.fn(() => ({ defaultProvider: "test-provider" })) }));
    vi.doMock("../utils/validate.js", () => ({ validateSlug: vi.fn() }));
    vi.doMock("../utils/integrity.js", () => ({ updateLockEntry: vi.fn() }));

    const mod = await import("./update.js");
    await mod.updateCommand(["skill-a"], { json: true });

    const output = consoleLogSpy.mock.calls.find(
      (call: unknown[]) => typeof call[0] === "string" && call[0].includes("failed"),
    );
    expect(output).toBeDefined();
    const parsed = parseJson(output![0]);
    expect(parsed.failed).toContain("skill-a");
    expect(parsed.error).toBe("Fetch exploded");
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });
});
