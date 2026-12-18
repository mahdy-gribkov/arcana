import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

describe("config command", () => {
  let configCommand: (action: string | undefined, value: string | undefined, opts?: { json?: boolean }) => void;
  let mockExistsSync: ReturnType<typeof vi.fn>;
  let mockReset: ReturnType<typeof vi.fn>;
  let mockHomedir: ReturnType<typeof vi.fn>;
  let mockLoadConfig: ReturnType<typeof vi.fn>;
  let mockSaveConfig: ReturnType<typeof vi.fn>;
  let mockClearProviderCache: ReturnType<typeof vi.fn>;
  let consoleLogSpy: ReturnType<typeof vi.spyOn>;
  let processExitSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    vi.resetModules();

    mockExistsSync = vi.fn(() => true);
    mockReset = vi.fn(() => "/fake/home/.arcana/config.json.bak");
    mockHomedir = vi.fn(() => "/fake/home");
    mockLoadConfig = vi.fn(() => ({
      defaultProvider: "arcana",
      installDir: "/fake/install",
      providers: [{ name: "arcana" }],
    }));
    mockSaveConfig = vi.fn();
    mockClearProviderCache = vi.fn();

    vi.doMock("node:fs", () => ({
      existsSync: mockExistsSync,
    }));

    vi.doMock("node:path", () => ({
      join: (...parts: string[]) => parts.join("/"),
      isAbsolute: (path: string) => path.startsWith("/"),
    }));

    vi.doMock("node:os", () => ({
      homedir: mockHomedir,
    }));

    vi.doMock("../utils/config.js", () => ({
      configPath: () => `${mockHomedir()}/.arcana/config.json`,
      loadConfig: mockLoadConfig,
      saveConfig: mockSaveConfig,
      resetConfigToDefaults: mockReset,
    }));

    vi.doMock("../utils/ui.js", async (importOriginal) => ({
      ...(await importOriginal<typeof import("../utils/ui.js")>()),
      table: vi.fn(),
    }));

    vi.doMock("../registry.js", () => ({
      clearProviderCache: mockClearProviderCache,
    }));

    const module = await import("./config.js");
    configCommand = module.configCommand;

    consoleLogSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    processExitSpy = vi.spyOn(process, "exit").mockImplementation(() => undefined as never);
  });

  afterEach(() => {
    vi.resetModules();
    consoleLogSpy.mockRestore();
    processExitSpy.mockRestore();
  });

  it("returns config JSON when action is 'list'", async () => {
    await configCommand("list", undefined, { json: true });

    expect(consoleLogSpy).toHaveBeenCalledWith(
      JSON.stringify({
        config: {
          defaultProvider: "arcana",
          installDir: "/fake/install",
          providers: [{ name: "arcana" }],
        },
      }),
    );
  });

  it("returns config path and exists flag when action is 'path'", async () => {
    mockExistsSync.mockReturnValue(true);

    await configCommand("path", undefined, { json: true });

    expect(consoleLogSpy).toHaveBeenCalledWith(
      JSON.stringify({
        path: "/fake/home/.arcana/config.json",
        exists: true,
      }),
    );
  });

  it("resets through resetConfigToDefaults, the doctor --fix path, and reports the backup", async () => {
    mockExistsSync.mockReturnValue(true);

    await configCommand("reset", undefined, { json: true });

    expect(mockReset).toHaveBeenCalledTimes(1);
    expect(mockClearProviderCache).toHaveBeenCalled();
    expect(consoleLogSpy).toHaveBeenCalledWith(
      JSON.stringify({
        action: "reset",
        success: true,
        existed: true,
        backup: "/fake/home/.arcana/config.json.bak",
      }),
    );
  });

  it("leaves a missing config alone on reset", async () => {
    mockExistsSync.mockReturnValue(false);

    await configCommand("reset", undefined, { json: true });

    expect(mockReset).not.toHaveBeenCalled();
    expect(consoleLogSpy).toHaveBeenCalledWith(
      JSON.stringify({ action: "reset", success: true, existed: false, backup: null }),
    );
  });

  it("exits 1 with JSON when the reset fails", async () => {
    mockExistsSync.mockReturnValue(true);
    mockReset.mockImplementation(() => {
      throw new Error("EACCES");
    });
    processExitSpy.mockImplementation(() => {
      throw new Error("exit");
    });

    expect(() => configCommand("reset", undefined, { json: true })).toThrow("exit");

    expect(consoleLogSpy).toHaveBeenCalledWith(JSON.stringify({ action: "reset", success: false, error: "EACCES" }));
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it("returns error JSON and exits 1 when key is unknown", async () => {
    await configCommand("unknownKey", undefined, { json: true });

    expect(consoleLogSpy).toHaveBeenCalledWith(
      JSON.stringify({
        error: "Unknown config key: unknownKey",
        validKeys: ["defaultProvider", "installDir"],
      }),
    );
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it("returns value when getting a known key", async () => {
    await configCommand("defaultProvider", undefined, { json: true });

    expect(consoleLogSpy).toHaveBeenCalledWith(
      JSON.stringify({
        action: "get",
        key: "defaultProvider",
        value: "arcana",
      }),
    );
  });

  it("saves config and returns confirmation when setting a known key", async () => {
    await configCommand("defaultProvider", "arcana", { json: true });

    expect(mockSaveConfig).toHaveBeenCalledWith({
      defaultProvider: "arcana",
      installDir: "/fake/install",
      providers: [{ name: "arcana" }],
    });
    expect(consoleLogSpy).toHaveBeenCalledWith(
      JSON.stringify({
        action: "set",
        key: "defaultProvider",
        value: "arcana",
      }),
    );
  });

  it("rejects a relative installDir and saves nothing", async () => {
    processExitSpy.mockImplementation(((code: number) => {
      throw new Error(`exit ${code}`);
    }) as never);

    expect(() => configCommand("installDir", "relative/dir")).toThrow("exit 1");
    expect(mockSaveConfig).not.toHaveBeenCalled();
  });

  it("rejects an unknown defaultProvider on stderr with a hint, and nothing on stdout", () => {
    processExitSpy.mockImplementation(((code: number) => {
      throw new Error(`exit ${code}`);
    }) as never);
    const errLines: string[] = [];
    vi.spyOn(console, "error").mockImplementation((...a: unknown[]) => void errLines.push(a.join(" ")));
    consoleLogSpy.mockClear();

    expect(() => configCommand("defaultProvider", "nope")).toThrow("exit 1");
    expect(errLines.some((l) => l.includes("error: provider 'nope' is not configured"))).toBe(true);
    expect(errLines).toContain("    hint: arcana providers --add owner/repo");
    expect(consoleLogSpy).not.toHaveBeenCalled();
    expect(mockSaveConfig).not.toHaveBeenCalled();
  });

  it("sets an absolute installDir through its parser", () => {
    configCommand("installDir", "/new/dir", { json: true });
    expect(mockSaveConfig).toHaveBeenCalledWith(expect.objectContaining({ installDir: "/new/dir" }));
    expect(consoleLogSpy).toHaveBeenCalledWith(JSON.stringify({ action: "set", key: "installDir", value: "/new/dir" }));
  });

  it("rejects an empty installDir with JSON on stdout under --json, and saves nothing", () => {
    processExitSpy.mockImplementation(((code: number) => {
      throw new Error(`exit ${code}`);
    }) as never);

    expect(() => configCommand("installDir", "", { json: true })).toThrow("exit 1");
    expect(consoleLogSpy).toHaveBeenCalledWith(
      JSON.stringify({ action: "set", key: "installDir", error: "installDir cannot be empty" }),
    );
    expect(mockSaveConfig).not.toHaveBeenCalled();
  });
});
