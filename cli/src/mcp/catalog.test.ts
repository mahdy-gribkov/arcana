import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { writeSkill } from "../testing/skill-fixture.js";
import { SKILL_FILE_MAX_BYTES, loadCatalog, readSkillFile, type Catalog, type SkillFileRead } from "./catalog.js";

/** The refusal message, or "" when the read succeeded. */
const refusal = (read: SkillFileRead): string => (read.ok ? "" : read.error);

const REPO_SKILLS = fileURLToPath(new URL("../../../skills", import.meta.url));
describe("bundled catalog", () => {
  it("loads the 22 repository skills with SKILL.md metadata and manifest digests that match the bytes", async () => {
    const catalog = await loadCatalog(REPO_SKILLS);
    expect(catalog.skills.size).toBe(22);
    const go = catalog.skills.get("go-dev")!;
    expect(go.uri).toBe("skill://go-dev/SKILL.md");
    expect(go.tags).toContain("golang");
    expect(go.companions).toEqual(["testing", "security-review"]);
    expect(go.tokens).toBeGreaterThan(1000);
    for (const skill of catalog.skills.values()) {
      for (const file of skill.files) {
        const bytes = readFileSync(join(REPO_SKILLS, skill.name, file.path));
        expect(file.bytes).toBe(bytes.length);
        expect(file.sha256).toBe(createHash("sha256").update(bytes).digest("hex"));
      }
    }
  });

  // A checkout's skills/ holds evals/ (authoring tests) that the npm tarball leaves out; the server
  // must serve the same files either way.
  it("leaves out what the tarball leaves out: evals, Python caches, .pyc and .DS_Store", async () => {
    const catalog = await loadCatalog(REPO_SKILLS);
    const paths = [...catalog.skills.values()].flatMap((s) => s.files.map((f) => f.path));
    expect(paths.length).toBeGreaterThan(100);
    expect(paths.filter((p) => /(^|\/)(evals|__pycache__|\.DS_Store)(\/|$)|\.pyc$/.test(p))).toEqual([]);
  });
});

describe("loadCatalog refuses a bad bundle", () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "arcana-catalog-"));
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("throws on an empty folder", async () => {
    await expect(loadCatalog(root)).rejects.toThrow(/no skills found/);
  });

  it("throws when a skill fails validation", async () => {
    writeSkill(root, "good-skill");
    mkdirSync(join(root, "thin-skill"));
    writeFileSync(join(root, "thin-skill", "SKILL.md"), "---\nname: thin-skill\ndescription: Too short\n---\nbody\n");
    await expect(loadCatalog(root)).rejects.toThrow(/thin-skill: Description too short/);
  });

  it("serves neither evals nor caches of a fixture skill, over the manifest or get_skill_file", async () => {
    writeSkill(root, "good-skill");
    for (const path of ["evals/case/prompt.md", "scripts/__pycache__/x.pyc", "scripts/y.pyc", ".DS_Store"]) {
      mkdirSync(join(root, "good-skill", path, ".."), { recursive: true });
      writeFileSync(join(root, "good-skill", path), "x");
    }
    const catalog = await loadCatalog(root);
    expect(catalog.skills.get("good-skill")!.files.map((f) => f.path)).toEqual(["SKILL.md"]);
    expect(refusal(readSkillFile(catalog, "good-skill", "evals/case/prompt.md"))).toMatch(/is not a file of/);
  });

  it("throws when a skill holds a symlink", async () => {
    writeSkill(root, "good-skill");
    writeFileSync(join(root, "secret.txt"), "secret");
    symlinkSync(join(root, "secret.txt"), join(root, "good-skill", "link.md"));
    await expect(loadCatalog(root)).rejects.toThrow(/Invalid skill bundle|symlink|unsupported/i);
  });
});

describe("readSkillFile", () => {
  let root: string;
  let catalog: Catalog;

  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), "arcana-read-"));
    writeSkill(root, "widget-review", {
      "references/guide.md": "# Guide\n",
      "references/big.md": "x".repeat(SKILL_FILE_MAX_BYTES + 1),
      "assets/logo.bin": Buffer.from([0xff, 0xfe, 0x00, 0x80]),
      "scripts/check.py": "print('ok')\n",
    });
    writeSkill(root, "other-skill");
    writeFileSync(join(root, "outside.md"), "outside");
    catalog = await loadCatalog(root);
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("returns a listed file with its MIME type, size and digest", () => {
    const read = readSkillFile(catalog, "widget-review", "references/guide.md");
    expect(read).toEqual({
      ok: true,
      name: "widget-review",
      path: "references/guide.md",
      mimeType: "text/markdown",
      text: "# Guide\n",
      bytes: 8,
      sha256: createHash("sha256").update("# Guide\n").digest("hex"),
    });
    expect(readSkillFile(catalog, "widget-review", "scripts/check.py")).toMatchObject({ mimeType: "text/x-python" });
  });

  it.each([
    ["../other-skill/SKILL.md", /\.\. segment/],
    ["references/../SKILL.md", /\.\. segment/],
    ["./SKILL.md", /\. or \.\. segment/],
    ["references//guide.md", /empty/],
    ["/etc/passwd", /relative/],
    ["references\\guide.md", /backslash/],
    ["SKILL.md\0.png", /NUL/],
    ["%2e%2e/outside.md", /not a file of widget-review/],
    ["references/missing.md", /not a file of widget-review/],
  ])("refuses %j", (path, message) => {
    const read = readSkillFile(catalog, "widget-review", path);
    expect(read.ok).toBe(false);
    expect(!read.ok && read.error).toMatch(message);
  });

  it("refuses an unknown skill, a file over the cap and a binary file", () => {
    expect(readSkillFile(catalog, "no-such-skill", "SKILL.md")).toEqual({
      ok: false,
      error: 'unknown skill "no-such-skill"',
    });
    expect(refusal(readSkillFile(catalog, "widget-review", "references/big.md"))).toMatch(/over the 262144-byte limit/);
    expect(refusal(readSkillFile(catalog, "widget-review", "assets/logo.bin"))).toMatch(
      /not UTF-8 text; read skill:\/\/widget-review\/assets\/logo\.bin/,
    );
  });

  it("refuses a file swapped for a symlink after start", () => {
    const guide = join(root, "widget-review", "references", "guide.md");
    unlinkSync(guide);
    symlinkSync(join(root, "outside.md"), guide);
    expect(refusal(readSkillFile(catalog, "widget-review", "references/guide.md"))).toMatch(
      /outside the skill folder|cannot be opened/,
    );
  });

  it("refuses a symlink inside the folder that the containment check alone would pass", () => {
    const guide = join(root, "widget-review", "references", "guide.md");
    unlinkSync(guide);
    symlinkSync(join(root, "widget-review", "scripts", "check.py"), guide);
    expect(refusal(readSkillFile(catalog, "widget-review", "references/guide.md"))).toMatch(
      /cannot be opened as a regular file/,
    );
  });

  it("refuses a file whose bytes changed after start, at the same or a different size", () => {
    const guide = join(root, "widget-review", "references", "guide.md");
    writeFileSync(guide, "# Guidx\n");
    expect(refusal(readSkillFile(catalog, "widget-review", "references/guide.md"))).toMatch(
      /changed since the server started/,
    );
    writeFileSync(guide, "# Longer guide\n");
    expect(readSkillFile(catalog, "widget-review", "references/guide.md")).toMatchObject({ ok: false });
    unlinkSync(guide);
    expect(refusal(readSkillFile(catalog, "widget-review", "references/guide.md"))).toMatch(/cannot be opened/);
  });
});
