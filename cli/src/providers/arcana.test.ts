import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { ArcanaProvider } from "./arcana.js";
import { bundledSkillsDir } from "../utils/bundle.js";
import { CLI_VERSION } from "../constants.js";

const REPO_SKILLS = fileURLToPath(new URL("../../../skills", import.meta.url));

function skillMd(name: string, extra = ""): string {
  return `---\nname: ${name}\ndescription: Does ${name} things for a test fixture.\n${extra}---\n\n# ${name}\n`;
}

describe("ArcanaProvider (official skills bundled with the CLI, read from disk)", () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "arcana-bundle-"));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  function addSkill(name: string, files: Record<string, string>): void {
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(join(dir, name, path, ".."), { recursive: true });
      writeFileSync(join(dir, name, path), content);
    }
  }

  // From <pkg>/dist/utils (or src/utils): <pkg>/skills when prepack filled it, else the checkout's skills/.
  // A fixture layout, so a cli/skills that `npm pack` left behind cannot change the answer.
  it("resolves to <pkg>/skills when present, else to the repo's skills/ folder", () => {
    const moduleUrl = pathToFileURL(join(dir, "repo", "cli", "dist", "utils", "bundle.js")).href;
    expect(bundledSkillsDir(moduleUrl)).toBe(join(dir, "repo", "skills"));
    mkdirSync(join(dir, "repo", "cli", "skills"), { recursive: true });
    expect(bundledSkillsDir(moduleUrl)).toBe(join(dir, "repo", "cli", "skills"));
  });

  it("lists every bundled skill of the repo with this CLI's version, author, relations and verified", async () => {
    const skills = await new ArcanaProvider(REPO_SKILLS).list();
    const folders = readdirSync(REPO_SKILLS, { withFileTypes: true }).filter((d) => d.isDirectory());
    expect(skills.map((s) => s.name)).toEqual(folders.map((d) => d.name).sort());
    const tsDev = skills.find((s) => s.name === "ts-dev")!;
    expect(tsDev).toMatchObject({
      version: CLI_VERSION,
      source: "arcana",
      author: "Mahdy Lorens Gribkov",
      verified: true,
    });
    expect(tsDev.tags).toContain("typescript");
    expect(tsDev.companions).toContain("testing");
  });

  it("reads name, description and metadata relations from SKILL.md, skipping non-skill folders", async () => {
    addSkill("alpha", { "SKILL.md": skillMd("alpha", "metadata:\n  tags: go api\n  conflicts: beta\n") });
    addSkill("not-a-skill", { "README.md": "x" });
    addSkill("Bad_Name", { "SKILL.md": skillMd("Bad_Name") });
    const provider = new ArcanaProvider(dir);
    const [alpha, ...rest] = await provider.list();
    expect(rest).toEqual([]);
    expect(alpha).toMatchObject({
      name: "alpha",
      description: "Does alpha things for a test fixture.",
      tags: ["go", "api"],
      conflicts: ["beta"],
      companions: [],
    });
    expect(await provider.info("alpha")).toEqual(alpha);
    expect(await provider.search("alph")).toEqual([alpha]);
  });

  it("refuses a skill whose frontmatter names another skill (a build bug)", async () => {
    addSkill("alpha", { "SKILL.md": skillMd("beta") });
    await expect(new ArcanaProvider(dir).list()).rejects.toThrow("Bundled skill alpha has invalid frontmatter");
  });

  it("says to reinstall when the bundle is missing", async () => {
    await expect(new ArcanaProvider(join(dir, "gone")).list()).rejects.toThrow("reinstall arcana");
  });

  it("fetches the skill's files without evals, dot files or __pycache__", async () => {
    addSkill("alpha", {
      "SKILL.md": skillMd("alpha"),
      "references/a.md": "ref",
      "scripts/run.py": "print(1)",
      "scripts/__pycache__/run.cpython-313.pyc": "junk",
      "evals/case/prompt.md": "eval",
      ".DS_Store": "junk",
    });
    const files = await new ArcanaProvider(dir).fetch("alpha");
    expect(files.map((f) => f.path).sort()).toEqual(["SKILL.md", "references/a.md", "scripts/run.py"]);
  });

  it("rejects an unknown skill and a name that is not a slug", async () => {
    const provider = new ArcanaProvider(dir);
    await expect(provider.fetch("nope")).rejects.toThrow('Skill "nope" not found in arcana');
    await expect(provider.fetch("../etc")).rejects.toThrow();
  });

  it("clearCache rereads the folder", async () => {
    const provider = new ArcanaProvider(dir);
    expect(await provider.list()).toEqual([]);
    addSkill("alpha", { "SKILL.md": skillMd("alpha") });
    expect(await provider.list()).toEqual([]);
    provider.clearCache();
    expect((await provider.list()).map((s) => s.name)).toEqual(["alpha"]);
  });
});
