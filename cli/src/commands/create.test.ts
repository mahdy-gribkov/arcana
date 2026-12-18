import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

describe("createCommand", () => {
  let createCommand: typeof import("./create.js").createCommand;
  let consoleLogSpy: ReturnType<typeof vi.spyOn>;
  let processExitSpy: ReturnType<typeof vi.spyOn>;
  let mockMkdirSync: ReturnType<typeof vi.fn>;
  let mockAtomicWriteSync: ReturnType<typeof vi.fn>;
  let mockExistsSync: ReturnType<typeof vi.fn>;
  const tty = { stdin: process.stdin.isTTY, stdout: process.stdout.isTTY };

  function setTTY(value: boolean | undefined): void {
    Object.defineProperty(process.stdin, "isTTY", { value, configurable: true, writable: true });
    Object.defineProperty(process.stdout, "isTTY", { value, configurable: true, writable: true });
  }

  beforeEach(async () => {
    vi.resetModules();
    setTTY(true);

    consoleLogSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    processExitSpy = vi.spyOn(process, "exit").mockImplementation((() => {}) as never);

    mockMkdirSync = vi.fn();
    mockExistsSync = vi.fn(() => false);

    vi.doMock("node:fs", () => ({
      existsSync: mockExistsSync,
      mkdirSync: mockMkdirSync,
    }));

    mockAtomicWriteSync = vi.fn();
    vi.doMock("../utils/atomic.js", () => ({
      atomicWriteSync: mockAtomicWriteSync,
    }));

    vi.doMock("chalk", () => ({
      default: Object.assign((s: string) => s, {
        bold: (s: string) => s,
        cyan: (s: string) => s,
        dim: (s: string) => s,
        hex: () => (s: string) => s,
      }),
    }));

    vi.doMock("@clack/prompts", () => ({
      intro: vi.fn(),
      cancel: vi.fn(),
      outro: vi.fn(),
      log: { info: vi.fn(), warn: vi.fn(), success: vi.fn(), error: vi.fn() },
      text: vi.fn(async () => "A test skill that helps with testing workflows: it covers unit, integration and end-to-end suites"),
      isCancel: vi.fn(() => false),
    }));

    vi.doMock("../utils/help.js", () => ({
      renderBanner: vi.fn(() => "Banner"),
    }));

    const mod = await import("./create.js");
    createCommand = mod.createCommand;
  });

  afterEach(() => {
    vi.resetModules();
    Object.defineProperty(process.stdin, "isTTY", { value: tty.stdin, configurable: true, writable: true });
    Object.defineProperty(process.stdout, "isTTY", { value: tty.stdout, configurable: true, writable: true });
    consoleLogSpy.mockRestore();
    processExitSpy.mockRestore();
  });

  it("rejects invalid skill names", async () => {
    await createCommand("INVALID_NAME!");
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it("rejects names that already exist", async () => {
    mockExistsSync.mockReturnValue(true);
    await createCommand("existing-skill");
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it("creates skill directory and files for valid name", async () => {
    await createCommand("my-test-skill");

    // Should create the skill dir + scripts + references dirs
    expect(mockMkdirSync).toHaveBeenCalledTimes(3);
    // Should write SKILL.md + 2 .gitkeep files
    expect(mockAtomicWriteSync).toHaveBeenCalledTimes(3);
    // SKILL.md should contain the skill name
    const skillMdCall = mockAtomicWriteSync.mock.calls.find(
      (call: string[]) => typeof call[0] === "string" && call[0].includes("SKILL.md"),
    );
    expect(skillMdCall).toBeDefined();
    expect(skillMdCall![1]).toContain("my-test-skill");
  });

  it("writes into ./skills/<name> under the working directory by default, not the install dir (B30)", async () => {
    const { resolve, join } = await import("node:path");
    await createCommand("my-test-skill");
    expect(mockAtomicWriteSync.mock.calls[0]![0]).toBe(join(resolve("skills"), "my-test-skill", "SKILL.md"));
  });

  it("--dir picks the parent folder", async () => {
    const { resolve, join } = await import("node:path");
    await createCommand("my-test-skill", { dir: "/tmp/authoring" });
    expect(mockAtomicWriteSync.mock.calls[0]![0]).toBe(join(resolve("/tmp/authoring"), "my-test-skill", "SKILL.md"));
  });

  it("rejects a --description shorter than the validator's minimum", async () => {
    await expect(createCommand("my-test-skill", { description: "too short" })).rejects.toMatchObject({
      code: "INVALID_INPUT",
    });
    expect(mockAtomicWriteSync).not.toHaveBeenCalled();
  });

  it("--description skips the prompt", async () => {
    const { text } = await import("@clack/prompts");
    await createCommand("my-test-skill", { description: "Reviews things for a test of the description flag, with enough words to pass the 80 char minimum" });
    expect(text).not.toHaveBeenCalled();
    expect(mockAtomicWriteSync.mock.calls[0]![1]).toContain("Reviews things for a test of the description flag, with enough words to pass the 80 char minimum");
  });

  it("without a terminal and without --description, fails fast with exit code 2 and never prompts", async () => {
    setTTY(undefined);
    const { text } = await import("@clack/prompts");
    await expect(createCommand("my-test-skill")).rejects.toMatchObject({
      code: "NO_TTY",
      exitCode: 2,
      message: expect.stringContaining('Pass --description "<text>".'),
    });
    expect(text).not.toHaveBeenCalled();
    expect(mockMkdirSync).not.toHaveBeenCalled();
  });

  it("exits 1 when the user cancels the description prompt", async () => {
    vi.resetModules();

    consoleLogSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const exitError = new Error("process.exit called");
    processExitSpy = vi.spyOn(process, "exit").mockImplementation((() => {
      throw exitError;
    }) as never);

    vi.doMock("node:fs", () => ({
      existsSync: vi.fn(() => false),
      mkdirSync: vi.fn(),
    }));

    vi.doMock("../utils/atomic.js", () => ({ atomicWriteSync: vi.fn() }));

    vi.doMock("chalk", () => ({
      default: Object.assign((s: string) => s, {
        bold: (s: string) => s,
        cyan: (s: string) => s,
        dim: (s: string) => s,
        hex: () => (s: string) => s,
      }),
    }));

    vi.doMock("@clack/prompts", () => ({
      intro: vi.fn(),
      cancel: vi.fn(),
      outro: vi.fn(),
      log: { info: vi.fn(), warn: vi.fn(), success: vi.fn(), error: vi.fn() },
      text: vi.fn(async () => Symbol("cancel")),
      isCancel: vi.fn(() => true),
    }));

    vi.doMock("../utils/help.js", () => ({
      renderBanner: vi.fn(() => "Banner"),
    }));

    const mod = await import("./create.js");
    await mod.createCommand("valid-skill").catch(() => {});
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it("handles file creation errors", async () => {
    mockMkdirSync.mockImplementation(() => {
      throw new Error("Permission denied");
    });

    await createCommand("error-skill");
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });
});

describe("generateSkillMd", () => {
  it("writes a description with ': ' and '#' as one YAML string that parses back unchanged", async () => {
    vi.resetModules();
    const { generateSkillMd } = await import("./create.js");
    const { extractFrontmatter, parseFrontmatter } = await import("../utils/frontmatter.js");
    const desc = "Use when: the build fails # or tests hang, and you need a plan: step by step, with evidence";
    const md = generateSkillMd("my-skill", desc);
    const parsed = parseFrontmatter(extractFrontmatter(md)!.raw);
    expect(parsed).toEqual({ name: "my-skill", description: desc });
  });
});
