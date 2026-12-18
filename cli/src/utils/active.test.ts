import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

vi.mock("./installed.js", () => ({
  listInstalledSkills: () => [],
  readSkillContent: (name: string) => ({ content: `# ${name} body`, bytes: 10 }),
}));

const { activeFilePath, writeActiveFile, retireLegacyActiveFile } = await import("./active.js");
const { clearConfigCache } = await import("./config.js");
const { regenerateActive } = await import("../commands/curate.js");

let root: string;
const result = (names: string[]) => ({
  selected: names.map((name) => ({ name, score: 1, tokens: 10, reasons: [] })),
  skipped: [],
  totalTokens: 10 * names.length,
  budgetTokens: 1000,
  budgetPct: 1,
});

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "arcana-active-"));
  // Never read or touch the real ~/.agents/skills from a test.
  vi.stubEnv("ARCANA_INSTALL_DIR", join(root, "install"));
  clearConfigCache();
});
afterEach(() => {
  vi.unstubAllEnvs();
  clearConfigCache();
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

describe("per-project active file", () => {
  it("writes one file per project, so curating project B leaves project A's file alone", () => {
    const a = join(root, "a");
    const b = join(root, "b");
    mkdirSync(a);
    mkdirSync(b);

    writeActiveFile(a, result(["alpha"]));
    writeActiveFile(b, result(["beta"]));

    expect(activeFilePath(a)).toBe(join(a, ".arcana", "active.md"));
    expect(readFileSync(activeFilePath(a), "utf-8")).toContain("# alpha body");
    expect(readFileSync(activeFilePath(a), "utf-8")).not.toContain("beta");
    expect(readFileSync(activeFilePath(b), "utf-8")).toContain("# beta body");
  });

  it("keeps the generated folder out of git and does not record the absolute project path", () => {
    writeActiveFile(root, result(["alpha"]));
    expect(readFileSync(join(root, ".arcana", ".gitignore"), "utf-8")).toContain("*");
    expect(readFileSync(activeFilePath(root), "utf-8")).not.toContain(root);
    expect(statSync(activeFilePath(root)).mode & 0o777).toBe(0o644);
  });

  it("regenerateActive refreshes only a project that was curated before", () => {
    vi.spyOn(process, "cwd").mockReturnValue(root);
    expect(regenerateActive()).toBeNull();
    expect(existsSync(join(root, ".arcana"))).toBe(false);

    mkdirSync(join(root, ".arcana"));
    writeFileSync(activeFilePath(root), "old");
    expect(regenerateActive()).not.toBeNull();
    expect(readFileSync(activeFilePath(root), "utf-8")).toContain("# Active Skills (0)");
  });
});

describe("the pre-5.2 global _active.md", () => {
  it("is removed once, with a notice on stderr, the first time active files are refreshed", () => {
    const legacy = join(root, "install", "_active.md");
    mkdirSync(join(root, "install"), { recursive: true });
    writeFileSync(legacy, "# Active Skills (old, shared)");
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(process, "cwd").mockReturnValue(root);

    regenerateActive();
    expect(existsSync(legacy)).toBe(false);
    // printWarning: the warning line, then its hint line.
    expect(err).toHaveBeenCalledTimes(2);
    expect(String(err.mock.calls[0]![0])).toContain("warning:");
    expect(String(err.mock.calls[1]![0])).toContain(".arcana/active.md");

    expect(retireLegacyActiveFile()).toBeNull();
    expect(err).toHaveBeenCalledTimes(2);
  });
});
