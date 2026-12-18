import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { buildCustomHelp, showWelcome } from "./help.js";
import { COMMANDS, COMMAND_GROUPS } from "../command-defs.js";

describe("buildCustomHelp", () => {
  it("lists every registered command under its group, none hidden", () => {
    const help = buildCustomHelp("1.0.0", false);
    for (const def of COMMANDS) expect(help).toContain(`    ${def.command} `);
    for (const group of COMMAND_GROUPS) expect(help).toContain(`  ${group}:`);
  });

  it("leaves at least two spaces between the longest usage and its description", () => {
    const help = buildCustomHelp("1.0.0", false);
    const longest = COMMANDS.reduce((a, b) => (b.command.length > a.command.length ? b : a));
    expect(help).toMatch(new RegExp(`${longest.command.replace(/[[\].]/g, "\\$&")}\\s{2,}${longest.description}`));
  });

  it("has the banner, tagline and version only when asked (a TTY)", () => {
    const tty = buildCustomHelp("3.5.7", true);
    expect(tty).toContain("sporesec  arcana 3.5.7");
    expect(tty).toContain("Context intelligence for AI coding agents");
    const piped = buildCustomHelp("3.5.7", false);
    expect(piped).not.toContain("sporesec  arcana");
    expect(piped).toContain("Usage:");
  });

  it("examples use real skills", () => {
    const help = buildCustomHelp("1.0.0", false);
    expect(help).toContain("arcana install ts-dev testing");
    expect(help).toContain("arcana compress --json git status");
  });

  it("ends with the repo, then a SporeSec note that invites a talk", () => {
    const help = buildCustomHelp("1.0.0", false);
    expect(help).toContain("github.com/mahdy-gribkov/arcana");
    expect(help).toContain("Built by SporeSec");
    expect(help.indexOf("sporesec.com/en/book")).toBeGreaterThan(help.indexOf("github.com/mahdy-gribkov/arcana"));
  });

  it("fits an 80-column terminal except long descriptions", () => {
    const help = buildCustomHelp("1.0.0", true);
    expect(help.split("\n").filter((l) => l.length > 120)).toEqual([]);
  });
});

describe("showWelcome", () => {
  it("prints welcome lines, not a second banner", () => {
    const out: string[] = [];
    const spy = vi.spyOn(process.stdout, "write").mockImplementation((s) => (out.push(String(s)), true));
    showWelcome();
    spy.mockRestore();
    expect(out.join("")).toContain("Welcome");
    expect(out.join("")).not.toContain("sporesec  arcana");
  });
});

describe("isFirstRun and markInitialized", () => {
  let mockExistsSync: ReturnType<typeof vi.fn>;
  let mockMkdirSync: ReturnType<typeof vi.fn>;
  let mockWriteFileSync: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.resetModules();
    mockExistsSync = vi.fn(() => false);
    mockMkdirSync = vi.fn();
    mockWriteFileSync = vi.fn();

    vi.doMock("node:fs", () => ({
      existsSync: mockExistsSync,
      mkdirSync: mockMkdirSync,
      writeFileSync: mockWriteFileSync,
    }));
    vi.doMock("node:os", () => ({
      homedir: vi.fn(() => "/fake/home"),
    }));
    vi.doMock("node:path", async () => {
      const actual = await vi.importActual("node:path");
      return actual;
    });
  });

  afterEach(() => {
    vi.resetModules();
  });

  it("isFirstRun returns true when no .initialized file", async () => {
    const { isFirstRun } = await import("./help.js");
    expect(isFirstRun()).toBe(true);
  });

  it("isFirstRun returns false when .initialized exists", async () => {
    mockExistsSync.mockReturnValue(true);
    const { isFirstRun } = await import("./help.js");
    expect(isFirstRun()).toBe(false);
  });

  it("markInitialized creates dir and file", async () => {
    const { markInitialized } = await import("./help.js");
    markInitialized();
    expect(mockMkdirSync).toHaveBeenCalled();
    expect(mockWriteFileSync).toHaveBeenCalled();
  });

  it("markInitialized creates the home owner-only and writes the flag 0600", async () => {
    const { markInitialized } = await import("./help.js");
    markInitialized();
    expect(mockMkdirSync).toHaveBeenCalledWith(expect.stringContaining(".arcana"), { recursive: true, mode: 0o700 });
    expect(mockWriteFileSync).toHaveBeenCalledWith(expect.stringContaining(".initialized"), expect.any(String), {
      encoding: "utf-8",
      mode: 0o600,
    });
  });
});
