import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

vi.mock("./installed.js", () => ({
  listInstalledSkills: () => [],
  readSkillContent: (name: string) => ({ content: `# ${name} body`, bytes: 10 }),
}));

const { activeFilePath, writeActiveFile } = await import("./active.js");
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
});
afterEach(() => {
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
