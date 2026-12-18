import { describe, it, expect, beforeEach, afterEach, vi, type MockInstance } from "vitest";
import { parseJson } from "../testing/json.js";

describe("completionsCommand", () => {
  let consoleLogSpy: MockInstance;
  let consoleErrorSpy: MockInstance;
  let processExitSpy: MockInstance;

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
    vi.restoreAllMocks();
  });

  it("bash output contains complete -F", async () => {
    const { completionsCommand } = await import("./completions.js");

    completionsCommand("bash", {});

    const output = consoleLogSpy.mock.calls.map((c) => String(c[0])).join("\n");
    expect(output).toContain("-F _arcana_completions arcana");
  });

  it("zsh output contains #compdef arcana", async () => {
    const { completionsCommand } = await import("./completions.js");

    completionsCommand("zsh", {});

    const output = consoleLogSpy.mock.calls.map((c) => String(c[0])).join("\n");
    expect(output).toContain("#compdef arcana");
  });

  it("fish output contains complete -c arcana", async () => {
    const { completionsCommand } = await import("./completions.js");

    completionsCommand("fish", {});

    const output = consoleLogSpy.mock.calls.map((c) => String(c[0])).join("\n");
    expect(output).toContain("complete -c arcana");
  });

  it("unsupported shell exits with error", async () => {
    const { completionsCommand } = await import("./completions.js");

    expect(() => completionsCommand("powershell", {})).toThrow("process.exit");
    expect(processExitSpy).toHaveBeenCalledWith(1);
    const errorOutput = consoleErrorSpy.mock.calls.map((c) => String(c[0])).join("\n");
    expect(errorOutput).toContain("error: unsupported shell: powershell");
  });

  it("--json mode returns JSON with script field", async () => {
    const { completionsCommand } = await import("./completions.js");

    completionsCommand("bash", { json: true });

    expect(consoleLogSpy).toHaveBeenCalledTimes(1);
    const parsed = parseJson(consoleLogSpy.mock.calls[0][0]);
    expect(parsed).toHaveProperty("shell", "bash");
    expect(parsed).toHaveProperty("script");
    expect(parsed.script).toContain("-F _arcana_completions arcana");
  });

  it("unsupported shell with --json returns JSON error", async () => {
    const { completionsCommand } = await import("./completions.js");

    expect(() => completionsCommand("nushell", { json: true })).toThrow("process.exit");

    const jsonCall = consoleLogSpy.mock.calls.find((call) => {
      try {
        parseJson(call[0]);
        return true;
      } catch {
        return false;
      }
    });
    expect(jsonCall).toBeDefined();
    const parsed = parseJson(jsonCall![0]);
    expect(parsed).toHaveProperty("error");
    expect(parsed.error).toContain("nushell");
    expect(parsed).toHaveProperty("supported");
  });

  it("every shell lists exactly the registered commands and their visible flags", async () => {
    const { completionsCommand, completionModel } = await import("./completions.js");
    const { getCommandNames, COMMANDS } = await import("../command-defs.js");
    expect(completionModel().map((c) => c.name)).toEqual(getCommandNames());
    for (const shell of ["bash", "zsh", "fish"]) {
      consoleLogSpy.mockClear();
      completionsCommand(shell, {});
      const script = consoleLogSpy.mock.calls.map((c) => String(c[0])).join("\n");
      for (const name of getCommandNames()) expect(script).toContain(name);
      if (shell === "bash") expect(script).toContain(`local commands="${getCommandNames().join(" ")}"`);
      if (shell === "zsh") expect(script.match(/^ {4}'[a-z]+:/gm)).toHaveLength(getCommandNames().length);
      if (shell === "fish") expect(script.match(/__fish_use_subcommand/g)).toHaveLength(getCommandNames().length);
      expect(script).toContain("dry-run");
    }
    const hidden = COMMANDS.flatMap((d) => (d.options ?? []).filter((o) => o.hidden).map((o) => [d, o] as const));
    expect(hidden.length).toBeGreaterThan(0);
    for (const [def, opt] of hidden) {
      const flags = completionModel().find((c) => c.name === def.command.split(" ")[0])!.flags;
      expect(flags.some((f) => opt.flags.includes(`--${f.long}`))).toBe(false);
    }
  });
});
