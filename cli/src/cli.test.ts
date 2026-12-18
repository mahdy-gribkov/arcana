import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { Command } from "commander";

// Mock node:module before importing cli
vi.mock("node:module", () => ({
  createRequire: () => (id: string) => {
    if (id.includes("package.json")) return { version: "1.0.0-test" };
    return {};
  },
}));

vi.mock("./utils/ui.js", () => ({
  ui: {
    error: (s: string) => s,
    dim: (s: string) => s,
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
const { createCli, intOption } = await import("./cli.js");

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

  it("suggests similar commands for unknown command", async () => {
    const program = createCli();
    program.exitOverride();

    try {
      await program.parseAsync(["node", "arcana", "lis"]);
    } catch {
      // Expected - either process.exit mock or exitOverride throws
    }

    expect(processExitSpy).toHaveBeenCalledWith(1);
    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.stringContaining("unknown command"));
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
    expect(optionFlags).toContain("--dry-run");
    expect(optionFlags).toContain("-j, --json");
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
      await expect(program.parseAsync(["node", "arcana", "clean", "--keep-days", "abc"])).rejects.toThrow(
        /keep-days/,
      );
      expect(cleanCommand).not.toHaveBeenCalled();
    });
  });
});
