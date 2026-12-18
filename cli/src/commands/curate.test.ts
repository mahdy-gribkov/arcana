import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import { parseJson } from "../testing/json.js";
import type { ProjectContext } from "../utils/stack-tags.js";

const mockInstalled = vi.hoisted(() => ({
  listInstalledSkills: vi.fn(() => [] as string[]),
  readSkillContent: vi.fn((_name: string): { content: string; bytes: number } | null => null),
}));

const mockContext = vi.hoisted(() => ({
  detectProjectContext: vi.fn((): ProjectContext => ({
    name: "project",
    type: "Node.js",
    lang: "typescript",
    tags: ["typescript"],
    preferences: [],
    ruleFiles: [],
    claudeMdContent: null,
    installedSkills: [],
  })),
}));

const mockFs = vi.hoisted(() => ({
  getInstallDir: vi.fn(() => "/mock-install"),
  readSkillMeta: vi.fn(
    (): { version: string; installedAt: string; source: string; tags?: string[]; conflicts?: string[] } | null => ({
      version: "1.0.0",
      installedAt: "2026-01-01T00:00:00.000Z",
      source: "arcana",
      tags: ["typescript"],
    }),
  ),
}));

vi.mock("../utils/installed.js", () => mockInstalled);
vi.mock("../utils/project-context.js", () => mockContext);
vi.mock("../utils/fs.js", () => mockFs);
vi.mock("../utils/ui.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../utils/ui.js")>()),
}));
vi.mock("../utils/atomic.js", () => ({
  atomicWriteSync: vi.fn(),
}));
vi.mock("node:fs", () => ({
  // No pre-5.2 global _active.md in these tests; utils/active.test.ts covers its removal.
  existsSync: (path: string) => !String(path).endsWith("_active.md"),
  mkdirSync: () => {},
  rmSync: () => {},
}));

import { curateForContext, curateCommand, regenerateActive } from "./curate.js";

let logOutput: string[] = [];
const originalLog = console.log;

beforeEach(() => {
  vi.clearAllMocks();
  logOutput = [];
  console.log = (...args: unknown[]) => logOutput.push(args.join(" "));
  mockInstalled.listInstalledSkills.mockReturnValue([]);
  mockInstalled.readSkillContent.mockReturnValue(null);
  mockFs.readSkillMeta.mockReturnValue({
    version: "1.0.0",
    installedAt: "2026-01-01T00:00:00.000Z",
    source: "arcana",
    tags: ["typescript"],
  });
});

afterAll(() => {
  console.log = originalLog;
});

describe("curateForContext", () => {
  it("returns empty when no skills installed", () => {
    mockInstalled.listInstalledSkills.mockReturnValue([]);
    const result = curateForContext("/project", {});
    expect(result.selected).toEqual([]);
    expect(result.skipped).toEqual([]);
    expect(result.totalTokens).toBe(0);
  });

  it("selects skills within budget", () => {
    mockInstalled.listInstalledSkills.mockReturnValue(["typescript", "golang"]);
    mockInstalled.readSkillContent.mockReturnValue({ content: "# Skill", bytes: 1024 });

    const result = curateForContext("/project", {});
    expect(result.selected.length).toBe(2);
    expect(result.selected[0]!.name).toBe("typescript");
    expect(result.totalTokens).toBeGreaterThan(0);
  });

  it("skips skills that exceed budget", () => {
    mockInstalled.listInstalledSkills.mockReturnValue(["huge-skill"]);
    // Return a massive skill that exceeds the default 30% of 200k = 60k tokens
    // 60k tokens * 4 bytes/token = 240KB -> return bigger than that
    mockInstalled.readSkillContent.mockReturnValue({ content: "x".repeat(300_000), bytes: 300_000 });

    const result = curateForContext("/project", {});
    expect(result.skipped.length).toBe(1);
    expect(result.skipped[0]!.reason).toContain("Over budget");
  });

  it("force-includes specified skills", () => {
    mockInstalled.listInstalledSkills.mockReturnValue(["forced-skill"]);
    mockInstalled.readSkillContent.mockReturnValue({ content: "# Forced", bytes: 512 });

    const result = curateForContext("/project", { forceInclude: ["forced-skill"] });
    expect(result.selected.length).toBe(1);
    expect(result.selected[0]!.score).toBe(999);
    expect(result.selected[0]!.reasons).toContain("Force-included");
  });

  it("skips unreadable skills", () => {
    mockInstalled.listInstalledSkills.mockReturnValue(["broken"]);
    mockInstalled.readSkillContent.mockReturnValue(null);

    const result = curateForContext("/project", {});
    expect(result.skipped.length).toBe(1);
    expect(result.skipped[0]!.reason).toContain("unreadable");
  });

  it("resolves model context for budget calculation", () => {
    mockInstalled.listInstalledSkills.mockReturnValue(["small"]);
    mockInstalled.readSkillContent.mockReturnValue({ content: "# Small", bytes: 256 });

    // Use a known model
    const result = curateForContext("/project", { model: "claude-opus-4.6" });
    // Budget should be 30% of 200_000 = 60_000
    expect(result.budgetTokens).toBe(60_000);
  });

  it("uses custom budget percentage", () => {
    mockInstalled.listInstalledSkills.mockReturnValue(["small"]);
    mockInstalled.readSkillContent.mockReturnValue({ content: "# Small", bytes: 256 });

    const result = curateForContext("/project", { budgetPct: 50 });
    // Budget should be 50% of 200_000 = 100_000
    expect(result.budgetTokens).toBe(100_000);
    expect(result.budgetPct).toBe(50);
  });

  it("skips skills with skip verdict", () => {
    mockInstalled.listInstalledSkills.mockReturnValue(["skipped"]);
    mockInstalled.readSkillContent.mockReturnValue({ content: "# Rust", bytes: 256 });
    mockFs.readSkillMeta.mockReturnValue({ version: "1.0.0", installedAt: "", source: "arcana", tags: ["rust"] });

    const result = curateForContext("/project", {});
    expect(result.selected.length).toBe(0);
    expect(result.skipped).toEqual([{ name: "skipped", reason: "Not relevant to this project (score 0)" }]);
  });

  it("estimates tokens from byte size", () => {
    mockInstalled.listInstalledSkills.mockReturnValue(["skill"]);
    // 1024 bytes = 1 KB -> 256 tokens per KB -> 256 tokens
    mockInstalled.readSkillContent.mockReturnValue({ content: "x".repeat(1024), bytes: 1024 });

    const result = curateForContext("/project", {});
    expect(result.selected[0]!.tokens).toBe(256);
  });

  it("selects installed skills that match the project (installed is not a skip reason)", () => {
    mockInstalled.listInstalledSkills.mockReturnValue(["ts-dev", "testing"]);
    mockInstalled.readSkillContent.mockReturnValue({ content: "# Skill", bytes: 512 });
    mockFs.readSkillMeta.mockImplementation((name?: string) => ({
      version: "1.0.0",
      installedAt: "",
      source: "arcana",
      tags: name === "ts-dev" ? ["typescript", "react"] : ["testing", "vitest"],
    }));
    mockContext.detectProjectContext.mockReturnValueOnce({
      name: "project",
      type: "Next.js",
      lang: "typescript",
      tags: ["typescript", "react", "nextjs", "vitest"],
      preferences: [],
      ruleFiles: [],
      claudeMdContent: null,
      installedSkills: ["ts-dev", "testing"],
    });

    const result = curateForContext("/project", {});
    expect(result.selected.map((s) => s.name)).toEqual(["ts-dev", "testing"]);
    expect(result.selected[0]!.reasons).toEqual(["Tags: typescript, react", "Project language: typescript"]);
  });

  it("without saved tags, ranks by project tags named in the SKILL.md description", () => {
    mockInstalled.listInstalledSkills.mockReturnValue(["ts-dev", "go-dev"]);
    mockFs.readSkillMeta.mockReturnValue(null);
    mockInstalled.readSkillContent.mockImplementation((name: string) => ({
      content: `---\nname: ${name}\ndescription: "${name === "ts-dev" ? "Strict TypeScript review" : "Go services"}"\n---\n# body`,
      bytes: 256,
    }));

    const result = curateForContext("/project", {});
    expect(result.selected.map((s) => s.name)).toEqual(["ts-dev"]);
    expect(result.skipped.map((s) => s.name)).toEqual(["go-dev"]);
  });

  it("leaves out a skill that conflicts with one already selected", () => {
    mockInstalled.listInstalledSkills.mockReturnValue(["a-skill", "b-skill"]);
    mockInstalled.readSkillContent.mockReturnValue({ content: "# Skill", bytes: 256 });
    mockFs.readSkillMeta.mockImplementation((name?: string) => ({
      version: "1.0.0",
      installedAt: "",
      source: "arcana",
      tags: ["typescript"],
      conflicts: name === "b-skill" ? ["a-skill"] : undefined,
    }));

    const result = curateForContext("/project", {});
    expect(result.selected.map((s) => s.name)).toEqual(["a-skill"]);
    expect(result.skipped).toEqual([{ name: "b-skill", reason: "Conflicts with selected a-skill" }]);
  });
});

describe("curateCommand", () => {
  it("outputs JSON when json flag set", () => {
    mockInstalled.listInstalledSkills.mockReturnValue(["ts"]);
    mockInstalled.readSkillContent.mockReturnValue({ content: "# TS", bytes: 256 });

    curateCommand({ json: true });

    const output = parseJson(logOutput[0]!);
    expect(output.selected).toBeDefined();
    expect(output.totalTokens).toBeDefined();
  });

  it("shows error when no skills installed", () => {
    mockInstalled.listInstalledSkills.mockReturnValue([]);

    curateCommand({ json: true });

    const output = parseJson(logOutput[0]!);
    expect(output.error).toContain("No skills installed");
  });

  it("displays budget bar in non-JSON mode", () => {
    mockInstalled.listInstalledSkills.mockReturnValue(["ts"]);
    mockInstalled.readSkillContent.mockReturnValue({ content: "# TS", bytes: 256 });

    curateCommand({});

    expect(logOutput.some((l) => l.includes("tokens"))).toBe(true);
  });

  it("JSON mode writes _active.md and returns selected/skipped in output", () => {
    mockInstalled.listInstalledSkills.mockReturnValue(["ts", "golang"]);
    mockInstalled.readSkillContent.mockReturnValue({ content: "# Skill content", bytes: 512 });

    curateCommand({ json: true });

    const output = parseJson(logOutput[0]!);
    expect(output.selected).toBeDefined();
    expect(output.selected?.length).toBe(2);
    expect(output.skipped).toBeDefined();
    expect(output.totalTokens).toBeGreaterThan(0);
    expect(output.budgetTokens).toBeGreaterThan(0);
    expect(output.path).toBeDefined();
  });
});

describe("curateForContext additional coverage", () => {
  it("force-include skill that exceeds budget is skipped with reason (line 86)", () => {
    mockInstalled.listInstalledSkills.mockReturnValue(["huge-forced"]);
    // Return a massive skill that exceeds budget
    mockInstalled.readSkillContent.mockReturnValue({ content: "x".repeat(300_000), bytes: 300_000 });

    const result = curateForContext("/project", { forceInclude: ["huge-forced"] });
    expect(result.skipped.length).toBe(1);
    expect(result.skipped[0]!.reason).toContain("Force-included but exceeds budget");
  });

  it("skill with unreadable content is skipped (line 100)", () => {
    mockInstalled.listInstalledSkills.mockReturnValue(["broken-skill"]);
    mockInstalled.readSkillContent.mockReturnValue(null);

    const result = curateForContext("/project", {});
    expect(result.skipped.length).toBe(1);
    expect(result.skipped[0]!.reason).toBe("Content unreadable");
  });

  it("force-include with null content is silently skipped", () => {
    mockInstalled.listInstalledSkills.mockReturnValue(["no-content"]);
    mockInstalled.readSkillContent.mockReturnValue(null);

    const result = curateForContext("/project", { forceInclude: ["no-content"] });
    // null content means the skill is silently skipped (line 82: if (!content) continue)
    expect(result.selected.length).toBe(0);
  });
});

describe("regenerateActive", () => {
  it("creates _active.md with each selected skill", () => {
    mockInstalled.listInstalledSkills.mockReturnValue(["ts", "golang"]);
    mockInstalled.readSkillContent.mockReturnValue({ content: "# Skill body", bytes: 512 });

    const result = regenerateActive({ budgetPct: 30 });

    expect(result?.selected.length).toBe(2);
    expect(result?.totalTokens).toBeGreaterThan(0);
  });

  it("skips content insertion when readSkillContent returns null during file generation", () => {
    mockInstalled.listInstalledSkills.mockReturnValue(["ghost"]);
    // First call (during curateForContext) returns valid content, second (during file generation) returns null
    let callCount = 0;
    mockInstalled.readSkillContent.mockImplementation(() => {
      callCount++;
      if (callCount <= 1) return { content: "# Ghost", bytes: 256 };
      return null;
    });

    const result = regenerateActive();
    expect(result?.selected.length).toBe(1);
  });
});
