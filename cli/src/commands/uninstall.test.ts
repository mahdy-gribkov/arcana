import { describe, it, expect, vi, beforeEach, afterEach, type MockInstance } from "vitest";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  rmSync,
  existsSync,
  symlinkSync,
  lstatSync,
  readFileSync,
  readdirSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { parseJson } from "../testing/json.js";

let tempHome: string;

vi.mock("node:os", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:os")>();
  return { ...actual, homedir: () => tempHome };
});

/** A skill folder with Arcana's meta and a lock entry, as `arcana install` leaves it. */
function installFake(name: string): string {
  const dir = join(tempHome, ".agents", "skills", name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "SKILL.md"), `---\nname: ${name}\n---\nBody`);
  writeFileSync(join(dir, ".arcana-meta.json"), JSON.stringify({ version: "1.0.0", source: "arcana" }));
  const lockPath = join(tempHome, ".arcana", "arcana-lock.json");
  mkdirSync(join(tempHome, ".arcana"), { recursive: true });
  const entries = existsSync(lockPath) ? (JSON.parse(readFileSync(lockPath, "utf-8")) as unknown[]) : [];
  entries.push({ skill: name, version: "1.0.0", hash: "h", source: "arcana", installedAt: "2026-01-01T00:00:00Z" });
  writeFileSync(lockPath, JSON.stringify(entries));
  return dir;
}

function lockSkills(): string[] {
  const lockPath = join(tempHome, ".arcana", "arcana-lock.json");
  return (JSON.parse(readFileSync(lockPath, "utf-8")) as { skill: string }[]).map((e) => e.skill);
}

describe("uninstall (real files in a scratch home)", () => {
  let consoleLogSpy: MockInstance;
  let processExitSpy: MockInstance;

  beforeEach(() => {
    tempHome = mkdtempSync(join(tmpdir(), "arcana-uninstall-test-"));
    vi.resetModules();
    consoleLogSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    processExitSpy = vi.spyOn(process, "exit").mockImplementation(() => {
      throw new Error("process.exit");
    });
  });

  afterEach(() => {
    consoleLogSpy.mockRestore();
    processExitSpy.mockRestore();
    rmSync(tempHome, { recursive: true, force: true });
  });

  it("exits with error when no skills provided", async () => {
    const { uninstallCommand } = await import("./uninstall.js");
    await expect(uninstallCommand([], { json: true })).rejects.toThrow("process.exit");
    expect(consoleLogSpy).toHaveBeenCalledWith(JSON.stringify({ error: "No skill specified" }));
  });

  it("returns error for non-existent skill", async () => {
    const { uninstallCommand } = await import("./uninstall.js");
    await expect(uninstallCommand(["nonexistent"], { json: true })).rejects.toThrow("process.exit");
    const output = parseJson(consoleLogSpy.mock.calls[0]?.[0]);
    expect(output).toMatchObject({ uninstalled: "nonexistent", success: false, error: "Not installed" });
  });

  it("removes the folder and its lock entry, keeps the others, and backs it up", async () => {
    const dir = installFake("testing");
    installFake("go-dev");
    const { uninstallCommand } = await import("./uninstall.js");
    await uninstallCommand(["testing"], { json: true });

    expect(existsSync(dir)).toBe(false);
    expect(lockSkills()).toEqual(["go-dev"]);
    expect(readdirSync(join(tempHome, ".arcana", "backups")).some((d) => d.startsWith("testing_"))).toBe(true);
    const output = parseJson(consoleLogSpy.mock.calls[0]?.[0]);
    expect(output).toMatchObject({ uninstalled: "testing", success: true, version: "1.0.0" });
    expect(processExitSpy).not.toHaveBeenCalled();
  });

  it("returns a results array for several skills and drops each lock entry", async () => {
    installFake("skill-one");
    const { uninstallCommand } = await import("./uninstall.js");
    await expect(uninstallCommand(["skill-one", "skill-two"], { json: true })).rejects.toThrow("process.exit");

    const output = parseJson(consoleLogSpy.mock.calls[0]?.[0]);
    expect(output.results).toHaveLength(2);
    expect(output.results?.[0]).toMatchObject({ name: "skill-one", success: true });
    expect(output.results?.[1]).toMatchObject({ name: "skill-two", success: false, error: "Not installed" });
    expect(lockSkills()).toEqual([]);
  });

  it("removes absolute and relative links to the skill, not links to a skill with a longer name", async () => {
    installFake("test-skill");
    installFake("test-skill-two");
    const linkDir = join(tempHome, ".claude", "skills");
    mkdirSync(linkDir, { recursive: true });
    symlinkSync(join(tempHome, ".agents", "skills", "test-skill"), join(linkDir, "abs"));
    symlinkSync("../../.agents/skills/test-skill", join(linkDir, "rel"));
    symlinkSync("../../.agents/skills/test-skill-two", join(linkDir, "other"));

    const { uninstallSkill } = await import("./uninstall.js");
    const result = uninstallSkill("test-skill");

    expect(result).toMatchObject({ success: true, symlinksRemoved: 2 });
    expect(() => lstatSync(join(linkDir, "abs"))).toThrow();
    expect(() => lstatSync(join(linkDir, "rel"))).toThrow();
    expect(lstatSync(join(linkDir, "other")).isSymbolicLink()).toBe(true);
  });
});

describe("uninstall - declined confirmation", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it.each([[["one"]], [["one", "two"]]])("answering No for %j exits 1 and removes nothing", async (names) => {
    const exitSpy = vi.spyOn(process, "exit").mockImplementation(((code: number) => {
      throw new Error(`exit ${code}`);
    }) as never);
    vi.spyOn(console, "log").mockImplementation(() => {});
    const rm = vi.fn();
    vi.doMock("node:fs", () => ({ existsSync: vi.fn(() => true), rmSync: rm, unlinkSync: rm }));
    vi.doMock("@clack/prompts", () => ({
      intro: vi.fn(),
      cancel: vi.fn(),
      spinner: vi.fn(() => ({ start: vi.fn(), stop: vi.fn(), message: vi.fn(), fail: vi.fn() })),
      log: { info: vi.fn(), warn: vi.fn() },
    }));
    vi.doMock("../utils/prompt.js", () => ({ confirm: vi.fn(() => Promise.resolve(false)) }));
    vi.doMock("../utils/fs.js", async () => ({
      isInside: (await vi.importActual<typeof import("../utils/fs.js")>("../utils/fs.js")).isInside,
      getSkillDir: (n: string) => `/fake/skills/${n}`,
      listSymlinks: () => [],
      readSkillMeta: () => null,
    }));
    vi.doMock("../utils/validate.js", () => ({ validateSlug: vi.fn() }));

    const { uninstallCommand } = await import("./uninstall.js");
    await expect(uninstallCommand(names, {})).rejects.toThrow("exit 1");
    expect(exitSpy).toHaveBeenCalledWith(1);
    expect(rm).not.toHaveBeenCalled();
  });
});
