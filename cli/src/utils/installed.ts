import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { SKILL_NAME_REGEX } from "../constants.js";
import { getInstallDir, readSkillMeta } from "./fs.js";
import { estimateTokens } from "./tokens.js";

/** The one module that enumerates skill folders and reads an installed skill's text. */

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/** Every directory directly under baseDir (symlinks followed, dot-folders skipped), sorted. Missing baseDir gives []. */
export function listSkillDirs(baseDir: string): string[] {
  let entries: string[];
  try {
    entries = readdirSync(baseDir);
  } catch {
    return [];
  }
  return entries.filter((d) => !d.startsWith(".") && isDirectory(join(baseDir, d))).sort();
}

/**
 * The one list of installed skills: folders in the install dir whose name is a valid skill name.
 * Temp folders (`x.installing.<pid>`) and names a shell could misread are never treated as skills.
 */
export function listInstalledSkills(): string[] {
  return listSkillDirs(getInstallDir()).filter((d) => SKILL_NAME_REGEX.test(d));
}

/**
 * The installed skills split by owner: `managed` folders carry Arcana's `.arcana-meta.json` (Arcana installed them),
 * `foreign` ones were put in the install dir by another tool. Counts, health checks and uninstall guards use this.
 */
export function partitionInstalled(): { managed: string[]; foreign: string[] } {
  const managed: string[] = [];
  const foreign: string[] = [];
  for (const name of listInstalledSkills()) (readSkillMeta(name) ? managed : foreign).push(name);
  return { managed, foreign };
}

/** Read the files in skillDir/sub (sorted, files only) as headed sections. */
function readSection(skillDir: string, sub: string, heading: string): string[] {
  const dir = join(skillDir, sub);
  let names: string[];
  try {
    names = readdirSync(dir).sort();
  } catch {
    return [];
  }
  const parts: string[] = [];
  for (const name of names) {
    const path = join(dir, name);
    try {
      if (!statSync(path).isFile()) continue;
      parts.push(`\n---\n\n## ${heading}: ${name}\n\n${readFileSync(path, "utf-8")}`);
    } catch {
      /* unreadable file: left out of the loaded text, the file count shows what was read */
    }
  }
  return parts;
}

/**
 * Full text of an installed skill (SKILL.md, then references/ and rules/), with its UTF-8 size.
 * Returns null for an invalid name (no path outside the install dir) or a skill without SKILL.md.
 */
export function readSkillContent(skillName: string): { content: string; files: number; bytes: number } | null {
  if (!SKILL_NAME_REGEX.test(skillName)) return null;
  const skillDir = join(getInstallDir(), skillName);
  const skillMd = join(skillDir, "SKILL.md");
  if (!existsSync(skillMd)) return null;
  const parts = [
    readFileSync(skillMd, "utf-8"),
    ...readSection(skillDir, "references", "Reference"),
    ...readSection(skillDir, "rules", "Rule"),
  ];
  const content = parts.join("\n");
  return { content, files: parts.length, bytes: Buffer.byteLength(content, "utf-8") };
}

/** Tokens and KB of the text an agent loads for an installed skill (SKILL.md, references, rules). */
export function skillTokenEstimate(skillName: string): { tokens: number; kb: number } {
  const bytes = readSkillContent(skillName)?.bytes ?? 0;
  return { tokens: estimateTokens(bytes), kb: Math.round(bytes / 1024) };
}
