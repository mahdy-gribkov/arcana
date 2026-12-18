import { describe, it, expect, vi, beforeEach, afterEach, type MockInstance } from "vitest";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { Provider } from "../providers/base.js";
import type { SkillMeta } from "../types.js";
import { parseJson } from "../testing/json.js";
import { fakeProvider, fakeSkill, type FakeSkill } from "../testing/fake-provider.js";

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

beforeEach(() => {
  tempHome = mkdtempSync(join(tmpdir(), "arcana-update-test-"));
  providers.clear();
  vi.resetModules();
  logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(process, "exit").mockImplementation(((code: number) => {
    throw new Error(`exit ${code}`);
  }) as never);
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(tempHome, { recursive: true, force: true });
});

const out = () => parseJson(logSpy.mock.calls.at(-1)![0]);
const version = (name: string) =>
  (JSON.parse(readFileSync(join(tempHome, ".agents", "skills", name, ".arcana-meta.json"), "utf-8")) as SkillMeta)
    .version;

/** Install each skill through the real pipeline from a provider named "arcana". */
async function installed(skills: Record<string, FakeSkill>): Promise<void> {
  const { installOneCore } = await import("../utils/install-core.js");
  const p = fakeProvider("arcana", skills);
  for (const name of Object.keys(skills)) await installOneCore(name, p, {});
}

async function update(names: string[], opts: Parameters<typeof import("./update.js").updateCommand>[1]) {
  const { updateCommand } = await import("./update.js");
  return updateCommand(names, { json: true, ...opts });
}

describe("updateCommand", () => {
  it("exits 1 when no skills are named and --all is not set", async () => {
    await expect(update([], {})).rejects.toThrow("exit 1");
    expect(out()).toEqual({ error: "Specify a skill name or use --all" });
  });

  it("--all with nothing installed is success", async () => {
    await update([], { all: true });
    expect(out()).toEqual({ updated: [], upToDate: [], skipped: [], failed: [] });
  });

  it("a named skill that is not installed fails with exit 1", async () => {
    await expect(update(["skill-a"], {})).rejects.toThrow("exit 1");
    expect(out()).toMatchObject({ failed: ["skill-a"], errors: { "skill-a": "Not installed" } });
  });

  it("rejects an invalid name before anything else", async () => {
    await expect(update(["../x"], {})).rejects.toThrow("exit 1");
    expect(out().failed).toEqual(["../x"]);
  });

  it("updates a newer version and reports an up-to-date one", async () => {
    await installed({ "skill-a": fakeSkill("skill-a", "1.0.0"), "skill-b": fakeSkill("skill-b", "1.0.0") });
    providers.set(
      "arcana",
      fakeProvider("arcana", { "skill-a": fakeSkill("skill-a", "2.0.0"), "skill-b": fakeSkill("skill-b", "1.0.0") }),
    );

    await update(["skill-a", "skill-b"], {});

    expect(out()).toMatchObject({ updated: ["skill-a"], upToDate: ["skill-b"], failed: [] });
    expect(version("skill-a")).toBe("2.0.0");
  });

  it("--dry-run reports and writes nothing", async () => {
    await installed({ "skill-a": fakeSkill("skill-a", "1.0.0") });
    providers.set("arcana", fakeProvider("arcana", { "skill-a": fakeSkill("skill-a", "2.0.0") }));

    await update([], { all: true, dryRun: true });

    expect(out()).toMatchObject({ dryRun: true, wouldUpdate: [{ name: "skill-a", from: "1.0.0", to: "2.0.0" }] });
    expect(version("skill-a")).toBe("1.0.0");
  });

  it("--all skips a skill its provider no longer lists; a named one fails", async () => {
    await installed({ "skill-a": fakeSkill("skill-a", "1.0.0") });
    providers.set("arcana", fakeProvider("arcana", {}));

    await update([], { all: true });
    expect(out()).toMatchObject({ skipped: ["skill-a"], failed: [] });

    await expect(update(["skill-a"], {})).rejects.toThrow("exit 1");
    expect(out()).toMatchObject({ failed: ["skill-a"], errors: { "skill-a": "not on arcana" } });
  });

  it("--provider limits the update to skills installed from that provider", async () => {
    await installed({ "skill-a": fakeSkill("skill-a", "1.0.0") });
    providers.set("arcana", fakeProvider("arcana", { "skill-a": fakeSkill("skill-a", "2.0.0") }));

    await update([], { all: true, provider: "anthropics" });

    expect(out()).toMatchObject({ updated: [], skipped: ["skill-a"] });
    expect(version("skill-a")).toBe("1.0.0");
  });

  it("a fetch error fails that skill with its message and exit 1", async () => {
    await installed({ "skill-a": fakeSkill("skill-a", "1.0.0") });
    const p = fakeProvider("arcana", { "skill-a": fakeSkill("skill-a", "2.0.0") });
    p.fetch = () => Promise.reject(new Error("HTTP 500"));
    providers.set("arcana", p);

    await expect(update([], { all: true })).rejects.toThrow("exit 1");
    expect(out()).toMatchObject({ updated: [], failed: ["skill-a"], errors: { "skill-a": "HTTP 500" } });
    expect(version("skill-a")).toBe("1.0.0");
  });
});
