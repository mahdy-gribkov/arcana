import { describe, it, expect, afterEach } from "vitest";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hashSkillFiles, readSkillFiles } from "./integrity.js";

// Real files: install hashes the fetched files, lock and verify hash what is on disk afterwards.
describe("skill hash round trip", () => {
  let dir: string;
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("hashes an installed skill on disk exactly as install hashed its files", () => {
    dir = mkdtempSync(join(tmpdir(), "arcana-hash-"));
    const fetched = [
      { path: "SKILL.md", content: "---\nname: x\n---\nbody\n" },
      { path: "references/a.md", content: "a\n" },
      { path: "rules/Z.md", content: "z\n" },
    ];
    for (const f of fetched) {
      mkdirSync(join(dir, f.path, ".."), { recursive: true });
      writeFileSync(join(dir, f.path), f.content);
    }
    // Written by install after the lock hash; never part of the skill content.
    writeFileSync(join(dir, ".arcana-meta.json"), '{"version":"1.0.0"}\n');

    const onDisk = readSkillFiles(dir);
    expect(onDisk.map((f) => f.path).sort()).toEqual(["SKILL.md", "references/a.md", "rules/Z.md"]);
    expect(hashSkillFiles(onDisk)).toBe(hashSkillFiles(fetched));
  });
});
