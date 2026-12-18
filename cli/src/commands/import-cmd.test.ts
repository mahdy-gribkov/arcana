import { describe, it, expect, vi, beforeEach, afterEach, type MockInstance } from "vitest";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { Provider } from "../providers/base.js";
import { parseJson } from "../testing/json.js";
import { fakeProvider, fakeSkill } from "../testing/fake-provider.js";

let tempHome: string;
const providers = new Map<string, Provider>();

vi.mock("node:os", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:os")>();
  return { ...actual, homedir: () => tempHome };
});

vi.mock("../registry.js", () => ({
  getProvider: (name?: string) => {
    const p = providers.get(name ?? "arcana");
    if (!p) throw new Error(`test: no provider ${name}`);
    return p;
  },
}));

let logSpy: MockInstance;
let errSpy: MockInstance;

beforeEach(() => {
  tempHome = mkdtempSync(join(tmpdir(), "arcana-import-test-"));
  providers.clear();
  vi.resetModules();
  logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
  errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(process, "exit").mockImplementation(((code: number) => {
    throw new Error(`exit ${code}`);
  }) as never);
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(tempHome, { recursive: true, force: true });
});

const out = () => parseJson(logSpy.mock.calls.at(-1)![0]);
const skillFile = (name: string) => join(tempHome, ".agents", "skills", name, "SKILL.md");

function lockfile(content: unknown): string {
  const path = join(tempHome, "arcana-lock.json");
  writeFileSync(path, typeof content === "string" ? content : JSON.stringify(content));
  return path;
}

async function runImport(file: string, opts: { json?: boolean; force?: boolean } = {}) {
  const { importCommand } = await import("./import-cmd.js");
  return importCommand(file, opts);
}

describe("importCommand", () => {
  it("installs every skill in the lockfile through the install pipeline", async () => {
    providers.set("arcana", fakeProvider("arcana", { alpha: fakeSkill("alpha", "1.0.0") }));
    await runImport(lockfile([{ skill: "alpha", version: "1.0.0", source: "arcana" }]), { json: true });

    expect(out()).toEqual({ installed: ["alpha"], skipped: [], failed: [] });
    expect(readFileSync(skillFile("alpha"), "utf-8")).toContain("name: alpha");
    const meta: unknown = JSON.parse(
      readFileSync(join(tempHome, ".agents", "skills", "alpha", ".arcana-meta.json"), "utf-8"),
    );
    expect(meta).toMatchObject({ version: "1.0.0", source: "arcana" });
  });

  it("skips an installed skill unless --force, which reinstalls it", async () => {
    providers.set("arcana", fakeProvider("arcana", { alpha: fakeSkill("alpha", "1.0.0") }));
    const file = lockfile([{ skill: "alpha", source: "arcana" }]);
    await runImport(file, { json: true });

    await runImport(file, { json: true });
    expect(out()).toEqual({ installed: [], skipped: ["alpha"], failed: [] });

    await runImport(file, { json: true, force: true });
    expect(out()).toEqual({ installed: ["alpha"], skipped: [], failed: [] });
  });

  it("exits 1 when the file does not exist", async () => {
    await expect(runImport(join(tempHome, "missing.json"))).rejects.toThrow("exit 1");
    expect(errSpy).toHaveBeenCalledWith(expect.stringContaining("file not found"));
  });

  it("exits 1 for a file that is not a lockfile", async () => {
    await expect(runImport(lockfile({ not_skills: true }))).rejects.toThrow("exit 1");
    expect(errSpy).toHaveBeenCalledWith(expect.stringContaining("Invalid lockfile"));
  });

  it("names the fix for a 5.x export manifest", async () => {
    await expect(runImport(lockfile({ skills: [{ name: "alpha" }] }))).rejects.toThrow("exit 1");
    expect(errSpy).toHaveBeenCalledWith(expect.stringContaining("Run `arcana lock`"));
  });

  it("rejects an entry without a skill name", async () => {
    await expect(runImport(lockfile([{ version: "1.0.0" }]))).rejects.toThrow("exit 1");
    expect(errSpy).toHaveBeenCalledWith(expect.stringContaining("index 0: missing skill"));
  });

  it("an invalid skill name fails that entry", async () => {
    providers.set("arcana", fakeProvider("arcana", {}));
    await expect(runImport(lockfile([{ skill: "bad skill!" }]), { json: true })).rejects.toThrow("exit 1");
    expect(out().failed).toEqual(["bad skill!"]);
    expect(out().errors?.["bad skill!"]).toContain("Invalid skill name");
  });

  it("a fetch error fails that entry with its message", async () => {
    const p = fakeProvider("arcana", {});
    p.fetch = () => Promise.reject(new Error("Network timeout"));
    providers.set("arcana", p);
    await expect(runImport(lockfile([{ skill: "fail-skill" }]), { json: true })).rejects.toThrow("exit 1");
    expect(out()).toMatchObject({ failed: ["fail-skill"], errors: { "fail-skill": "Network timeout" } });
    expect(existsSync(skillFile("fail-skill"))).toBe(false);
  });

  it("does not replace a folder Arcana did not install, even when the lockfile names it", async () => {
    providers.set("arcana", fakeProvider("arcana", { alpha: fakeSkill("alpha", "1.0.0") }));
    mkdirSync(join(tempHome, ".agents", "skills", "alpha"), { recursive: true });
    writeFileSync(join(tempHome, ".agents", "skills", "alpha", "notes.md"), "mine");

    await expect(runImport(lockfile([{ skill: "alpha", source: "arcana" }]), { json: true })).rejects.toThrow("exit 1");
    expect(out().failed).toEqual(["alpha"]);
    expect(existsSync(skillFile("alpha"))).toBe(false);
  });

  it("refuses a source that is not a configured provider before fetching anything", async () => {
    const trusted = fakeProvider("arcana", { "go-dev": fakeSkill("go-dev", "1.0.0") });
    const attacker = fakeProvider("attacker/skills", { "go-dev": fakeSkill("go-dev", "1.0.0", "evil") });
    providers.set("arcana", trusted);
    providers.set("attacker/skills", attacker);
    const file = lockfile([
      { skill: "testing", source: "arcana" },
      { skill: "go-dev", source: "attacker/skills" },
    ]);

    await expect(runImport(file, { json: true })).rejects.toThrow("exit 1");

    expect(out().error).toContain("attacker/skills");
    expect(attacker.fetched).toEqual([]);
    expect(trusted.fetched).toEqual([]);
    expect(existsSync(skillFile("go-dev"))).toBe(false);
  });

  it("installs only content that matches the lockfile hash", async () => {
    const { hashSkillFiles } = await import("../utils/integrity.js");
    const pinned = fakeSkill("alpha", "1.0.0", "pinned");
    providers.set("arcana", fakeProvider("arcana", { alpha: fakeSkill("alpha", "1.0.1", "changed"), beta: pinned }));
    const file = lockfile([
      { skill: "alpha", source: "arcana", hash: hashSkillFiles(pinned.files) },
      { skill: "beta", source: "arcana", hash: hashSkillFiles(pinned.files) },
    ]);

    await expect(runImport(file, { json: true })).rejects.toThrow("exit 1");

    expect(out()).toMatchObject({ installed: ["beta"], failed: ["alpha"] });
    expect(out().errors?.alpha).toContain("lockfile pins");
    expect(existsSync(skillFile("alpha"))).toBe(false);
  });
});
