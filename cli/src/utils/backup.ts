import { existsSync, mkdirSync, cpSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { getSkillDir } from "./fs.js";
import { arcanaPath } from "./paths.js";

const MAX_BACKUPS_PER_SKILL = 10;

export function getBackupDir(): string {
  return arcanaPath("backups");
}

export function backupSkill(skillName: string): string | null {
  const skillDir = getSkillDir(skillName);
  if (!existsSync(skillDir)) return null;

  mkdirSync(getBackupDir(), { recursive: true });

  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const dest = join(getBackupDir(), `${skillName}_${timestamp}`);
  cpSync(skillDir, dest, { recursive: true });

  pruneOldBackups(skillName);
  return dest;
}

export function pruneOldBackups(skillName: string): void {
  if (!existsSync(getBackupDir())) return;

  const prefix = `${skillName}_`;
  const entries = readdirSync(getBackupDir())
    .filter((d) => d.startsWith(prefix))
    .sort();

  while (entries.length > MAX_BACKUPS_PER_SKILL) {
    const oldest = entries.shift()!;
    rmSync(join(getBackupDir(), oldest), { recursive: true, force: true });
  }
}
