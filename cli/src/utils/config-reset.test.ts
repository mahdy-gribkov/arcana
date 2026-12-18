import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { parseJson } from "../testing/json.js";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
  existsSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

describe("resetConfigToDefaults (doctor --fix on an invalid config)", () => {
  let home: string;

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), "arcana-config-reset-"));
    vi.stubEnv("ARCANA_HOME", home);
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(home, { recursive: true, force: true });
  });

  it("keeps the broken file as config.json.bak and writes the full defaults, owner-only", async () => {
    mkdirSync(home, { recursive: true });
    writeFileSync(join(home, "config.json"), "{ not json");

    const { resetConfigToDefaults, loadConfig } = await import("./config.js");
    expect(resetConfigToDefaults()).toBe(join(home, "config.json.bak"));

    expect(readFileSync(join(home, "config.json.bak"), "utf-8")).toBe("{ not json");
    const written = parseJson(readFileSync(join(home, "config.json"), "utf-8"));
    expect(written.providers.map((p: { name: string }) => p.name)).toEqual(["arcana", "anthropics"]);
    expect(statSync(join(home, "config.json")).mode & 0o777).toBe(0o600);
    expect(loadConfig().providers).toHaveLength(2);
    expect(readdirSync(home).filter((f) => f.endsWith(".tmp"))).toEqual([]);
  });

  it.skipIf(process.platform === "win32")("makes the backup owner-only even when the old file was 0644", async () => {
    mkdirSync(home, { recursive: true });
    writeFileSync(join(home, "config.json"), "{}", { mode: 0o644 });

    const { resetConfigToDefaults } = await import("./config.js");
    const backup = resetConfigToDefaults();
    expect(backup).toBe(join(home, "config.json.bak"));
    expect(statSync(join(home, "config.json.bak")).mode & 0o777).toBe(0o600);
  });

  it("with no file, writes defaults and reports no backup", async () => {
    const { resetConfigToDefaults } = await import("./config.js");
    expect(resetConfigToDefaults()).toBeNull();
    expect(existsSync(join(home, "config.json"))).toBe(true);
  });
});
