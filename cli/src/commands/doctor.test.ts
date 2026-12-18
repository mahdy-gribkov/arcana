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
  getDirSize: vi.fn(() => 1024 * 1024), // 1MB default
  listSymlinks: vi.fn(() => []),
  isOrphanedProject: vi.fn(() => false),
}));

vi.mock("../utils/ui.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../utils/ui.js")>()),
  suggest: vi.fn(),
}));

vi.mock("node:fs", () => ({
  existsSync: vi.fn(),
  readdirSync: vi.fn(() => []),
  readFileSync: vi.fn(),
  statSync: vi.fn(),
  openSync: vi.fn(),
  readSync: vi.fn(),
  closeSync: vi.fn(),
}));

describe("doctor", () => {
  let mockFs: MockedObject<typeof import("node:fs")>;
  let mockChildProcess: typeof import("node:child_process");
  let mockFsUtils: MockedObject<typeof import("../utils/fs.js")>;

  beforeEach(async () => {
    vi.resetModules();
    mockFs = vi.mocked(await import("node:fs"));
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
      expect(checkNodeVersion("v22.12.0").status).toBe("pass");
      expect(checkNodeVersion("v24.15.0").status).toBe("pass");
      expect(checkNodeVersion("v22.11.0")).toMatchObject({
        status: "fail",
        message: "v22.11.0 (need >=22.12.0)",
        fix: "Install Node.js 22.12.0 or later",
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
      mockFs.existsSync.mockReturnValue(true);
      mockFs.readdirSync.mockReturnValue(["skill1", "skill2"]);
      mockFs.statSync.mockReturnValue({ isDirectory: () => true });

      const { runDoctorChecks } = await import("./doctor.js");
      const checks = runDoctorChecks();
      const installCheck = checks.find((c) => c.name === "Skills directory");

      expect(installCheck?.status).toBe("pass");
      expect(installCheck?.message).toBe("2 skills installed");
    });

    it("should warn when install dir is missing", async () => {
      mockFs.existsSync.mockReturnValue(false);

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
        { name: "skill1", fullPath: "/tmp/skill1", target: "/nonexistent", broken: true },
        { name: "skill2", fullPath: "/tmp/skill2", target: "/valid", broken: false },
      ]);

      const { runDoctorChecks } = await import("./doctor.js");
      const checks = runDoctorChecks();
      const symlinkCheck = checks.find((c) => c.name === "Symlinks");

      expect(symlinkCheck?.status).toBe("warn");
      expect(symlinkCheck?.message).toBe("1/2 broken symlinks");
      expect(symlinkCheck?.fix).toBe("Run: arcana clean --yes");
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
      expect(gitCheck?.fixArgs).toBeUndefined();
    });

    it("should pass arcana config check with no config file", async () => {
      mockFs.existsSync.mockImplementation((path: string) => {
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
      mockFs.existsSync.mockImplementation((path: string) => {
        if (path.includes("config.json")) return true;
        return false;
      });
      mockFs.readFileSync.mockReturnValue("not valid json");

      const { runDoctorChecks } = await import("./doctor.js");
      const checks = runDoctorChecks();
      const configCheck = checks.find((c) => c.name === "Arcana config");

      expect(configCheck?.status).toBe("fail");
      expect(configCheck?.message).toBe("Invalid JSON");
      expect(configCheck?.fix).toBe("Run: arcana config reset");
    });

    it("should pass disk usage check under threshold", async () => {
      mockFs.existsSync.mockImplementation((path: string) => {
        if (path.toString().includes("projects")) return true;
        if (path.toString().includes("SKILL.md")) return true;
        return false;
      });
      mockFs.readdirSync.mockImplementation((path: string) => {
        if (path.toString().includes("projects")) return ["project1"];
        return [];
      });
      mockFs.statSync.mockReturnValue({ isDirectory: () => true });
      mockFsUtils.getDirSize.mockReturnValue(100 * 1024 * 1024); // 100MB

      const { runDoctorChecks } = await import("./doctor.js");
      const checks = runDoctorChecks();
      const diskCheck = checks.find((c) => c.name === "Disk usage");

      expect(diskCheck?.status).toBe("pass");
      expect(diskCheck?.message).toContain("100.0 MB");
    });

    it("should warn when disk usage over threshold", async () => {
      mockFs.existsSync.mockImplementation((path: string) => {
        if (path.toString().includes("projects")) return true;
        if (path.toString().includes("SKILL.md")) return true;
        return false;
      });
      mockFs.readdirSync.mockImplementation((path: string) => {
        if (path.toString().includes("projects")) return ["project1", "project2"];
        return [];
      });
      mockFs.statSync.mockReturnValue({ isDirectory: () => true });
      mockFsUtils.getDirSize.mockReturnValue(600 * 1024 * 1024); // 600MB (over 500MB threshold)

      const { runDoctorChecks } = await import("./doctor.js");
      const checks = runDoctorChecks();
      const diskCheck = checks.find((c) => c.name === "Disk usage");

      expect(diskCheck?.status).toBe("warn");
      expect(diskCheck?.message).toContain("threshold: 500 MB");
    });

    it("should pass skill validity check when all skills valid", async () => {
      mockFs.existsSync.mockReturnValue(true);
      mockFs.readdirSync.mockReturnValue(["skill1", "skill2"]);
      mockFs.statSync.mockReturnValue({ isDirectory: () => true });
      mockFs.openSync.mockReturnValue(3);
      mockFs.readSync.mockImplementation((_fd: number, buf: Buffer) => {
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
      mockFs.existsSync.mockImplementation((path: string) => {
        if (path.includes("SKILL.md")) return false;
        return true;
      });
      mockFs.readdirSync.mockReturnValue(["skill1"]);
      mockFs.statSync.mockReturnValue({ isDirectory: () => true });

      const { runDoctorChecks } = await import("./doctor.js");
      const checks = runDoctorChecks();
      const validityCheck = checks.find((c) => c.name === "Skill health");

      expect(validityCheck?.status).toBe("warn");
      expect(validityCheck?.message).toContain("1/1 skills have issues");
      expect(validityCheck?.fix).toBe("Run: arcana uninstall skill1");
      expect(validityCheck?.fixArgs).toEqual(["uninstall", "skill1"]);
    });

    it("never turns a folder name with shell characters into a runnable fix", async () => {
      mockFs.existsSync.mockImplementation((path: string) => !path.includes("SKILL.md"));
      mockFs.readdirSync.mockReturnValue(["x;touch pwned"]);
      mockFs.statSync.mockReturnValue({ isDirectory: () => true });

      const { runDoctorChecks } = await import("./doctor.js");
      const validityCheck = runDoctorChecks().find((c) => c.name === "Skill health");

      expect(validityCheck?.fixArgs).toBeUndefined();
      expect(validityCheck?.fix).toContain("by hand");
    });
  });

  describe("doctorCommand", () => {
    it("should return valid JSON in JSON mode", async () => {
      const output: string[] = [];
      vi.spyOn(console, "log").mockImplementation((msg: string) => {
        output.push(msg);
      });

      mockFs.existsSync.mockReturnValue(false);
      gitReturns(mockChildProcess, "Test User", "test@example.com");

      const { doctorCommand } = await import("./doctor.js");
      doctorCommand({ json: true });

      const jsonOutput = parseJson(output.join("\n"));
      expect(jsonOutput).toHaveProperty("checks");
      expect(Array.isArray(jsonOutput.checks)).toBe(true);
      expect(jsonOutput.checks.length).toBeGreaterThan(0);
      expect(jsonOutput.checks[0]).toHaveProperty("name");
      expect(jsonOutput.checks[0]).toHaveProperty("status");
      expect(jsonOutput.checks[0]).toHaveProperty("message");
    });

    it("should not throw in human mode", async () => {
      mockFs.existsSync.mockReturnValue(false);
      gitReturns(mockChildProcess, "Test User", "test@example.com");

      const { doctorCommand } = await import("./doctor.js");
      expect(() => doctorCommand({ json: false })).not.toThrow();
    });

    it("never prints the banner (only bare arcana and --help do)", async () => {
      mockFs.existsSync.mockReturnValue(false);
      gitReturns(mockChildProcess, "Test User", "test@example.com");

      const log = vi.spyOn(console, "log").mockImplementation(() => {});
      const { doctorCommand } = await import("./doctor.js");
      doctorCommand({ json: false });

      expect(log.mock.calls.flat().join("\n")).not.toContain("sporesec");
    });
  });

  describe("checkSessionBloat via runDoctorChecks", () => {
    it("should warn when session .jsonl files exceed 50 MB", async () => {
      // existsSync: true for projects dir and everything else
      mockFs.existsSync.mockReturnValue(true);
      // readdirSync: return projects, then jsonl files inside each project
      mockFs.readdirSync.mockImplementation((path: string) => {
        if (path.toString().includes("projects") && !path.toString().includes("proj-a")) {
          return ["proj-a"];
        }
        if (path.toString().includes("proj-a")) {
          return ["session1.jsonl"];
        }
        return [];
      });
      // statSync: directories for project folders, bloated size for .jsonl
      mockFs.statSync.mockImplementation((path: string) => {
        if (path.toString().includes(".jsonl")) {
          return { isDirectory: () => false, size: 60 * 1024 * 1024 }; // 60 MB
        }
        return { isDirectory: () => true, size: 0 };
      });
      // openSync/readSync for skill validity check
      mockFs.openSync.mockReturnValue(3);
      mockFs.readSync.mockImplementation((_fd: number, buf: Buffer) => {
        buf.write("---\n", 0);
        return 4;
      });
      // Git config
      gitReturns(mockChildProcess, "User", "user@test.com");
      mockFsUtils.getDirSize.mockReturnValue(1024);

      const { runDoctorChecks } = await import("./doctor.js");
      const checks = runDoctorChecks();
      const sessionCheck = checks.find((c) => c.name === "Session bloat");

      expect(sessionCheck).toBeDefined();
      expect(sessionCheck?.status).toBe("warn");
      expect(sessionCheck?.message).toContain("session files >50 MB");
      expect(sessionCheck?.message).toContain("proj-a");
      expect(sessionCheck?.fix).toBe("Run: arcana clean --claude-data --aggressive");
    });

    it("should sort bloated sessions by size, largest first", async () => {
      mockFs.existsSync.mockReturnValue(true);
      mockFs.readdirSync.mockImplementation((path: string) => {
        if (path.toString().includes("projects") && !path.toString().includes("proj-")) {
          return ["proj-small", "proj-large"];
        }
        if (path.toString().includes("proj-small")) {
          return ["small.jsonl"];
        }
        if (path.toString().includes("proj-large")) {
          return ["large.jsonl"];
        }
        return [];
      });
      mockFs.statSync.mockImplementation((path: string) => {
        if (path.toString().includes("small.jsonl")) {
          return { isDirectory: () => false, size: 55 * 1024 * 1024 }; // 55 MB
        }
        if (path.toString().includes("large.jsonl")) {
          return { isDirectory: () => false, size: 100 * 1024 * 1024 }; // 100 MB
        }
        return { isDirectory: () => true, size: 0 };
      });
      mockFs.openSync.mockReturnValue(3);
      mockFs.readSync.mockImplementation((_fd: number, buf: Buffer) => {
        buf.write("---\n", 0);
        return 4;
      });
      gitReturns(mockChildProcess, "User", "user@test.com");
      mockFsUtils.getDirSize.mockReturnValue(1024);

      const { runDoctorChecks } = await import("./doctor.js");
      const checks = runDoctorChecks();
      const sessionCheck = checks.find((c) => c.name === "Session bloat");

      expect(sessionCheck?.status).toBe("warn");
      expect(sessionCheck?.message).toContain("2 session files");
      // Largest should be mentioned: proj-large (100 MB)
      expect(sessionCheck?.message).toContain("proj-large");
    });

    it("should pass when no session files exceed 50 MB", async () => {
      mockFs.existsSync.mockReturnValue(true);
      mockFs.readdirSync.mockImplementation((path: string) => {
        if (path.toString().includes("projects") && !path.toString().includes("proj-a")) {
          return ["proj-a"];
        }
        if (path.toString().includes("proj-a")) {
          return ["session.jsonl"];
        }
        return [];
      });
      mockFs.statSync.mockImplementation((path: string) => {
        if (path.toString().includes(".jsonl")) {
          return { isDirectory: () => false, size: 10 * 1024 * 1024 }; // 10 MB, under threshold
        }
        return { isDirectory: () => true, size: 0 };
      });
      mockFs.openSync.mockReturnValue(3);
      mockFs.readSync.mockImplementation((_fd: number, buf: Buffer) => {
        buf.write("---\n", 0);
        return 4;
      });
      gitReturns(mockChildProcess, "User", "user@test.com");
      mockFsUtils.getDirSize.mockReturnValue(1024);

      const { runDoctorChecks } = await import("./doctor.js");
      const checks = runDoctorChecks();
      const sessionCheck = checks.find((c) => c.name === "Session bloat");

      expect(sessionCheck?.status).toBe("pass");
      expect(sessionCheck?.message).toBe("No session files >50 MB");
    });
  });

  describe("RTK check removal verification", () => {
    it("should not include RTK in doctor checks", async () => {
      const { runDoctorChecks } = await import("./doctor.js");
      const checks = runDoctorChecks();
      const rtkCheck = checks.find((c) => c.name === "RTK");
      expect(rtkCheck).toBeUndefined();
    });

    it("should have exactly 11 checks", async () => {
      const { runDoctorChecks } = await import("./doctor.js");
      const checks = runDoctorChecks();
      expect(checks).toHaveLength(11);
    });
  });
});
