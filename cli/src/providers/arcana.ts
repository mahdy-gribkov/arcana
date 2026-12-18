import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Provider } from "./base.js";
import { CLI_VERSION, OFFICIAL_REPO_SLUG, SKILL_NAME_REGEX } from "../constants.js";
import { extractFrontmatter, parseFrontmatter, readSkillRelations } from "../utils/frontmatter.js";
import { readSkillFiles } from "../utils/integrity.js";
import { validateSlug } from "../utils/validate.js";
import type { SkillFile, SkillInfo } from "../types.js";

/**
 * The official skills that ship inside this package: <pkg>/skills, which prepack fills from the repo's
 * skills/ folder. A repo checkout has no <pkg>/skills, so the repo's own skills/ folder is used.
 * This file sits at <pkg>/src/providers or <pkg>/dist/providers, so both are fixed depths from here.
 */
export function bundledSkillsDir(): string {
  const packaged = fileURLToPath(new URL("../../skills", import.meta.url));
  return existsSync(packaged) ? packaged : fileURLToPath(new URL("../../../skills", import.meta.url));
}

/**
 * evals/ holds the skill's test cases for claude plugin eval, which agents never read; dot files and
 * __pycache__ are local leftovers (a script test run, Finder) in a repo checkout, never skill content.
 */
function isShippedFile(path: string): boolean {
  const segments = path.split("/");
  return segments[0] !== "evals" && !segments.some((s) => s.startsWith(".") || s === "__pycache__");
}

/** The official provider: reads the skills bundled with this CLI version from disk, never the network. */
export class ArcanaProvider extends Provider {
  readonly name = "arcana";
  readonly displayName = "Arcana (official)";
  private cache: SkillInfo[] | null = null;

  constructor(private readonly dir: string = bundledSkillsDir()) {
    super();
  }

  // Disk reads are synchronous; the executor turns a throw into a rejection, as the Provider contract expects.
  list(): Promise<SkillInfo[]> {
    return new Promise((resolve) => resolve((this.cache ??= this.readCatalog())));
  }

  private readCatalog(): SkillInfo[] {
    if (!existsSync(this.dir)) {
      throw new Error(`The skills bundled with arcana ${CLI_VERSION} are missing from ${this.dir}; reinstall arcana.`);
    }
    const skills: SkillInfo[] = [];
    for (const name of readdirSync(this.dir).sort()) {
      const skillMd = join(this.dir, name, "SKILL.md");
      if (!SKILL_NAME_REGEX.test(name) || !existsSync(skillMd)) continue;
      const fm = extractFrontmatter(readFileSync(skillMd, "utf-8"));
      const parsed = fm && parseFrontmatter(fm.raw);
      // The bundle is ours and check-skills.sh validates it in CI: a skill that fails here is a build bug.
      if (!fm || !parsed || parsed.name !== name) throw new Error(`Bundled skill ${name} has invalid frontmatter`);
      const { tags, companions, conflicts } = readSkillRelations(fm.raw);
      skills.push({
        name,
        description: parsed.description,
        version: CLI_VERSION,
        source: this.name,
        repo: `https://github.com/${OFFICIAL_REPO_SLUG}`,
        tags,
        companions,
        conflicts,
        verified: true,
      });
    }
    return skills;
  }

  fetch(skillName: string): Promise<SkillFile[]> {
    return new Promise((resolve) => resolve(this.readSkill(skillName)));
  }

  private readSkill(skillName: string): SkillFile[] {
    validateSlug(skillName, "skill name");
    const skillDir = join(this.dir, skillName);
    if (!existsSync(join(skillDir, "SKILL.md"))) throw new Error(`Skill "${skillName}" not found in ${this.name}`);
    return readSkillFiles(skillDir).filter((f) => isShippedFile(f.path));
  }

  clearCache(): void {
    this.cache = null;
  }
}
