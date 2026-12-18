import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mkdtempSync, existsSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { detectProjectContext } from "../utils/project-context.js";
import { detectInstalledTools, initCommand, SKILL_SUGGESTIONS, SKILL_SUGGESTIONS_DEFAULT } from "./init.js";

const prompts = vi.hoisted(() => ({
  multiselect: vi.fn(),
  confirm: vi.fn(),
}));
vi.mock("@clack/prompts", () => ({
  intro: vi.fn(),
  outro: vi.fn(),
  note: vi.fn(),
  cancel: vi.fn(),
  isCancel: () => false,
  multiselect: prompts.multiselect,
  confirm: prompts.confirm,
  log: { step: vi.fn(), info: vi.fn(), warn: vi.fn(), success: vi.fn() },
}));

const EMPTY_HOME = mkdtempSync(join(tmpdir(), "arcana-empty-home-"));

describe("detectProjectContext", () => {
  it("detects Go project from go.mod", () => {
    const dir = mkdtempSync(join(tmpdir(), "arcana-init-test-"));
    writeFileSync(join(dir, "go.mod"), "module example.com/test\n\ngo 1.23", "utf-8");
    const result = detectProjectContext(dir);
    expect(result.type).toBe("Go");
    expect(result.lang).toBe("go");
  });

  it("detects Rust project from Cargo.toml", () => {
    const dir = mkdtempSync(join(tmpdir(), "arcana-init-test-"));
    writeFileSync(join(dir, "Cargo.toml"), '[package]\nname = "test"', "utf-8");
    const result = detectProjectContext(dir);
    expect(result.type).toBe("Rust");
    expect(result.lang).toBe("rust");
  });

  it("detects Python project from requirements.txt", () => {
    const dir = mkdtempSync(join(tmpdir(), "arcana-init-test-"));
    writeFileSync(join(dir, "requirements.txt"), "flask==2.0\n", "utf-8");
    const result = detectProjectContext(dir);
    expect(result.type).toBe("Python");
    expect(result.lang).toBe("python");
  });

  it("detects Python project from pyproject.toml", () => {
    const dir = mkdtempSync(join(tmpdir(), "arcana-init-test-"));
    writeFileSync(join(dir, "pyproject.toml"), "[project]\nname = 'test'", "utf-8");
    const result = detectProjectContext(dir);
    expect(result.type).toBe("Python");
    expect(result.lang).toBe("python");
  });

  it("detects Next.js project from package.json with next dependency", () => {
    const dir = mkdtempSync(join(tmpdir(), "arcana-init-test-"));
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify({ name: "test", dependencies: { next: "15.0.0" } }),
      "utf-8",
    );
    const result = detectProjectContext(dir);
    expect(result.type).toBe("Next.js");
    expect(result.lang).toBe("typescript");
  });

  it("detects React project from package.json with react dependency", () => {
    const dir = mkdtempSync(join(tmpdir(), "arcana-init-test-"));
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify({ name: "test", dependencies: { react: "19.0.0" } }),
      "utf-8",
    );
    const result = detectProjectContext(dir);
    expect(result.type).toBe("React");
    expect(result.lang).toBe("typescript");
  });

  it("detects generic Node.js project from package.json without frameworks", () => {
    const dir = mkdtempSync(join(tmpdir(), "arcana-init-test-"));
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify({ name: "test", dependencies: { express: "4.0.0" } }),
      "utf-8",
    );
    const result = detectProjectContext(dir);
    expect(result.type).toBe("Node.js");
    expect(result.lang).toBe("typescript");
  });

  it("returns Unknown for empty directory", () => {
    const dir = mkdtempSync(join(tmpdir(), "arcana-init-test-"));
    const result = detectProjectContext(dir);
    expect(result.type).toBe("Unknown");
    expect(result.lang).toBe("general");
  });

  it("uses directory basename as project name", () => {
    const dir = mkdtempSync(join(tmpdir(), "my-cool-project-"));
    const result = detectProjectContext(dir);
    expect(result.name).toContain("my-cool-project");
  });

  it("prioritizes Go over Node.js when both exist", () => {
    const dir = mkdtempSync(join(tmpdir(), "arcana-init-test-"));
    writeFileSync(join(dir, "go.mod"), "module test\ngo 1.23", "utf-8");
    writeFileSync(join(dir, "package.json"), '{"name":"test"}', "utf-8");
    const result = detectProjectContext(dir);
    expect(result.type).toBe("Go");
  });
});

describe("SKILL_SUGGESTIONS", () => {
  it("has suggestions for Go projects", () => {
    expect(SKILL_SUGGESTIONS["Go"]).toBeDefined();
    expect(SKILL_SUGGESTIONS["Go"]!.length).toBeGreaterThan(0);
    expect(SKILL_SUGGESTIONS["Go"]).toContain("go-dev");
  });

  it("has suggestions for Next.js projects", () => {
    expect(SKILL_SUGGESTIONS["Next.js"]).toBeDefined();
    expect(SKILL_SUGGESTIONS["Next.js"]).toContain("ts-dev");
  });

  it("has suggestions for React projects", () => {
    expect(SKILL_SUGGESTIONS["React"]).toBeDefined();
    expect(SKILL_SUGGESTIONS["React"]).toContain("ts-dev");
  });

  it("has default suggestions for unknown types", () => {
    expect(SKILL_SUGGESTIONS_DEFAULT.length).toBeGreaterThan(0);
    expect(SKILL_SUGGESTIONS_DEFAULT).toContain("codebase-analysis");
  });
});

describe("detectInstalledTools", () => {
  it("detects CLAUDE.md", () => {
    const dir = mkdtempSync(join(tmpdir(), "arcana-detect-"));
    writeFileSync(join(dir, "CLAUDE.md"), "# Claude", "utf-8");
    expect(detectInstalledTools(dir, EMPTY_HOME)).toContain("claude");
  });

  it("detects .cursor directory", () => {
    const dir = mkdtempSync(join(tmpdir(), "arcana-detect-"));
    mkdirSync(join(dir, ".cursor"), { recursive: true });
    writeFileSync(join(dir, ".cursor", "config.json"), "{}", "utf-8");
    expect(detectInstalledTools(dir, EMPTY_HOME)).toContain("cursor");
  });

  it("detects AGENTS.md for codex", () => {
    const dir = mkdtempSync(join(tmpdir(), "arcana-detect-"));
    writeFileSync(join(dir, "AGENTS.md"), "# Agents", "utf-8");
    expect(detectInstalledTools(dir, EMPTY_HOME)).toContain("codex");
  });

  it("detects GEMINI.md", () => {
    const dir = mkdtempSync(join(tmpdir(), "arcana-detect-"));
    writeFileSync(join(dir, "GEMINI.md"), "# Gemini", "utf-8");
    expect(detectInstalledTools(dir, EMPTY_HOME)).toContain("gemini");
  });

  it("detects .windsurfrules", () => {
    const dir = mkdtempSync(join(tmpdir(), "arcana-detect-"));
    writeFileSync(join(dir, ".windsurfrules"), "rules", "utf-8");
    expect(detectInstalledTools(dir, EMPTY_HOME)).toContain("windsurf");
  });

  it("detects AGENT.md for antigravity", () => {
    const dir = mkdtempSync(join(tmpdir(), "arcana-detect-"));
    writeFileSync(join(dir, "AGENT.md"), "# Agent", "utf-8");
    expect(detectInstalledTools(dir, EMPTY_HOME)).toContain("antigravity");
  });

  it("detects .aider.conf.yml", () => {
    const dir = mkdtempSync(join(tmpdir(), "arcana-detect-"));
    writeFileSync(join(dir, ".aider.conf.yml"), "model: gpt-4", "utf-8");
    expect(detectInstalledTools(dir, EMPTY_HOME)).toContain("aider");
  });

  it("returns empty for clean directory", () => {
    const dir = mkdtempSync(join(tmpdir(), "arcana-detect-"));
    expect(detectInstalledTools(dir, EMPTY_HOME)).toEqual([]);
  });

  it("detects multiple tools", () => {
    const dir = mkdtempSync(join(tmpdir(), "arcana-detect-"));
    writeFileSync(join(dir, "CLAUDE.md"), "#", "utf-8");
    writeFileSync(join(dir, "GEMINI.md"), "#", "utf-8");
    const tools = detectInstalledTools(dir, EMPTY_HOME);
    expect(tools).toContain("claude");
    expect(tools).toContain("gemini");
  });
});

describe("detectInstalledTools home markers", () => {
  it("detects a tool from its per-user folder", () => {
    const dir = mkdtempSync(join(tmpdir(), "arcana-detect-"));
    const home = mkdtempSync(join(tmpdir(), "arcana-home-"));
    mkdirSync(join(home, ".codex"));
    mkdirSync(join(home, ".claude"));
    expect(detectInstalledTools(dir, home)).toEqual(["claude", "codex"]);
  });
});

describe("initCommand", () => {
  let cwd: string;
  let home: string;
  const tty = { in: process.stdin.isTTY, out: process.stdout.isTTY };
  const setTTY = (on: boolean) => {
    Object.defineProperty(process.stdin, "isTTY", { value: on, configurable: true });
    Object.defineProperty(process.stdout, "isTTY", { value: on, configurable: true });
  };

  beforeEach(() => {
    cwd = mkdtempSync(join(tmpdir(), "arcana-init-run-"));
    home = mkdtempSync(join(tmpdir(), "arcana-init-home-"));
    vi.spyOn(process, "cwd").mockReturnValue(cwd);
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.stubEnv("HOME", home);
    prompts.multiselect.mockReset();
    prompts.confirm.mockReset().mockResolvedValue(false);
    setTTY(false);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    Object.defineProperty(process.stdin, "isTTY", { value: tty.in, configurable: true });
    Object.defineProperty(process.stdout, "isTTY", { value: tty.out, configurable: true });
    process.exitCode = undefined;
    rmSync(cwd, { recursive: true, force: true });
    rmSync(home, { recursive: true, force: true });
  });

  it("writes nothing without --tool in a non-interactive run, and exits 1", async () => {
    await initCommand({});
    expect(readdirSync(cwd)).toEqual([]);
    expect(process.exitCode).toBe(1);
    expect(prompts.multiselect).not.toHaveBeenCalled();
  });

  it("asks which tools in a terminal and writes only the chosen ones", async () => {
    setTTY(true);
    prompts.multiselect.mockResolvedValue(["claude"]);
    await initCommand({});
    expect(readdirSync(cwd).sort()).toEqual(["CLAUDE.md"]);
  });

  it("never writes a global Claude Code hook", async () => {
    setTTY(true);
    prompts.multiselect.mockResolvedValue(["claude"]);
    prompts.confirm.mockResolvedValue(false);
    await initCommand({});
    expect(existsSync(join(home, ".claude", "settings.json"))).toBe(false);
    const asked = prompts.confirm.mock.calls.map((c) => String((c[0] as { message: string }).message));
    expect(asked.some((m) => /PreCompact|hook/i.test(m))).toBe(false);
  });

  it("writes an aider config with only documented keys and no auto-commits", async () => {
    await initCommand({ tool: "aider", yes: true });
    const conf = readFileSync(join(cwd, ".aider.conf.yml"), "utf-8");
    expect(conf).toContain("read: CONVENTIONS.md");
    expect(conf).toContain("auto-commits: false");
    expect(conf).not.toMatch(/^model:/m);
    expect(conf).not.toMatch(/^conventions:/m);
    expect(existsSync(join(cwd, "CONVENTIONS.md"))).toBe(true);
  });

  it("points agents at the project's .arcana/active.md and makes no claim about the codex sandbox", async () => {
    await initCommand({ tool: "all", yes: true });
    const agents = readFileSync(join(cwd, "AGENTS.md"), "utf-8");
    expect(agents).not.toMatch(/sandbox/i);
    expect(agents).toContain(".arcana/active.md");
    expect(readFileSync(join(cwd, "CLAUDE.md"), "utf-8")).toContain(".arcana/active.md");
  });

  it("with --yes writes .arcana/active.md even when no installed skill fits, so installs refresh it", async () => {
    await initCommand({ tool: "claude", yes: true });
    expect(readFileSync(join(cwd, ".arcana", "active.md"), "utf-8")).toContain("# Active Skills (0)");
  });

  it("rejects an unknown tool and writes nothing", async () => {
    await initCommand({ tool: "nope", yes: true });
    expect(readdirSync(cwd)).toEqual([]);
    expect(process.exitCode).toBe(1);
  });

  it("never overwrites an existing config file", async () => {
    writeFileSync(join(cwd, "CLAUDE.md"), "mine");
    await initCommand({ tool: "claude", yes: true });
    expect(readFileSync(join(cwd, "CLAUDE.md"), "utf-8")).toBe("mine");
  });

  it("without a terminal and without --yes, fails with exit 2 before writing anything", async () => {
    await expect(initCommand({ tool: "claude" })).rejects.toMatchObject({ code: "NO_TTY", exitCode: 2 });
    expect(readdirSync(cwd)).toEqual([]);
    expect(prompts.confirm).not.toHaveBeenCalled();
  });

  it("--yes without --tool writes config for the detected tools only, and adds no MCP server", async () => {
    writeFileSync(join(cwd, "GEMINI.md"), "mine");
    await initCommand({ yes: true });
    expect(readdirSync(cwd).sort()).toEqual([".arcana", "GEMINI.md"]);
    expect(process.exitCode).toBeUndefined();
    expect(existsSync(join(cwd, ".mcp.json"))).toBe(false);
  });
});
