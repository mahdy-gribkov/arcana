import {
  existsSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  readdirSync,
  rmSync,
  renameSync,
  lstatSync,
  readlinkSync,
} from "node:fs";
import { join, dirname, resolve, sep } from "node:path";
import type { SkillFile, SkillMeta } from "../types.js";
import { loadConfig } from "../utils/config.js";
import { atomicWriteSync } from "./atomic.js";
import { claudePath } from "./paths.js";
import { SKILL_META_FILENAME } from "../constants.js";

export function getInstallDir(): string {
  return loadConfig().installDir;
}

export function getSkillDir(name: string): string {
  return join(getInstallDir(), name);
}

export function getDirSize(dir: string): number {
  let size = 0;
  const queue = [dir];
  while (queue.length > 0) {
    const current = queue.pop()!;
    try {
      for (const entry of readdirSync(current)) {
        const full = join(current, entry);
        try {
          const stat = lstatSync(full);
          if (stat.isSymbolicLink()) continue;
          if (stat.isDirectory()) queue.push(full);
          else size += stat.size;
        } catch {
          /* skip unreadable entries */
        }
      }
    } catch {
      /* skip unreadable dirs */
    }
  }
  return size;
}

/**
 * Write a skill folder in one swap: files and Arcana's install meta go to a temp folder next to the
 * target, the old folder (if any) is renamed aside, the temp folder takes its name, and only then is the
 * old folder deleted. A failure at any step leaves the previous folder in place. The meta is written
 * after the provider's files, so a provider cannot ship its own `.arcana-meta.json`.
 */
export function installSkill(skillName: string, files: SkillFile[], meta: SkillMeta): string {
  const installDir = getInstallDir();
  const skillDir = join(installDir, skillName);
  const tempDir = `${skillDir}.installing.${process.pid}`;
  const asideDir = `${skillDir}.replaced.${process.pid}`;

  // Crash recovery: remove leftovers of a previous failed install by this pid
  for (const leftover of [tempDir, asideDir]) {
    if (existsSync(leftover)) rmSync(leftover, { recursive: true, force: true });
  }

  mkdirSync(tempDir, { recursive: true });

  try {
    for (const file of files) {
      // Reject paths containing .. before resolving
      if (
        file.path.includes("..") ||
        file.path.includes("~") ||
        file.path.startsWith("\\\\") ||
        file.path.startsWith("//")
      ) {
        throw new Error(`Path traversal blocked: ${file.path}`);
      }
      const filePath = resolve(tempDir, file.path);
      // Normalize to lowercase on Windows for case-insensitive comparison
      const normalizedFile = process.platform === "win32" ? filePath.toLowerCase() : filePath;
      const normalizedTemp = process.platform === "win32" ? (tempDir + sep).toLowerCase() : tempDir + sep;
      if (
        !normalizedFile.startsWith(normalizedTemp) &&
        normalizedFile !== (process.platform === "win32" ? tempDir.toLowerCase() : tempDir)
      ) {
        throw new Error(`Path traversal blocked: ${file.path}`);
      }
      const dir = dirname(filePath);
      if (!existsSync(dir)) {
        mkdirSync(dir, { recursive: true });
      }
      writeFileSync(filePath, file.content, { encoding: "utf-8", mode: 0o644 });
    }
    atomicWriteSync(join(tempDir, SKILL_META_FILENAME), JSON.stringify(meta, null, 2) + "\n", 0o644);

    const hadOld = existsSync(skillDir);
    if (hadOld) renameSync(skillDir, asideDir);
    try {
      renameSync(tempDir, skillDir);
    } catch (err) {
      if (hadOld) renameSync(asideDir, skillDir);
      throw err;
    }
    if (hadOld) rmSync(asideDir, { recursive: true, force: true });
  } catch (err) {
    // Clean up temp dir on failure
    try {
      rmSync(tempDir, { recursive: true, force: true });
    } catch {
      /* best-effort: a leftover temp folder is removed by the next install of this skill */
    }
    throw err;
  }

  return skillDir;
}

export function isSkillInstalled(skillName: string): boolean {
  return existsSync(join(getSkillDir(skillName), "SKILL.md"));
}

export function readSkillMeta(skillName: string): SkillMeta | null {
  const metaPath = join(getSkillDir(skillName), SKILL_META_FILENAME);
  if (!existsSync(metaPath)) return null;
  try {
    return JSON.parse(readFileSync(metaPath, "utf-8")) as SkillMeta;
  } catch {
    return null;
  }
}

interface SymlinkInfo {
  name: string;
  fullPath: string;
  /** The link target resolved to an absolute path (a relative target is relative to the link's own folder). */
  target: string;
  /** Following the link reaches nothing. */
  broken: boolean;
  /** The target lies inside Arcana's install dir, so the link points at a skill Arcana manages. */
  intoInstallDir: boolean;
}

/** True when `path` is `dir` or lies under it. */
export function isInside(path: string, dir: string): boolean {
  const root = resolve(dir);
  const target = resolve(path);
  return target === root || target.startsWith(root + sep);
}

/** Every symlink in ~/.claude/skills, with its target resolved the way the OS resolves it. */
export function listSymlinks(): SymlinkInfo[] {
  const symlinkDir = claudePath("skills");
  if (!existsSync(symlinkDir)) return [];

  const installDir = getInstallDir();
  const results: SymlinkInfo[] = [];
  for (const entry of readdirSync(symlinkDir)) {
    const fullPath = join(symlinkDir, entry);
    try {
      const stat = lstatSync(fullPath);
      if (stat.isSymbolicLink()) {
        const target = resolve(symlinkDir, readlinkSync(fullPath));
        results.push({
          name: entry,
          fullPath,
          target,
          broken: !existsSync(fullPath),
          intoInstallDir: isInside(target, installDir),
        });
      }
    } catch {
      /* skip unreadable */
    }
  }
  return results;
}

/**
 * The symlinks clean and doctor --fix may delete: broken, and pointing into Arcana's install dir (a skill
 * Arcana installed and then removed). Arcana creates no symlinks, so any other link belongs to the user or
 * another tool and is only reported.
 */
export function removableSymlinks(): SymlinkInfo[] {
  return listSymlinks().filter((s) => s.broken && s.intoInstallDir);
}
