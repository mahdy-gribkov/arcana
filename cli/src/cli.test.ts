import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { Command } from "commander";

// Mock node:module before importing cli: constants.ts:CLI_VERSION reads package.json through createRequire
vi.mock("node:module", () => ({
  createRequire: () => (id: string) => {
    if (id.includes("package.json")) return { version: "1.0.0-test", engines: { node: ">=22.12.0" } };
    return {};
  },
}));

const verifyCommand = vi.fn(async () => {});
vi.mock("./commands/verify.js", () => ({ verifyCommand }));
const compressCommand = vi.fn(async () => {});
vi.mock("./commands/compress.js", () => ({ compressCommand }));
const curateCommand = vi.fn(async () => {});
vi.mock("./commands/curate.js", () => ({ curateCommand }));
const cleanCommand = vi.fn(async () => {});
vi.mock("./commands/clean.js", () => ({ cleanCommand }));

// Import after mocks
const { createCli, formatCommanderError, intOption, reportFatal, run } = await import("./cli.js");
const { COMMANDS, commandName } = await import("./command-defs.js");
const { CliError } = await import("./utils/errors.js");
const { HttpError, RateLimitError } = await import("./utils/http.js");

describe("createCli", () => {
  let consoleErrorSpy: ReturnType<typeof vi.spyOn>;
  let processExitSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    processExitSpy = vi.spyOn(process, "exit").mockImplementation(() => undefined as never);
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
    processExitSpy.mockRestore();
  });

  it("returns a Command instance", () => {
    const program = createCli();
    expect(program).toBeInstanceOf(Command);
  });

  it("has correct name and version", () => {
    const program = createCli();
    expect(program.name()).toBe("arcana");
    expect(program.version()).toBe("1.0.0-test");
  });

  it("registers all expected subcommands", () => {
    const program = createCli();
    const commandNames = program.commands.map((cmd) => cmd.name());

    const expectedCommands = [
      "list",
      "install",
      "info",
      "search",
      "providers",
      "create",
      "validate",
      "update",
      "uninstall",
      "init",
      "doctor",
      "clean",
      "config",
      "audit",
      "scan",
    ];

    for (const cmd of expectedCommands) {
      expect(commandNames).toContain(cmd);
    }
    expect(commandNames.length).toBeGreaterThanOrEqual(expectedCommands.length);
  });

  it("suggests the closest command for a typo (commander's edit distance, one mechanism)", async () => {
    const program = createCli();
    program.exitOverride();
    await expect(program.parseAsync(["node", "arcana", "lsit"])).rejects.toThrow();
    const err = consoleErrorSpy.mock.calls.flat().join("\n");
    expect(err).toContain("error: unknown command 'lsit'");
    expect(err).toContain("hint: did you mean list? arcana --help");
  });

  it("names the real command in the hint for a bad option", async () => {
    const program = createCli();
    program.commands.find((c) => c.name() === "list")!.exitOverride();
    await expect(program.parseAsync(["node", "arcana", "list", "--jsn"])).rejects.toThrow();
    const err = consoleErrorSpy.mock.calls.flat().join("\n");
    expect(err).toContain("error: unknown option '--jsn'");
    expect(err).toContain("hint: did you mean --json? arcana list --help");
  });

  it("every command's help ends with examples that use only registered commands", () => {
    const program = createCli();
    const names = new Set(COMMANDS.map(commandName));
    for (const def of COMMANDS) {
      expect(def.examples.length).toBeGreaterThan(0);
      for (const ex of def.examples) {
        const used = [...ex.matchAll(/\barcana ([a-z]+)/g)].map((m) => m[1]!);
        expect(used.every((n) => names.has(n))).toBe(true);
      }
      const cmd = program.commands.find((c) => c.name() === commandName(def))!;
      let out = "";
      cmd.configureOutput({ writeOut: (s) => (out += s) });
      cmd.outputHelp();
      expect(out).toContain("Examples:");
      expect(out).toContain(def.examples[0]!);
      expect(out).not.toContain("code-reviewer");
    }
  });

  it("root --help is the custom help with every command", () => {
    const program = createCli();
    let out = "";
    program.configureOutput({ writeOut: (s) => (out += s) });
    program.outputHelp();
    for (const def of COMMANDS) expect(out).toContain(def.command);
  });

  it("list command has expected options", () => {
    const program = createCli();
    const listCmd = program.commands.find((cmd) => cmd.name() === "list");

    expect(listCmd).toBeDefined();
    const optionFlags = listCmd!.options.map((opt) => opt.flags);

    expect(optionFlags).toContain("-p, --provider <name>");
    expect(optionFlags).toContain("-a, --all");
    expect(optionFlags).toContain("--installed");
    expect(optionFlags).toContain("--no-cache");
    expect(optionFlags).toContain("-j, --json");
  });

  it("install command has expected options", () => {
    const program = createCli();
    const installCmd = program.commands.find((cmd) => cmd.name() === "install");

    expect(installCmd).toBeDefined();
    const optionFlags = installCmd!.options.map((opt) => opt.flags);

    expect(optionFlags).toContain("-p, --provider <name>");
    expect(optionFlags).toContain("-a, --all");
    expect(optionFlags).toContain("-f, --force");
    expect(optionFlags).toContain("-n, --dry-run");
    expect(optionFlags).toContain("-j, --json");
  });
  it("one long flag has one short flag everywhere (B28)", () => {
    const shortOf = new Map<string, Set<string>>();
    for (const def of COMMANDS) {
      for (const opt of def.options ?? []) {
        const long = /--[\w-]+/.exec(opt.flags)![0];
        const short = /^-(\w),/.exec(opt.flags)?.[1] ?? "";
        (shortOf.get(long) ?? shortOf.set(long, new Set()).get(long)!).add(short);
      }
    }
    const inconsistent = [...shortOf].filter(([, shorts]) => shorts.size > 1).map(([long]) => long);
    expect(inconsistent).toEqual([]);
  });

  it("hidden aliases parse but stay out of help", async () => {
    const program = createCli();
    const exp = program.commands.find((c) => c.name() === "export")!;
    let out = "";
    exp.configureOutput({ writeOut: (s) => (out += s) });
    exp.outputHelp();
    expect(out).not.toContain("--json");
    expect(exp.options.some((o) => o.long === "--json" && o.hidden)).toBe(true);
  });

  describe("argv wiring", () => {
    beforeEach(() => verifyCommand.mockClear());

    it("verify passes every skill name as one array", async () => {
      await createCli().parseAsync(["node", "arcana", "verify", "ts-dev", "testing", "--json"]);
      expect(verifyCommand).toHaveBeenCalledWith(["ts-dev", "testing"], { json: true });
    });

    it("compress gives options after the wrapped command to that command", async () => {
      compressCommand.mockClear();
      await createCli().parseAsync(["node", "arcana", "compress", "--json", "git", "status", "--json", "-s"]);
      expect(compressCommand).toHaveBeenCalledWith(["git", "status", "--json", "-s"], { json: true });
    });

    it("verify --all passes an empty array, not undefined", async () => {
      await createCli().parseAsync(["node", "arcana", "verify", "--all"]);
      expect(verifyCommand).toHaveBeenCalledWith([], { all: true });
    });
  });

  describe("integer options (B12)", () => {
    it("intOption accepts whole numbers in range", () => {
      expect(intOption(1, 100)(" 40 ")).toBe(40);
      expect(intOption(0, 3650)("0")).toBe(0);
    });

    it.each(["abc", "", "1.5", "1e2", "0x10", "12abc", "-5", "500"])("intOption(1, 100) rejects %j", (v) => {
      expect(() => intOption(1, 100)(v)).toThrow("Expected a whole number from 1 to 100.");
    });

    it("a repeated flag keeps the last value instead of using the previous one as a radix", async () => {
      curateCommand.mockClear();
      await createCli().parseAsync(["node", "arcana", "curate", "--budget", "8", "--budget", "40"]);
      expect(curateCommand).toHaveBeenCalledWith({ budget: 40 });
    });

    it("garbage is reported and the handler never runs", async () => {
      cleanCommand.mockClear();
      const program = createCli().exitOverride();
      for (const c of program.commands) c.exitOverride();
      await expect(program.parseAsync(["node", "arcana", "clean", "--keep-days", "abc"])).rejects.toThrow(/keep-days/);
      expect(cleanCommand).not.toHaveBeenCalled();
    });
  });
});

describe("formatCommanderError", () => {
  it("keeps the message and turns a suggestion into the hint", () => {
    expect(formatCommanderError("error: unknown command 'lsit'\n(Did you mean list?)\n", "arcana --help")).toEqual({
      message: "unknown command 'lsit'",
      hint: "did you mean list? arcana --help",
    });
  });

  it("falls back to the command's help as the hint", () => {
    expect(formatCommanderError("error: missing required argument 'skill'", "arcana info --help")).toEqual({
      message: "missing required argument 'skill'",
      hint: "arcana info --help",
    });
  });
});

describe("reportFatal", () => {
  let err: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    err = vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => err.mockRestore());
  const printed = () => err.mock.calls.flat().join("\n");

  it("CliError: its message and its exit code", () => {
    expect(reportFatal(new CliError("bad input", "USAGE", 2))).toBe(2);
    expect(printed()).toContain("error: bad input");
  });

  it("CliError with a hint: the hint goes on its own line", () => {
    expect(reportFatal(new CliError("needs an answer", "NO_TTY", 2, "Pass --yes."))).toBe(2);
    expect(printed()).toContain("error: needs an answer");
    expect(printed()).toContain("hint: Pass --yes.");
  });

  it("RateLimitError: names GITHUB_TOKEN", () => {
    expect(reportFatal(new RateLimitError("https://api.github.com/x", null))).toBe(1);
    expect(printed()).toContain("hint: set GITHUB_TOKEN");
  });

  it("HttpError: points at doctor", () => {
    expect(reportFatal(new HttpError(500, "https://example.com"))).toBe(1);
    expect(printed()).toContain("error: network: HTTP 500");
    expect(printed()).toContain("hint: arcana doctor");
  });

  it("anything else: unexpected, with the DEBUG hint and the stack under DEBUG", () => {
    vi.stubEnv("DEBUG", "1");
    expect(reportFatal(new Error("boom"))).toBe(1);
    expect(reportFatal("plain")).toBe(1);
    vi.unstubAllEnvs();
    expect(printed()).toContain("error: unexpected: boom");
    expect(printed()).toContain("error: unexpected: plain");
    expect(printed()).toContain("at ");
  });
});

describe("run", () => {
  it("bare arcana without a terminal prints the root help, no banner", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await run(["node", "arcana"]);
    const out = log.mock.calls.flat().join("\n");
    log.mockRestore();
    expect(out).toContain("Usage:");
    expect(out).not.toContain("sporesec  arcana");
  });

  it("a failing command exits with reportFatal's code", async () => {
    verifyCommand.mockRejectedValueOnce(new CliError("nope", "X", 3));
    const exit = vi.spyOn(process, "exit").mockImplementation(() => undefined as never);
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    await run(["node", "arcana", "verify", "ts-dev"]);
    expect(exit).toHaveBeenCalledWith(3);
    exit.mockRestore();
    err.mockRestore();
  });
});
