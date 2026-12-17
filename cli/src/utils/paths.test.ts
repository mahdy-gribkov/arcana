import { describe, it, expect, vi, afterEach } from "vitest";
import { join } from "node:path";

vi.mock("node:os", () => ({ homedir: () => "/home/u" }));

import { arcanaHome, arcanaPath, claudeJsonPath, claudePath, defaultInstallDir } from "./paths.js";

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
});
