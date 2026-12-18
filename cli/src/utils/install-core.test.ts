import { describe, it, expect, vi, beforeEach } from "vitest";

describe("install-core", () => {
  let preInstallScan: typeof import("./install-core.js").preInstallScan;
  let preInstallConflictCheck: typeof import("./install-core.js").preInstallConflictCheck;
  let sizeWarning: typeof import("./install-core.js").sizeWarning;
  let canInstall: typeof import("./install-core.js").canInstall;
  let detectProviderChange: typeof import("./install-core.js").detectProviderChange;
  let installOneCore: typeof import("./install-core.js").installOneCore;

  beforeEach(async () => {
    vi.resetModules();

    vi.doMock("@clack/prompts", () => ({
      confirm: vi.fn(() => Promise.resolve(true)),
      isCancel: vi.fn(() => false),
    }));

    vi.doMock("./scanner.js", () => ({
      scanSkillContent: vi.fn(() => []),
    }));

    vi.doMock("./integrity.js", () => ({
      updateLockEntry: vi.fn(),
    }));

    vi.doMock("./conflict-check.js", () => ({
      checkConflicts: vi.fn(() => []),
    }));

    vi.doMock("./project-context.js", () => ({
      detectProjectContext: vi.fn(() => ({ type: "unknown", lang: "general", frameworks: [], hasTests: false })),
    }));

    vi.doMock("./fs.js", () => ({
      installSkill: vi.fn(),
      getSkillDir: vi.fn((n: string) => `/nonexistent-arcana-test/${n}`),
      getInstallDir: vi.fn(() => "/nonexistent-arcana-test"),
      isSkillInstalled: vi.fn(() => false),
      readSkillMeta: vi.fn(() => null),
    }));

    const mod = await import("./install-core.js");
    preInstallScan = mod.preInstallScan;
    preInstallConflictCheck = mod.preInstallConflictCheck;
    sizeWarning = mod.sizeWarning;
    canInstall = mod.canInstall;
    detectProviderChange = mod.detectProviderChange;
    installOneCore = mod.installOneCore;
  });

  describe("preInstallScan", () => {
    it("proceeds when no SKILL.md in files", () => {
      const result = preInstallScan("test", [{ path: "README.md", content: "hello" }]);
      expect(result.proceed).toBe(true);
      expect(result.critical).toHaveLength(0);
    });

    it("proceeds when scanner finds no issues", () => {
      const result = preInstallScan("test", [{ path: "SKILL.md", content: "---\nname: test\n---\nBody" }]);
      expect(result.proceed).toBe(true);
    });
  });

  describe("preInstallConflictCheck", () => {
    it("proceeds when no conflicts found", () => {
      const result = preInstallConflictCheck(
        "test",
        { name: "test", version: "1.0.0", description: "Test", source: "test", tags: [], verified: false },
        [{ path: "SKILL.md", content: "---\nname: test\n---\nBody" }],
      );
      expect(result.proceed).toBe(true);
      expect(result.blocks).toHaveLength(0);
    });

    it("blocks when conflicts exist and force=false", async () => {
      vi.resetModules();

      vi.doMock("@clack/prompts", () => ({
        confirm: vi.fn(() => Promise.resolve(true)),
        isCancel: vi.fn(() => false),
      }));
      vi.doMock("./scanner.js", () => ({
        scanSkillContent: vi.fn(() => []),
      }));
      vi.doMock("./integrity.js", () => ({ updateLockEntry: vi.fn() }));
      vi.doMock("./conflict-check.js", () => ({
        checkConflicts: vi.fn(() => [{ severity: "block", message: "Framework conflict detected" }]),
      }));
      vi.doMock("./project-context.js", () => ({
        detectProjectContext: vi.fn(() => ({ type: "unknown", lang: "general", frameworks: [], hasTests: false })),
      }));
      vi.doMock("./fs.js", () => ({
        installSkill: vi.fn(),
        getSkillDir: vi.fn((n: string) => `/nonexistent-arcana-test/${n}`),
        getInstallDir: vi.fn(() => "/nonexistent-arcana-test"),
        isSkillInstalled: vi.fn(() => false),
        readSkillMeta: vi.fn(() => null),
      }));

      const mod = await import("./install-core.js");
      const result = mod.preInstallConflictCheck(
        "test",
        { name: "test", version: "1.0.0", description: "Test", source: "test", tags: [], verified: false },
        [{ path: "SKILL.md", content: "---\nname: test\n---\nBody" }],
        false,
      );
      expect(result.proceed).toBe(false);
      expect(result.blocks).toHaveLength(1);
      expect(result.blocks[0]).toContain("Framework conflict");
    });

    it("proceeds when conflicts exist but force=true", async () => {
      vi.resetModules();

      vi.doMock("@clack/prompts", () => ({
        confirm: vi.fn(() => Promise.resolve(true)),
        isCancel: vi.fn(() => false),
      }));
      vi.doMock("./scanner.js", () => ({
        scanSkillContent: vi.fn(() => []),
      }));
      vi.doMock("./integrity.js", () => ({ updateLockEntry: vi.fn() }));
      vi.doMock("./conflict-check.js", () => ({
        checkConflicts: vi.fn(() => [{ severity: "block", message: "Framework conflict detected" }]),
      }));
      vi.doMock("./project-context.js", () => ({
        detectProjectContext: vi.fn(() => ({ type: "unknown", lang: "general", frameworks: [], hasTests: false })),
      }));
      vi.doMock("./fs.js", () => ({
        installSkill: vi.fn(),
        getSkillDir: vi.fn((n: string) => `/nonexistent-arcana-test/${n}`),
        getInstallDir: vi.fn(() => "/nonexistent-arcana-test"),
        isSkillInstalled: vi.fn(() => false),
        readSkillMeta: vi.fn(() => null),
      }));

      const mod = await import("./install-core.js");
      const result = mod.preInstallConflictCheck(
        "test",
        { name: "test", version: "1.0.0", description: "Test", source: "test", tags: [], verified: false },
        [{ path: "SKILL.md", content: "---\nname: test\n---\nBody" }],
        true,
      );
      expect(result.proceed).toBe(true);
      expect(result.blocks).toHaveLength(1);
    });
  });

  describe("sizeWarning", () => {
    it("returns null for small skills", () => {
      expect(sizeWarning(10)).toBeNull();
      expect(sizeWarning(50)).toBeNull();
    });

    it("returns warning for large skills", () => {
      const warn = sizeWarning(100);
      expect(warn).toBeTruthy();
      expect(warn).toContain("100");
      expect(warn).toContain("tokens");
    });
  });

  describe("canInstall", () => {
    it("proceeds when skill is not installed", () => {
      const result = canInstall("new-skill");
      expect(result.proceed).toBe(true);
    });

    it("proceeds when force is true even if installed", async () => {
      vi.resetModules();

      vi.doMock("./scanner.js", () => ({ scanSkillContent: vi.fn(() => []) }));
      vi.doMock("./integrity.js", () => ({ updateLockEntry: vi.fn() }));
      vi.doMock("./conflict-check.js", () => ({ checkConflicts: vi.fn(() => []) }));
      vi.doMock("./project-context.js", () => ({
        detectProjectContext: vi.fn(() => ({ type: "unknown", lang: "general", frameworks: [], hasTests: false })),
      }));
      vi.doMock("./fs.js", () => ({
        installSkill: vi.fn(),
        getSkillDir: vi.fn((n: string) => `/nonexistent-arcana-test/${n}`),
        getInstallDir: vi.fn(() => "/nonexistent-arcana-test"),
        isSkillInstalled: vi.fn(() => true),
        readSkillMeta: vi.fn(() => null),
      }));

      const mod = await import("./install-core.js");
      const result = mod.canInstall("existing-skill", true);
      expect(result.proceed).toBe(true);
    });

    it("blocks when installed and no force", async () => {
      vi.resetModules();

      vi.doMock("./scanner.js", () => ({ scanSkillContent: vi.fn(() => []) }));
      vi.doMock("./integrity.js", () => ({ updateLockEntry: vi.fn() }));
      vi.doMock("./conflict-check.js", () => ({ checkConflicts: vi.fn(() => []) }));
      vi.doMock("./project-context.js", () => ({
        detectProjectContext: vi.fn(() => ({ type: "unknown", lang: "general", frameworks: [], hasTests: false })),
      }));
      vi.doMock("./fs.js", () => ({
        installSkill: vi.fn(),
        getSkillDir: vi.fn((n: string) => `/nonexistent-arcana-test/${n}`),
        getInstallDir: vi.fn(() => "/nonexistent-arcana-test"),
        isSkillInstalled: vi.fn(() => true),
        readSkillMeta: vi.fn(() => null),
      }));

      const mod = await import("./install-core.js");
      const result = mod.canInstall("existing-skill");
      expect(result.proceed).toBe(false);
      expect(result.reason).toContain("already installed");
    });
  });

  describe("detectProviderChange", () => {
    it("returns null when no existing meta", () => {
      expect(detectProviderChange("test", "arcana")).toBeNull();
    });

    it("returns null when same provider", async () => {
      vi.resetModules();

      vi.doMock("./scanner.js", () => ({ scanSkillContent: vi.fn(() => []) }));
      vi.doMock("./integrity.js", () => ({ updateLockEntry: vi.fn() }));
      vi.doMock("./conflict-check.js", () => ({ checkConflicts: vi.fn(() => []) }));
      vi.doMock("./project-context.js", () => ({
        detectProjectContext: vi.fn(() => ({ type: "unknown", lang: "general", frameworks: [], hasTests: false })),
      }));
      vi.doMock("./fs.js", () => ({
        installSkill: vi.fn(),
        getSkillDir: vi.fn((n: string) => `/nonexistent-arcana-test/${n}`),
        getInstallDir: vi.fn(() => "/nonexistent-arcana-test"),
        isSkillInstalled: vi.fn(() => false),
        readSkillMeta: vi.fn(() => ({ source: "arcana", version: "1.0.0" })),
      }));

      const mod = await import("./install-core.js");
      expect(mod.detectProviderChange("test", "arcana")).toBeNull();
    });

    it("returns warning when provider differs", async () => {
      vi.resetModules();

      vi.doMock("./scanner.js", () => ({ scanSkillContent: vi.fn(() => []) }));
      vi.doMock("./integrity.js", () => ({ updateLockEntry: vi.fn() }));
      vi.doMock("./conflict-check.js", () => ({ checkConflicts: vi.fn(() => []) }));
      vi.doMock("./project-context.js", () => ({
        detectProjectContext: vi.fn(() => ({ type: "unknown", lang: "general", frameworks: [], hasTests: false })),
      }));
      vi.doMock("./fs.js", () => ({
        installSkill: vi.fn(),
        getSkillDir: vi.fn((n: string) => `/nonexistent-arcana-test/${n}`),
        getInstallDir: vi.fn(() => "/nonexistent-arcana-test"),
        isSkillInstalled: vi.fn(() => false),
        readSkillMeta: vi.fn(() => ({ source: "old-provider", version: "1.0.0" })),
      }));

      const mod = await import("./install-core.js");
      const msg = mod.detectProviderChange("test", "new-provider");
      expect(msg).toContain("Overwriting");
      expect(msg).toContain("old-provider");
      expect(msg).toContain("new-provider");
    });
  });

  describe("installOneCore", () => {
    it("installs successfully with valid provider", async () => {
      const mockProvider = {
        name: "test-provider",
        displayName: "test-provider",
        clearCache: vi.fn(),
        fetch: vi.fn(() => Promise.resolve([{ path: "SKILL.md", content: "---\nname: test\n---\nBody" }])),
        info: vi.fn(() =>
          Promise.resolve({
            name: "test",
            version: "1.0.0",
            description: "Test",
            source: "test",
            tags: [],
            verified: false,
          }),
        ),
        list: vi.fn(() => Promise.resolve([])),
        search: vi.fn(() => Promise.resolve([])),
      };

      const result = await installOneCore("test", mockProvider, {});
      expect(result.success).toBe(true);
      expect(result.skillName).toBe("test");
      expect(result.files).toHaveLength(1);
      expect(result.sizeKB).toBeGreaterThan(0);
    });

    it("saves the provider tags, conflicts and companions in the skill meta for curate", async () => {
      const { installSkill } = await import("./fs.js");
      const mockProvider = {
        name: "test-provider",
        displayName: "test-provider",
        clearCache: vi.fn(),
        fetch: vi.fn(() => Promise.resolve([{ path: "SKILL.md", content: "---\nname: test\n---\nBody" }])),
        info: vi.fn(() =>
          Promise.resolve({
            name: "test",
            version: "1.0.0",
            description: "Test",
            source: "test",
            tags: ["typescript"],
            conflicts: ["other"],
            companions: ["testing"],
          }),
        ),
        list: vi.fn(() => Promise.resolve([])),
        search: vi.fn(() => Promise.resolve([])),
      };

      await installOneCore("test", mockProvider, {});
      expect(installSkill).toHaveBeenCalledWith(
        "test",
        expect.any(Array),
        expect.objectContaining({ tags: ["typescript"], conflicts: ["other"], companions: ["testing"] }),
      );
    });

    it("blocks on critical scan findings without force", async () => {
      vi.resetModules();

      vi.doMock("./scanner.js", () => ({
        scanSkillContent: vi.fn(() => [{ level: "critical", category: "injection", detail: "dangerous", line: 1 }]),
      }));
      vi.doMock("./integrity.js", () => ({ updateLockEntry: vi.fn() }));
      vi.doMock("./conflict-check.js", () => ({ checkConflicts: vi.fn(() => []) }));
      vi.doMock("./project-context.js", () => ({
        detectProjectContext: vi.fn(() => ({ type: "unknown", lang: "general", frameworks: [], hasTests: false })),
      }));
      vi.doMock("./fs.js", () => ({
        installSkill: vi.fn(),
        getSkillDir: vi.fn((n: string) => `/nonexistent-arcana-test/${n}`),
        getInstallDir: vi.fn(() => "/nonexistent-arcana-test"),
        isSkillInstalled: vi.fn(() => false),
        readSkillMeta: vi.fn(() => null),
      }));

      const mod = await import("./install-core.js");
      const mockProvider = {
        name: "test-provider",
        displayName: "test-provider",
        clearCache: vi.fn(),
        fetch: vi.fn(() => Promise.resolve([{ path: "SKILL.md", content: "---\nname: test\n---\nBody" }])),
        info: vi.fn(() =>
          Promise.resolve({
            name: "test",
            version: "1.0.0",
            description: "Test",
            source: "test",
            tags: [],
            verified: false,
          }),
        ),
        list: vi.fn(() => Promise.resolve([])),
        search: vi.fn(() => Promise.resolve([])),
      };

      const result = await mod.installOneCore("test", mockProvider, {});
      expect(result.success).toBe(false);
      expect(result.blocked).toBe("scan");
    });

    it("prompts for confirmation when --force with critical findings on TTY", async () => {
      vi.resetModules();

      const mockConfirm = vi.fn(() => Promise.resolve(false));
      vi.doMock("@clack/prompts", () => ({
        confirm: mockConfirm,
        isCancel: vi.fn(() => false),
      }));
      vi.doMock("./scanner.js", () => ({
        scanSkillContent: vi.fn(() => [{ level: "critical", category: "injection", detail: "dangerous", line: 1 }]),
      }));
      vi.doMock("./integrity.js", () => ({ updateLockEntry: vi.fn() }));
      vi.doMock("./conflict-check.js", () => ({ checkConflicts: vi.fn(() => []) }));
      vi.doMock("./project-context.js", () => ({
        detectProjectContext: vi.fn(() => ({ type: "unknown", lang: "general", frameworks: [], hasTests: false })),
      }));
      vi.doMock("./fs.js", () => ({
        installSkill: vi.fn(),
        getSkillDir: vi.fn((n: string) => `/nonexistent-arcana-test/${n}`),
        getInstallDir: vi.fn(() => "/nonexistent-arcana-test"),
        isSkillInstalled: vi.fn(() => false),
        readSkillMeta: vi.fn(() => null),
      }));

      // Simulate TTY
      const origIsTTY = process.stdout.isTTY;
      const origInTTY = process.stdin.isTTY;
      Object.defineProperty(process.stdout, "isTTY", { value: true, writable: true, configurable: true });
      Object.defineProperty(process.stdin, "isTTY", { value: true, writable: true, configurable: true });

      const mod = await import("./install-core.js");
      const mockProvider = {
        name: "test-provider",
        displayName: "test-provider",
        clearCache: vi.fn(),
        fetch: vi.fn(() => Promise.resolve([{ path: "SKILL.md", content: "---\nname: test\n---\nBody" }])),
        info: vi.fn(() =>
          Promise.resolve({
            name: "test",
            version: "1.0.0",
            description: "Test",
            source: "test",
            tags: [],
            verified: false,
          }),
        ),
        list: vi.fn(() => Promise.resolve([])),
        search: vi.fn(() => Promise.resolve([])),
      };

      const result = await mod.installOneCore("test", mockProvider, { force: true });
      expect(result.success).toBe(false);
      expect(result.error).toBe("User declined forced install");
      expect(mockConfirm).toHaveBeenCalled();

      Object.defineProperty(process.stdout, "isTTY", { value: origIsTTY, writable: true, configurable: true });
      Object.defineProperty(process.stdin, "isTTY", { value: origInTTY, writable: true, configurable: true });
    });

    it("--force with critical findings and piped stdin never prompts and never installs", async () => {
      vi.resetModules();

      const mockConfirm = vi.fn(() => Promise.resolve(true));
      const installSkill = vi.fn();
      vi.doMock("@clack/prompts", () => ({ confirm: mockConfirm, isCancel: vi.fn(() => false) }));
      vi.doMock("./scanner.js", () => ({
        scanSkillContent: vi.fn(() => [{ level: "critical", category: "injection", detail: "dangerous", line: 1 }]),
      }));
      vi.doMock("./integrity.js", () => ({ updateLockEntry: vi.fn() }));
      vi.doMock("./conflict-check.js", () => ({ checkConflicts: vi.fn(() => []) }));
      vi.doMock("./project-context.js", () => ({
        detectProjectContext: vi.fn(() => ({ type: "unknown", lang: "general", frameworks: [], hasTests: false })),
      }));
      vi.doMock("./fs.js", () => ({
        installSkill,
        getSkillDir: vi.fn((n: string) => `/nonexistent-arcana-test/${n}`),
        getInstallDir: vi.fn(() => "/nonexistent-arcana-test"),
        isSkillInstalled: vi.fn(() => false),
        readSkillMeta: vi.fn(() => null),
      }));

      const origOut = process.stdout.isTTY;
      const origIn = process.stdin.isTTY;
      Object.defineProperty(process.stdout, "isTTY", { value: true, writable: true, configurable: true });
      Object.defineProperty(process.stdin, "isTTY", { value: undefined, writable: true, configurable: true });
      try {
        const mod = await import("./install-core.js");
        const mockProvider = {
          name: "test-provider",
          displayName: "test-provider",
          clearCache: vi.fn(),
          fetch: vi.fn(() => Promise.resolve([{ path: "SKILL.md", content: "---\nname: test\n---\nBody" }])),
          info: vi.fn(() =>
            Promise.resolve({
              name: "test",
              version: "1.0.0",
              description: "Test",
              source: "test",
              tags: [],
              verified: false,
            }),
          ),
          list: vi.fn(() => Promise.resolve([])),
          search: vi.fn(() => Promise.resolve([])),
        };
        const result = await mod.installOneCore("test", mockProvider, { force: true });
        expect(result).toMatchObject({ success: false, blocked: "scan" });
        expect(result.error).toContain("interactive terminal");
        expect(mockConfirm).not.toHaveBeenCalled();
        expect(installSkill).not.toHaveBeenCalled();
      } finally {
        Object.defineProperty(process.stdout, "isTTY", { value: origOut, writable: true, configurable: true });
        Object.defineProperty(process.stdin, "isTTY", { value: origIn, writable: true, configurable: true });
      }
    });

    it("proceeds with --force on critical findings when user confirms", async () => {
      vi.resetModules();

      const mockConfirm = vi.fn(() => Promise.resolve(true));
      vi.doMock("@clack/prompts", () => ({
        confirm: mockConfirm,
        isCancel: vi.fn(() => false),
      }));
      vi.doMock("./scanner.js", () => ({
        scanSkillContent: vi.fn(() => [{ level: "critical", category: "injection", detail: "dangerous", line: 1 }]),
      }));
      vi.doMock("./integrity.js", () => ({ updateLockEntry: vi.fn() }));
      vi.doMock("./conflict-check.js", () => ({ checkConflicts: vi.fn(() => []) }));
      vi.doMock("./project-context.js", () => ({
        detectProjectContext: vi.fn(() => ({ type: "unknown", lang: "general", frameworks: [], hasTests: false })),
      }));
      vi.doMock("./fs.js", () => ({
        installSkill: vi.fn(),
        getSkillDir: vi.fn((n: string) => `/nonexistent-arcana-test/${n}`),
        getInstallDir: vi.fn(() => "/nonexistent-arcana-test"),
        isSkillInstalled: vi.fn(() => false),
        readSkillMeta: vi.fn(() => null),
      }));

      const origIsTTY = process.stdout.isTTY;
      const origInTTY = process.stdin.isTTY;
      Object.defineProperty(process.stdout, "isTTY", { value: true, writable: true, configurable: true });
      Object.defineProperty(process.stdin, "isTTY", { value: true, writable: true, configurable: true });

      const mod = await import("./install-core.js");
      const mockProvider = {
        name: "test-provider",
        displayName: "test-provider",
        clearCache: vi.fn(),
        fetch: vi.fn(() => Promise.resolve([{ path: "SKILL.md", content: "---\nname: test\n---\nBody" }])),
        info: vi.fn(() =>
          Promise.resolve({
            name: "test",
            version: "1.0.0",
            description: "Test",
            source: "test",
            tags: [],
            verified: false,
          }),
        ),
        list: vi.fn(() => Promise.resolve([])),
        search: vi.fn(() => Promise.resolve([])),
      };

      const result = await mod.installOneCore("test", mockProvider, { force: true });
      expect(result.success).toBe(true);
      expect(mockConfirm).toHaveBeenCalled();

      Object.defineProperty(process.stdout, "isTTY", { value: origIsTTY, writable: true, configurable: true });
      Object.defineProperty(process.stdin, "isTTY", { value: origInTTY, writable: true, configurable: true });
    });

    it("rejects path traversal skill names", async () => {
      const mockProvider = {
        name: "test-provider",
        displayName: "test-provider",
        clearCache: vi.fn(),
        fetch: vi.fn(() => Promise.resolve([])),
        info: vi.fn(() => Promise.resolve(null)),
        list: vi.fn(() => Promise.resolve([])),
        search: vi.fn(() => Promise.resolve([])),
      };

      const result = await installOneCore("../evil", mockProvider, {});
      expect(result.success).toBe(false);
      expect(result.error).toContain("Invalid skill name");
    });

    it("rejects uppercase skill names", async () => {
      const mockProvider = {
        name: "test-provider",
        displayName: "test-provider",
        clearCache: vi.fn(),
        fetch: vi.fn(() => Promise.resolve([])),
        info: vi.fn(() => Promise.resolve(null)),
        list: vi.fn(() => Promise.resolve([])),
        search: vi.fn(() => Promise.resolve([])),
      };

      const result = await installOneCore("MySkill", mockProvider, {});
      expect(result.success).toBe(false);
      expect(result.error).toContain("Invalid skill name");
    });

    it("rejects skill names longer than 64 chars", async () => {
      const longName = "a".repeat(65);
      const mockProvider = {
        name: "test-provider",
        displayName: "test-provider",
        clearCache: vi.fn(),
        fetch: vi.fn(() => Promise.resolve([])),
        info: vi.fn(() => Promise.resolve(null)),
        list: vi.fn(() => Promise.resolve([])),
        search: vi.fn(() => Promise.resolve([])),
      };

      const result = await installOneCore(longName, mockProvider, {});
      expect(result.success).toBe(false);
      expect(result.error).toContain("Invalid skill name");
    });

    it("accepts valid lowercase hyphenated names", async () => {
      const mockProvider = {
        name: "test-provider",
        displayName: "test-provider",
        clearCache: vi.fn(),
        fetch: vi.fn(() => Promise.resolve([{ path: "SKILL.md", content: "---\nname: test\n---\nBody" }])),
        info: vi.fn(() =>
          Promise.resolve({
            name: "golang-pro",
            version: "1.0.0",
            description: "Test",
            source: "test",
            tags: [],
            verified: false,
          }),
        ),
        list: vi.fn(() => Promise.resolve([])),
        search: vi.fn(() => Promise.resolve([])),
      };

      const result = await installOneCore("golang-pro", mockProvider, {});
      expect(result.success).toBe(true);
    });

    it("conflict detection blocks install when force=false", async () => {
      vi.resetModules();

      vi.doMock("@clack/prompts", () => ({
        confirm: vi.fn(() => Promise.resolve(true)),
        isCancel: vi.fn(() => false),
      }));
      vi.doMock("./scanner.js", () => ({
        scanSkillContent: vi.fn(() => []),
      }));
      vi.doMock("./integrity.js", () => ({ updateLockEntry: vi.fn() }));
      vi.doMock("./conflict-check.js", () => ({
        checkConflicts: vi.fn(() => [{ severity: "block", message: "Conflicts with existing framework skill" }]),
      }));
      vi.doMock("./project-context.js", () => ({
        detectProjectContext: vi.fn(() => ({ type: "unknown", lang: "general", frameworks: [], hasTests: false })),
      }));
      vi.doMock("./fs.js", () => ({
        installSkill: vi.fn(),
        getSkillDir: vi.fn((n: string) => `/nonexistent-arcana-test/${n}`),
        getInstallDir: vi.fn(() => "/nonexistent-arcana-test"),
        isSkillInstalled: vi.fn(() => false),
        readSkillMeta: vi.fn(() => null),
      }));

      const mod = await import("./install-core.js");
      const mockProvider = {
        name: "test-provider",
        displayName: "test-provider",
        clearCache: vi.fn(),
        fetch: vi.fn(() => Promise.resolve([{ path: "SKILL.md", content: "---\nname: test\n---\nBody" }])),
        info: vi.fn(() =>
          Promise.resolve({
            name: "test",
            version: "1.0.0",
            description: "Test",
            source: "test",
            tags: [],
            verified: false,
          }),
        ),
        list: vi.fn(() => Promise.resolve([])),
        search: vi.fn(() => Promise.resolve([])),
      };

      const result = await mod.installOneCore("test", mockProvider, {});
      expect(result.success).toBe(false);
      expect(result.blocked).toBe("conflict");
      expect(result.error).toBe("Blocked by conflict detection");
    });

    it("conflict detection allows install when force=true", async () => {
      vi.resetModules();

      vi.doMock("@clack/prompts", () => ({
        confirm: vi.fn(() => Promise.resolve(true)),
        isCancel: vi.fn(() => false),
      }));
      vi.doMock("./scanner.js", () => ({
        scanSkillContent: vi.fn(() => []),
      }));
      vi.doMock("./integrity.js", () => ({ updateLockEntry: vi.fn() }));
      vi.doMock("./conflict-check.js", () => ({
        checkConflicts: vi.fn(() => [{ severity: "block", message: "Conflicts with existing framework skill" }]),
      }));
      vi.doMock("./project-context.js", () => ({
        detectProjectContext: vi.fn(() => ({ type: "unknown", lang: "general", frameworks: [], hasTests: false })),
      }));
      vi.doMock("./fs.js", () => ({
        installSkill: vi.fn(),
        getSkillDir: vi.fn((n: string) => `/nonexistent-arcana-test/${n}`),
        getInstallDir: vi.fn(() => "/nonexistent-arcana-test"),
        isSkillInstalled: vi.fn(() => false),
        readSkillMeta: vi.fn(() => null),
      }));

      const mod = await import("./install-core.js");
      const mockProvider = {
        name: "test-provider",
        displayName: "test-provider",
        clearCache: vi.fn(),
        fetch: vi.fn(() => Promise.resolve([{ path: "SKILL.md", content: "---\nname: test\n---\nBody" }])),
        info: vi.fn(() =>
          Promise.resolve({
            name: "test",
            version: "1.0.0",
            description: "Test",
            source: "test",
            tags: [],
            verified: false,
          }),
        ),
        list: vi.fn(() => Promise.resolve([])),
        search: vi.fn(() => Promise.resolve([])),
      };

      const result = await mod.installOneCore("test", mockProvider, { force: true });
      expect(result.success).toBe(true);
      expect(result.conflictWarnings).toBeDefined();
    });
  });
});
