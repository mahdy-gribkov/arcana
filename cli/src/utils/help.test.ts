import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { buildCustomHelp, renderBanner } from "./help.js";

describe("renderBanner", () => {
  it("draws the SporeSec wordmark in block characters", () => {
    const banner = renderBanner();
    expect(banner).toContain("█████");
    expect(banner).toContain("╔══");
  });

  it("puts the wordmark first and the arcana tool label last", () => {
    const stripped = renderBanner().replace(/\x1b\[[0-9;]*m/g, "");
    const lines = stripped.split("\n").filter((l) => l.trim().length > 0);
    expect(lines.length).toBe(7);
    expect(lines.slice(0, 6).every((l) => l.includes("█") || l.includes("╚"))).toBe(true);
    expect(lines[6]!.trim()).toBe("arcana");
  });

  it("fits an 80-column terminal", () => {
    const stripped = renderBanner().replace(/\x1b\[[0-9;]*m/g, "");
    for (const line of stripped.split("\n")) {
      expect(line.length).toBeLessThanOrEqual(80);
    }
  });
});

describe("buildCustomHelp", () => {
  it("contains all section headers", () => {
    const help = buildCustomHelp("2.1.1");
    expect(help).toContain("GETTING STARTED");
    expect(help).toContain("SKILLS");
    expect(help).toContain("CONTEXT INTELLIGENCE");
    expect(help).toContain("SECURITY");
    expect(help).toContain("CONFIGURATION");
    expect(help).toContain("EXAMPLES");
    expect(help).toContain("LEARN MORE");
  });

  it("contains USAGE section", () => {
    const help = buildCustomHelp("2.1.1");
    expect(help).toContain("USAGE");
    expect(help).toContain("arcana <command> [options]");
  });

  it("contains tagline", () => {
    const help = buildCustomHelp("2.1.1");
    expect(help).toContain("Context intelligence for AI coding agents");
  });

  it("contains core commands", () => {
    const help = buildCustomHelp("1.0.0");
    const commands = [
      "init",
      "doctor",
      "list",
      "search",
      "install",
      "update",
      "uninstall",
      "recommend",
      "curate",
      "compress",
      "remember",
      "recall",
      "mcp",
      "scan",
      "verify",
      "lock",
      "config",
      "providers",
      "clean",
    ];
    for (const cmd of commands) {
      expect(help).toContain(cmd);
    }
  });

  it("contains version string", () => {
    const help = buildCustomHelp("3.5.7");
    expect(help).toContain("v3.5.7");
  });

  it("contains examples with actual commands", () => {
    const help = buildCustomHelp("1.0.0");
    expect(help).toContain("arcana install --all");
    expect(help).toContain("arcana curate");
    expect(help).toContain("arcana compress --json git status");
  });

  it("contains GitHub URL", () => {
    const help = buildCustomHelp("1.0.0");
    expect(help).toContain("github.com/mahdy-gribkov/arcana");
  });

  it("ends with a SporeSec note that invites a talk", () => {
    const help = buildCustomHelp("1.0.0");
    expect(help).toContain("Built by SporeSec");
    expect(help).toContain("https://sporesec.com/en/book");
    expect(help.indexOf("sporesec.com/en/book")).toBeGreaterThan(help.indexOf("github.com/mahdy-gribkov/arcana"));
  });

  it("contains ASCII banner", () => {
    const help = buildCustomHelp("1.0.0");
    expect(help).toContain("█████");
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
    vi.doMock("chalk", () => ({
      default: Object.assign((s: string) => s, { hex: () => (s: string) => s }),
    }));
    vi.doMock("./ui.js", () => ({
      ui: { bold: (s: string) => s, dim: (s: string) => s, cyan: (s: string) => s },
      BRAND_HEX: "#B5E655",
      BRAND_LABEL_HEX: "#DCCFF8",
    }));
    vi.doMock("../command-defs.js", () => ({
      getGroupedCommands: vi.fn(() => ({})),
    }));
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
