import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { parseJson } from "../testing/json.js";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, symlinkSync, lstatSync, chmodSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

let tempHome: string;

vi.mock("node:os", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:os")>();
  return { ...actual, homedir: () => tempHome };
});

beforeEach(() => {
  tempHome = mkdtempSync(join(tmpdir(), "arcana-clean-test-"));
  // config.ts computes the default installDir from homedir() at import, so each test loads it fresh
  vi.resetModules();
});

afterEach(() => {
  rmSync(tempHome, { recursive: true, force: true });
});

function writeCache(...files: string[]): string {
  const cacheDir = join(tempHome, ".arcana", "cache");
  mkdirSync(cacheDir, { recursive: true });
  for (const f of files) writeFileSync(join(cacheDir, f), "{}");
  return cacheDir;
}

async function run(opts: Parameters<typeof import("./clean.js").cleanCommand>[0]) {
  const { cleanCommand } = await import("./clean.js");
  const spy = vi.spyOn(console, "log").mockImplementation(() => {});
  cleanCommand({ json: true, ...opts });
  const out = parseJson(spy.mock.calls.at(-1)![0]);
  spy.mockRestore();
  return out;
}

describe("cleanCommand", () => {
  it("reports nothing to clean when no data exists", async () => {
    const out = await run({});
    expect(out).toMatchObject({ dryRun: true, actions: 0, removedSymlinks: [], removedCacheFiles: [] });
    expect(out.reclaimedMB).toBe(0);
  });

  it("previews without deleting when --yes is not given", async () => {
    const cacheDir = writeCache("c.json");
    const out = await run({});
    expect(out.dryRun).toBe(true);
    expect(out.removedCacheFiles).toEqual(["c.json"]);
    expect(existsSync(join(cacheDir, "c.json"))).toBe(true);
  });

  it("--dry-run wins over --yes", async () => {
    const cacheDir = writeCache("c.json");
    const out = await run({ yes: true, dryRun: true });
    expect(out.dryRun).toBe(true);
    expect(existsSync(join(cacheDir, "c.json"))).toBe(true);
  });

  it("deletes Arcana's cache with --yes", async () => {
    const cacheDir = writeCache("a.json", "b.json");
    const out = await run({ yes: true });
    expect(out.removedCacheFiles?.toSorted()).toEqual(["a.json", "b.json"]);
    expect(out.actions).toBe(2);
    expect(existsSync(join(cacheDir, "a.json"))).toBe(false);
  });

  it("removes only broken links into Arcana's install dir; keeps relative and foreign links", async () => {
    const linkDir = join(tempHome, ".claude", "skills");
    const installDir = join(tempHome, ".agents", "skills");
    mkdirSync(join(installDir, "live"), { recursive: true });
    writeFileSync(join(installDir, "live", "SKILL.md"), "ok");
    mkdirSync(linkDir, { recursive: true });
    // A working relative link: resolved against the link's folder, not process.cwd()
    symlinkSync("../../.agents/skills/live", join(linkDir, "live"));
    // A broken link into the install dir: a skill Arcana removed
    symlinkSync("../../.agents/skills/gone", join(linkDir, "gone"));
    // A broken link somewhere else: not Arcana's, left alone
    symlinkSync(join(tempHome, "elsewhere", "missing"), join(linkDir, "foreign"));

    const out = await run({ yes: true });
    expect(out.removedSymlinks).toEqual(["gone"]);
    expect(lstatSync(join(linkDir, "live")).isSymbolicLink()).toBe(true);
    expect(lstatSync(join(linkDir, "foreign")).isSymbolicLink()).toBe(true);
    expect(() => lstatSync(join(linkDir, "gone"))).toThrow();
  });

  it("exits 1 when a broken link cannot be removed", async () => {
    const linkDir = join(tempHome, ".claude", "skills");
    mkdirSync(join(tempHome, ".agents", "skills"), { recursive: true });
    mkdirSync(linkDir, { recursive: true });
    symlinkSync("../../.agents/skills/gone", join(linkDir, "gone"));
    chmodSync(linkDir, 0o555);
    try {
      const out = await run({ yes: true });
      expect(out.failedSymlinks).toEqual(["gone"]);
      expect(process.exitCode).toBe(1);
    } finally {
      chmodSync(linkDir, 0o755);
      process.exitCode = undefined;
    }
  });

  it("never touches Claude Code data, even with --yes", async () => {
    const projDir = join(tempHome, ".claude", "projects", "-tmp-gone");
    mkdirSync(projDir, { recursive: true });
    writeFileSync(join(projDir, "a.jsonl"), "x");
    mkdirSync(join(tempHome, ".claude", "debug"), { recursive: true });
    writeFileSync(join(tempHome, ".claude", "debug", "d.txt"), "data");

    const out = await run({ yes: true });
    expect(out.actions).toBe(0);
    expect(existsSync(join(projDir, "a.jsonl"))).toBe(true);
    expect(existsSync(join(tempHome, ".claude", "debug", "d.txt"))).toBe(true);
  });

  it("prints a preview, then the result, in a terminal", async () => {
    writeCache("c.json");
    const { cleanCommand } = await import("./clean.js");
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    cleanCommand({});
    cleanCommand({ yes: true });
    cleanCommand({ yes: true });
    const output = spy.mock.calls.map((c) => String(c[0])).join("\n");
    spy.mockRestore();
    expect(output).toContain("Preview only");
    expect(output).toContain("Run again with --yes");
    expect(output).toContain("Removed 1 items");
    expect(output).toContain("Nothing to clean.");
  });
});
