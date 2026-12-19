import type { Stats } from "node:fs";
import { describe, it, expect, vi, beforeEach, afterEach, type Mock, type MockedObject } from "vitest";
import { parseJson } from "../testing/json.js";

// Mock modules at top level
vi.mock("node:os", () => ({
  homedir: vi.fn(() => "/tmp/test-home"),
}));

vi.mock("node:child_process", () => ({
  spawnSync: vi.fn(),
}));

/** Fake git: `git --version` succeeds; `git config --get <key>` exits 0 with the value, or 1 when unset. */
function gitReturns(child: typeof import("node:child_process"), name: string, email: string) {
  const values: Record<string, string> = { "user.name": name, "user.email": email };
  (child.spawnSync as unknown as Mock).mockImplementation((_cmd: string, args: string[]) => {
    if (args[0] === "--version") return { status: 0, stdout: "git version 2.50.0\n" };
    const value = values[args[2]!];
    return value ? { status: 0, stdout: `${value}\n` } : { status: 1, stdout: "" };
  });
}

vi.mock("../utils/fs.js", () => ({
  getInstallDir: vi.fn(() => "/tmp/test-home/.agents/skills"),
  listSymlinks: vi.fn(() => []),
  removableSymlinks: vi.fn(() => []),
  // Arcana's meta marks its own installs; test folders named foreign-* were put there by another tool.
  readSkillMeta: vi.fn((name: string) => (name.startsWith("foreign-") ? null : { version: "1.0.0" })),
}));

vi.mock("../utils/ui.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../utils/ui.js")>()),
  suggest: vi.fn(),
}));

const fsMock = vi.hoisted(() => ({
  existsSync: vi.fn<(path: string) => boolean>(),
  readdirSync: vi.fn<(path: string) => string[]>(() => []),
  readFileSync: vi.fn<(path: string, encoding?: string) => string>(),
  statSync: vi.fn<(path: string) => Partial<Stats>>(),
  openSync: vi.fn<(path: string, flags: string) => number>(),
  readSync: vi.fn<(fd: number, buffer: Buffer, offset: number, length: number, position: number) => number>(),
  closeSync: vi.fn<(fd: number) => void>(),
}));
vi.mock("node:fs", () => fsMock);

describe("doctor", () => {
  let mockChildProcess: typeof import("node:child_process");
  let mockFsUtils: MockedObject<typeof import("../utils/fs.js")>;

  beforeEach(async () => {
    vi.resetModules();
    mockChildProcess = await import("node:child_process");
    (mockChildProcess.spawnSync as unknown as Mock).mockReturnValue({ status: 1, stdout: "" });
    mockFsUtils = vi.mocked(await import("../utils/fs.js"));

    // Console spy to suppress output during tests
    vi.spyOn(console, "log").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.clearAllMocks();
    vi.restoreAllMocks();
  });

  describe("runDoctorChecks", () => {
    it("checks Node.js against engines.node", async () => {
      const { checkNodeVersion } = await import("./doctor.js");
      expect(checkNodeVersion("v22.21.0").status).toBe("pass");
      expect(checkNodeVersion("v24.5.0").status).toBe("pass");
      // Each floor is the first release with built-in proxy support (http.Agent proxyEnv) on its line.
      for (const old of ["v22.20.0", "v23.11.0", "v24.4.1"]) expect(checkNodeVersion(old).status, old).toBe("fail");
      expect(checkNodeVersion("v22.12.0")).toMatchObject({
        status: "fail",
        message: "v22.12.0 (need ^22.21.0 || >=24.5.0)",
        fix: "Install Node.js 22.21.0 or later",
      });
    });

    it("passes the Node.js check on the running Node", async () => {
      const { runDoctorChecks } = await import("./doctor.js");
      const checks = runDoctorChecks();
      const nodeCheck = checks.find((c) => c.name === "Node.js");

      expect(nodeCheck).toBeDefined();
      expect(nodeCheck?.status).toBe("pass");
      expect(nodeCheck?.message).toContain("v");
    });

    it("should pass install dir check when dir exists with skills", async () => {
      fsMock.existsSync.mockReturnValue(true);
      fsMock.readdirSync.mockReturnValue(["skill1", "skill2"]);
      fsMock.statSync.mockReturnValue({ isDirectory: () => true });

      const { runDoctorChecks } = await import("./doctor.js");
      const checks = runDoctorChecks();
      const installCheck = checks.find((c) => c.name === "Skills directory");

      expect(installCheck?.status).toBe("pass");
      expect(installCheck?.message).toBe("2 skills installed");
      expect(installCheck?.note).toBeUndefined();
    });

    it("counts only Arcana's installs and names other tools' folders in a note, never as a problem", async () => {
      fsMock.existsSync.mockImplementation((path: string) => !path.includes("foreign-"));
      fsMock.readdirSync.mockReturnValue(["skill1", "foreign-a", "foreign-b"]);
      fsMock.statSync.mockReturnValue({ isDirectory: () => true });
      fsMock.openSync.mockReturnValue(3);
      fsMock.readSync.mockImplementation((_fd: number, buf: Buffer) => {
        buf.write("---\n", 0);
        return 4;
      });

      const { runDoctorChecks } = await import("./doctor.js");
      const checks = runDoctorChecks();
      const installCheck = checks.find((c) => c.name === "Skills directory");
      expect(installCheck).toMatchObject({ status: "pass", message: "1 skill installed" });
      expect(installCheck?.note).toBe(
        "2 other folders in /tmp/test-home/.agents/skills not installed by Arcana (not checked)",
      );
      // The foreign folders have no SKILL.md here; Arcana does not judge or fix them.
      expect(checks.find((c) => c.name === "Skill health")).toMatchObject({ status: "pass", message: "1 skill valid" });
      expect(checks.filter((c) => c.fix?.includes("foreign-"))).toEqual([]);
    });

    it("should warn when install dir is missing", async () => {
      fsMock.existsSync.mockReturnValue(false);

      const { runDoctorChecks } = await import("./doctor.js");
      const checks = runDoctorChecks();
      const installCheck = checks.find((c) => c.name === "Skills directory");

      expect(installCheck?.status).toBe("warn");
      expect(installCheck?.message).toContain("not found");
      expect(installCheck?.fix).toBe("Run: arcana install --all");
    });

    it("should pass symlink check with no symlinks", async () => {
      mockFsUtils.listSymlinks.mockReturnValue([]);

      const { runDoctorChecks } = await import("./doctor.js");
      const checks = runDoctorChecks();
      const symlinkCheck = checks.find((c) => c.name === "Symlinks");

      expect(symlinkCheck?.status).toBe("pass");
      expect(symlinkCheck?.message).toBe("No symlink directory");
    });

    it("should warn with broken symlinks", async () => {
      mockFsUtils.listSymlinks.mockReturnValue([
        { name: "skill1", fullPath: "/tmp/skill1", target: "/nonexistent", broken: true, intoInstallDir: true },
        { name: "skill2", fullPath: "/tmp/skill2", target: "/valid", broken: false, intoInstallDir: false },
      ]);

      const { runDoctorChecks } = await import("./doctor.js");
      const checks = runDoctorChecks();
      const symlinkCheck = checks.find((c) => c.name === "Symlinks");

      expect(symlinkCheck?.status).toBe("warn");
      expect(symlinkCheck?.message).toBe("1/2 broken symlinks");
      expect(symlinkCheck?.fix).toBe("Run: arcana clean --yes");
    });

    it("never offers clean for a broken link that Arcana did not make", async () => {
      mockFsUtils.listSymlinks.mockReturnValue([
        { name: "theirs", fullPath: "/tmp/theirs", target: "/elsewhere", broken: true, intoInstallDir: false },
      ]);

      const { runDoctorChecks } = await import("./doctor.js");
      const symlinkCheck = runDoctorChecks().find((c) => c.name === "Symlinks");

      expect(symlinkCheck?.status).toBe("warn");
      expect(symlinkCheck?.fix).toBe("Not made by Arcana, remove by hand if unused: theirs");
    });

    it("should pass git config check when git returns name and email", async () => {
      gitReturns(mockChildProcess, "John Doe", "john@example.com");

      const { runDoctorChecks } = await import("./doctor.js");
      const checks = runDoctorChecks();
      const gitCheck = checks.find((c) => c.name === "Git config");

      expect(gitCheck?.status).toBe("pass");
      expect(gitCheck?.message).toBe("John Doe <john@example.com>");
    });

    it("should warn when git is not found", async () => {
      (mockChildProcess.spawnSync as unknown as Mock).mockReturnValue({
        status: null,
        stdout: "",
        error: new Error("spawnSync git ENOENT"),
      });

      const { runDoctorChecks } = await import("./doctor.js");
      const checks = runDoctorChecks();
      const gitCheck = checks.find((c) => c.name === "Git config");

      expect(gitCheck?.status).toBe("warn");
      expect(gitCheck?.message).toBe("Git not found");
      expect(gitCheck?.fix).toContain("Install Git");
    });

    it("reports a missing git identity, not a missing git, and offers no runnable fix", async () => {
      gitReturns(mockChildProcess, "", "");

      const { runDoctorChecks } = await import("./doctor.js");
      const gitCheck = runDoctorChecks().find((c) => c.name === "Git config");

      expect(gitCheck?.status).toBe("warn");
      expect(gitCheck?.message).toBe("Git identity not set: user.name, user.email");
      expect(gitCheck?.fix).toContain("git config --global user.name");
    });

    it("should pass arcana config check with no config file", async () => {
      fsMock.existsSync.mockImplementation((path: string) => {
        if (path.includes("config.json")) return false;
        return true;
      });

      const { runDoctorChecks } = await import("./doctor.js");
      const checks = runDoctorChecks();
      const configCheck = checks.find((c) => c.name === "Arcana config");

      expect(configCheck?.status).toBe("pass");
      expect(configCheck?.message).toBe("Using defaults");
    });

    it("should fail arcana config check with invalid JSON", async () => {
      fsMock.existsSync.mockImplementation((path: string) => {
        if (path.includes("config.json")) return true;
        return false;
      });
      fsMock.readFileSync.mockReturnValue("not valid json");

      const { runDoctorChecks } = await import("./doctor.js");
      const checks = runDoctorChecks();
      const configCheck = checks.find((c) => c.name === "Arcana config");

      expect(configCheck?.status).toBe("fail");
      expect(configCheck?.message).toBe("Invalid JSON");
      expect(configCheck?.fix).toBe("Run: arcana config reset");
    });

    it("should pass skill validity check when all skills valid", async () => {
      fsMock.existsSync.mockReturnValue(true);
      fsMock.readdirSync.mockReturnValue(["skill1", "skill2"]);
      fsMock.statSync.mockReturnValue({ isDirectory: () => true });
      fsMock.openSync.mockReturnValue(3);
      fsMock.readSync.mockImplementation((_fd: number, buf: Buffer) => {
        buf.write("---\n", 0);
        return 4;
      });

      const { runDoctorChecks } = await import("./doctor.js");
      const checks = runDoctorChecks();
      const validityCheck = checks.find((c) => c.name === "Skill health");

      expect(validityCheck?.status).toBe("pass");
      expect(validityCheck?.message).toBe("2 skills valid");
    });

    it("should warn when skills have missing SKILL.md", async () => {
      fsMock.existsSync.mockImplementation((path: string) => {
        if (path.includes("SKILL.md")) return false;
        return true;
      });
      fsMock.readdirSync.mockReturnValue(["skill1"]);
      fsMock.statSync.mockReturnValue({ isDirectory: () => true });

      const { runDoctorChecks } = await import("./doctor.js");
      const checks = runDoctorChecks();
      const validityCheck = checks.find((c) => c.name === "Skill health");

      expect(validityCheck?.status).toBe("warn");
      expect(validityCheck?.message).toContain("1/1 skills have issues");
      expect(validityCheck?.fix).toBe("Run: arcana uninstall skill1");
    });

    it("never turns a folder name with shell characters into a runnable fix", async () => {
      fsMock.existsSync.mockImplementation((path: string) => !path.includes("SKILL.md"));
      fsMock.readdirSync.mockReturnValue(["x;touch pwned"]);
      fsMock.statSync.mockReturnValue({ isDirectory: () => true });

      const { runDoctorChecks } = await import("./doctor.js");
      const checks = runDoctorChecks();

      // Not a valid skill name, so it is not one of Arcana's skills and no check names it.
      expect(checks.find((c) => c.name === "Skill health")?.fix).toBeUndefined();
      expect(JSON.stringify(checks)).not.toContain("pwned");
    });
  });

  describe("doctorCommand", () => {
    it("should return valid JSON in JSON mode", async () => {
      const output: string[] = [];
      vi.spyOn(console, "log").mockImplementation((msg: string) => {
        output.push(msg);
      });

      fsMock.existsSync.mockReturnValue(false);
      gitReturns(mockChildProcess, "Test User", "test@example.com");

      const { doctorCommand } = await import("./doctor.js");
      doctorCommand({ json: true });

      const jsonOutput = parseJson(output.join("\n"));
      expect(jsonOutput).toHaveProperty("checks");
      expect(Array.isArray(jsonOutput.checks)).toBe(true);
      expect(jsonOutput.checks?.length).toBeGreaterThan(0);
      expect(jsonOutput.checks?.[0]).toHaveProperty("name");
      expect(jsonOutput.checks?.[0]).toHaveProperty("status");
      expect(jsonOutput.checks?.[0]).toHaveProperty("message");
    });

    it("should not throw in human mode", async () => {
      fsMock.existsSync.mockReturnValue(false);
      gitReturns(mockChildProcess, "Test User", "test@example.com");

      const { doctorCommand } = await import("./doctor.js");
      expect(() => doctorCommand({ json: false })).not.toThrow();
    });

    it("never prints the banner (only bare arcana and --help do)", async () => {
      fsMock.existsSync.mockReturnValue(false);
      gitReturns(mockChildProcess, "Test User", "test@example.com");

      const log = vi.spyOn(console, "log").mockImplementation(() => {});
      const { doctorCommand } = await import("./doctor.js");
      doctorCommand({ json: false });

      expect(log.mock.calls.flat().join("\n")).not.toContain("sporesec");
    });
  });

  describe("scope", () => {
    it("checks Arcana's own install only, never Claude Code's disk or sessions", async () => {
      const { runDoctorChecks } = await import("./doctor.js");
      expect(runDoctorChecks().map((c) => c.name)).toEqual([
        "Node.js",
        "Skills directory",
        "Symlinks",
        "Skill health",
        "Skill sizes",
        "Git config",
        "Arcana config",
      ]);
    });
  });
});
