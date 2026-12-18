import { describe, it, expect, beforeEach, afterEach, vi, type Mock, type MockInstance } from "vitest";
import { parseJson } from "../testing/json.js";

describe("importCommand", () => {
  let consoleLogSpy: MockInstance;
  let consoleErrorSpy: MockInstance;
  let processExitSpy: MockInstance;

  let mockExistsSync: Mock;
  let mockReadFileSync: Mock;
  let mockInstallSkill: Mock;
  let mockWriteSkillMeta: Mock;
  let mockIsSkillInstalled: Mock;
  let mockGetProvider: Mock;
  let mockLoadConfig: Mock;
  let mockUpdateLockEntry: Mock;
  let mockValidateSlug: Mock;

  function setupMocks(
    overrides: {
      existsSync?: (path: string) => boolean;
      readFileSync?: (path: string) => string;
      isSkillInstalled?: (name: string) => boolean;
      validateSlug?: (slug: string, label: string) => void;
      providerFetch?: (name: string) => Promise<Array<{ path: string; content: string }>>;
      providerInfo?: (name: string) => Promise<Record<string, unknown> | null>;
    } = {},
  ) {
    mockExistsSync = vi.fn(overrides.existsSync ?? (() => true));
    mockReadFileSync = vi.fn(overrides.readFileSync ?? (() => '{"skills": []}'));
    mockInstallSkill = vi.fn();
    mockWriteSkillMeta = vi.fn();
    mockIsSkillInstalled = vi.fn(overrides.isSkillInstalled ?? (() => false));
    mockUpdateLockEntry = vi.fn();
    mockValidateSlug = vi.fn(overrides.validateSlug ?? (() => {}));

    const mockFetch = overrides.providerFetch ?? (() => Promise.resolve([{ path: "SKILL.md", content: "# test" }]));
    const mockInfo = overrides.providerInfo ?? (() => Promise.resolve({ version: "1.0.0", description: "Test skill" }));

    mockGetProvider = vi.fn(() => ({
      name: "test-provider",
      fetch: mockFetch,
      info: mockInfo,
    }));

    mockLoadConfig = vi.fn(() => ({ defaultProvider: "github" }));

    vi.doMock("node:fs", () => ({
      existsSync: mockExistsSync,
      readFileSync: mockReadFileSync,
    }));

    vi.doMock("../registry.js", () => ({
      getProvider: mockGetProvider,
    }));

    vi.doMock("../utils/fs.js", () => ({
      installSkill: mockInstallSkill,
      writeSkillMeta: mockWriteSkillMeta,
      isSkillInstalled: mockIsSkillInstalled,
    }));

    vi.doMock("../utils/config.js", () => ({
      loadConfig: mockLoadConfig,
    }));

    vi.doMock("../utils/integrity.js", () => ({
      updateLockEntry: mockUpdateLockEntry,
    }));

    vi.doMock("../utils/validate.js", async (importOriginal) => ({
      ...(await importOriginal<typeof import("../utils/validate.js")>()),
      validateSlug: mockValidateSlug,
    }));
  }

  beforeEach(() => {
    vi.resetModules();
    vi.restoreAllMocks();
    consoleLogSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    processExitSpy = vi.spyOn(process, "exit").mockImplementation(() => {
      throw new Error("process.exit");
    });
  });

  afterEach(() => {
    vi.resetModules();
    consoleLogSpy.mockRestore();
    consoleErrorSpy.mockRestore();
    processExitSpy.mockRestore();
  });

  it("imports from a valid lockfile", async () => {
    const lockfile = [{ skill: "alpha", source: "test-provider" }, { skill: "beta" }];

    setupMocks({
      readFileSync: () => JSON.stringify(lockfile),
      isSkillInstalled: () => false,
    });
    const { importCommand } = await import("./import-cmd.js");

    await importCommand("arcana-lock.json", {});

    expect(mockInstallSkill).toHaveBeenCalledTimes(2);
    expect(mockWriteSkillMeta).toHaveBeenCalledTimes(2);
    expect(mockUpdateLockEntry).toHaveBeenCalledTimes(2);
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining("Installed alpha"));
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining("Installed beta"));
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining("2 installed"));
  });

  it("--force reinstalls existing skills", async () => {
    const lockfile = [{ skill: "existing-skill" }];

    setupMocks({
      readFileSync: () => JSON.stringify(lockfile),
      isSkillInstalled: () => true, // skill already installed
    });
    const { importCommand } = await import("./import-cmd.js");

    await importCommand("arcana-lock.json", { force: true });

    // With --force, it should install even though isSkillInstalled returns true
    expect(mockInstallSkill).toHaveBeenCalledTimes(1);
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining("1 installed"));
  });

  it("file not found exits with error", async () => {
    setupMocks({ existsSync: () => false });
    const { importCommand } = await import("./import-cmd.js");

    await expect(importCommand("missing.json", {})).rejects.toThrow("process.exit");
    expect(processExitSpy).toHaveBeenCalledWith(1);
    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.stringContaining("file not found"));
  });

  it("invalid lockfile format exits with error", async () => {
    setupMocks({
      readFileSync: () => '{"not_skills": true}',
    });
    const { importCommand } = await import("./import-cmd.js");

    await expect(importCommand("bad.json", {})).rejects.toThrow("process.exit");
    expect(processExitSpy).toHaveBeenCalledWith(1);
    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.stringContaining("Invalid lockfile"));
  });

  it("names the fix for a 5.x export manifest", async () => {
    setupMocks({ readFileSync: () => JSON.stringify({ skills: [{ name: "alpha" }] }) });
    const { importCommand } = await import("./import-cmd.js");

    await expect(importCommand("arcana-skills.json", {})).rejects.toThrow("process.exit");
    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.stringContaining("Run `arcana lock`"));
  });

  it("rejects an entry without a skill name", async () => {
    setupMocks({ readFileSync: () => JSON.stringify([{ version: "1.0.0" }]) });
    const { importCommand } = await import("./import-cmd.js");

    await expect(importCommand("arcana-lock.json", {})).rejects.toThrow("process.exit");
    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.stringContaining("index 0: missing skill"));
  });

  it("--json outputs structured JSON result", async () => {
    const lockfile = [{ skill: "installed-skill" }, { skill: "already-here" }];

    let callCount = 0;
    setupMocks({
      readFileSync: () => JSON.stringify(lockfile),
      isSkillInstalled: () => {
        callCount++;
        return callCount > 1; // first = not installed, second = installed
      },
    });
    const { importCommand } = await import("./import-cmd.js");

    await importCommand("arcana-lock.json", { json: true });

    const jsonCall = consoleLogSpy.mock.calls.find((call: unknown[]) => {
      try {
        const parsed = parseJson(call[0]);
        return parsed.installed !== undefined;
      } catch {
        return false;
      }
    });

    expect(jsonCall).toBeDefined();
    const output = parseJson(jsonCall![0]);
    expect(output.installed).toEqual(["installed-skill"]);
    expect(output.skipped).toEqual(["already-here"]);
    expect(output.failed).toEqual([]);
  });

  it("--json: invalid skill name appears in failed+errors", async () => {
    const lockfile = [{ skill: "bad skill!" }];

    setupMocks({
      readFileSync: () => JSON.stringify(lockfile),
      validateSlug: () => {
        throw new Error("Invalid skill name");
      },
    });
    const { importCommand } = await import("./import-cmd.js");

    await expect(importCommand("arcana-lock.json", { json: true })).rejects.toThrow("process.exit");

    const jsonCall = consoleLogSpy.mock.calls.find((call: unknown[]) => {
      try {
        const parsed = parseJson(call[0]);
        return parsed.failed !== undefined;
      } catch {
        return false;
      }
    });

    expect(jsonCall).toBeDefined();
    const output = parseJson(jsonCall![0]);
    expect(output.failed).toContain("bad skill!");
    expect(output.errors?.["bad skill!"]).toBe("Invalid skill name");
  });

  it("--json: install failure (provider.fetch throws) appears in failed+errors", async () => {
    const lockfile = [{ skill: "fail-skill" }];

    setupMocks({
      readFileSync: () => JSON.stringify(lockfile),
      isSkillInstalled: () => false,
      providerFetch: () => Promise.reject(new Error("Network timeout")),
    });
    const { importCommand } = await import("./import-cmd.js");

    await expect(importCommand("arcana-lock.json", { json: true })).rejects.toThrow("process.exit");

    const jsonCall = consoleLogSpy.mock.calls.find((call: unknown[]) => {
      try {
        const parsed = parseJson(call[0]);
        return parsed.failed !== undefined;
      } catch {
        return false;
      }
    });

    expect(jsonCall).toBeDefined();
    const output = parseJson(jsonCall![0]);
    expect(output.failed).toContain("fail-skill");
    expect(output.errors?.["fail-skill"]).toBe("Network timeout");
  });

  it("--json: skill already installed without --force appears in skipped", async () => {
    const lockfile = [{ skill: "existing-skill" }];

    setupMocks({
      readFileSync: () => JSON.stringify(lockfile),
      isSkillInstalled: () => true,
    });
    const { importCommand } = await import("./import-cmd.js");

    await importCommand("arcana-lock.json", { json: true });

    const jsonCall = consoleLogSpy.mock.calls.find((call: unknown[]) => {
      try {
        const parsed = parseJson(call[0]);
        return parsed.skipped !== undefined;
      } catch {
        return false;
      }
    });

    expect(jsonCall).toBeDefined();
    const output = parseJson(jsonCall![0]);
    expect(output.skipped).toContain("existing-skill");
    expect(output.installed).toEqual([]);
  });
});
