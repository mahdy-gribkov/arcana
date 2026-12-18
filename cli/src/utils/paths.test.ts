import { describe, it, expect, vi, afterEach } from "vitest";
import { join } from "node:path";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";

vi.mock("node:os", async (orig) => ({ ...(await orig<typeof import("node:os")>()), homedir: () => "/home/u" }));

import { arcanaHome, arcanaPath, claudeJsonPath, claudePath, defaultInstallDir, ensureArcanaDir } from "./paths.js";
import { atomicWriteSync } from "./atomic.js";

describe("paths", () => {
  afterEach(() => {
    delete process.env.ARCANA_HOME;
  });

  it("defaults every location under the home directory", () => {
    expect(arcanaHome()).toBe(join("/home/u", ".arcana"));
    expect(arcanaPath("cache", "x.json")).toBe(join("/home/u", ".arcana", "cache", "x.json"));
    expect(defaultInstallDir()).toBe(join("/home/u", ".agents", "skills"));
    expect(claudePath("projects")).toBe(join("/home/u", ".claude", "projects"));
    expect(claudeJsonPath()).toBe(join("/home/u", ".claude.json"));
  });

  it("uses an absolute ARCANA_HOME, read on each call", () => {
    process.env.ARCANA_HOME = "/data/arcana";
    expect(arcanaPath("config.json")).toBe(join("/data/arcana", "config.json"));
  });

  it("ignores a relative ARCANA_HOME", () => {
    process.env.ARCANA_HOME = "rel/dir";
    expect(arcanaHome()).toBe(join("/home/u", ".arcana"));
  });

  it("creates the data directory and subfolders owner-only and tightens an existing home", () => {
    const root = mkdtempSync(join(tmpdir(), "arcana-perm-"));
    try {
      const home = join(root, "home");
      mkdirSync(home);
      chmodSync(home, 0o755);
      process.env.ARCANA_HOME = home;
      const sub = ensureArcanaDir("backups");
      expect(statSync(home).mode & 0o777).toBe(0o700);
      expect(statSync(sub).mode & 0o777).toBe(0o700);
      atomicWriteSync(join(home, "config.json"), "{}");
      expect(statSync(join(home, "config.json")).mode & 0o777).toBe(0o600);
      atomicWriteSync(join(root, "SKILL.md"), "x", 0o644);
      expect(statSync(join(root, "SKILL.md")).mode & 0o777).toBe(0o644);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
