import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { existsSync, mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const state = vi.hoisted(() => ({ dir: "" }));
vi.mock("./fs.js", () => ({
  getInstallDir: () => state.dir,
  readSkillMeta: (name: string) =>
    existsSync(join(state.dir, name, ".arcana-meta.json")) ? { version: "1.0.0" } : null,
}));

import {
  listInstalledSkills,
  listSkillDirs,
  partitionInstalled,
  readSkillContent,
  skillTokenEstimate,
} from "./installed.js";

describe("installed skills", () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "arcana-installed-"));
    state.dir = join(root, "skills");
    mkdirSync(state.dir);
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("partitions installed skills by Arcana's meta: managed ones carry it, foreign ones do not", () => {
    for (const d of ["ts-dev", "paradev-10x", "go-dev"]) mkdirSync(join(state.dir, d));
    writeFileSync(join(state.dir, "ts-dev", ".arcana-meta.json"), "{}");
    writeFileSync(join(state.dir, "go-dev", ".arcana-meta.json"), "{}");
    expect(partitionInstalled()).toEqual({ managed: ["go-dev", "ts-dev"], foreign: ["paradev-10x"] });
  });

  it("lists valid skill folders only, sorted, following symlinks", () => {
    for (const d of ["zeta", "alpha", "Bad_Name", "x;touch pwned", "beta.installing.42", ".hidden"]) {
      mkdirSync(join(state.dir, d));
    }
    mkdirSync(join(root, "linked"));
    symlinkSync(join(root, "linked"), join(state.dir, "linked"));
    writeFileSync(join(state.dir, "_index.md"), "x");
    expect(listInstalledSkills()).toEqual(["alpha", "linked", "zeta"]);
    // The generic lister keeps every non-dot folder, so validate and audit can report bad names.
    expect(listSkillDirs(state.dir)).toEqual([
      "Bad_Name",
      "alpha",
      "beta.installing.42",
      "linked",
      "x;touch pwned",
      "zeta",
    ]);
  });

  it("returns [] for a missing directory", () => {
    expect(listSkillDirs(join(root, "nope"))).toEqual([]);
  });

  it("reads SKILL.md, references and rules with the UTF-8 byte size", () => {
    const dir = join(state.dir, "go-dev");
    mkdirSync(join(dir, "references"), { recursive: true });
    mkdirSync(join(dir, "rules"));
    mkdirSync(join(dir, "references", "nested"));
    writeFileSync(join(dir, "SKILL.md"), "# Go é");
    writeFileSync(join(dir, "references", "b.md"), "B");
    writeFileSync(join(dir, "references", "a.md"), "A");
    writeFileSync(join(dir, "rules", "r.md"), "R");
    const result = readSkillContent("go-dev");
    expect(result?.files).toBe(4);
    expect(result?.content.indexOf("Reference: a.md")).toBeLessThan(result?.content.indexOf("Reference: b.md") ?? 0);
    expect(result?.content).toContain("## Rule: r.md");
    expect(result?.bytes).toBe(Buffer.byteLength(result?.content ?? "", "utf-8"));
  });

  it("refuses names that are not skill names and skills without SKILL.md", () => {
    mkdirSync(join(root, "outside"));
    writeFileSync(join(root, "outside", "SKILL.md"), "secret");
    expect(readSkillContent("../outside")).toBeNull();
    mkdirSync(join(state.dir, "empty"));
    expect(readSkillContent("empty")).toBeNull();
  });

  it("sizes a skill from the text an agent loads", () => {
    mkdirSync(join(state.dir, "go-dev"));
    writeFileSync(join(state.dir, "go-dev", "SKILL.md"), "x".repeat(4096));
    expect(skillTokenEstimate("go-dev")).toEqual({ tokens: 1024, kb: 4 });
    expect(skillTokenEstimate("missing")).toEqual({ tokens: 0, kb: 0 });
  });
});
