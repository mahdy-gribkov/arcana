import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, lstatSync } from "node:fs";
import { join } from "node:path";
import { atomicWriteSync } from "./atomic.js";
import { isRecord } from "./validate.js";
import { arcanaPath, ensureArcanaDir } from "./paths.js";
import { SKILL_META_FILENAME } from "../constants.js";

export interface LockEntry {
  skill: string;
  version: string;
  hash: string;
  source: string;
  installedAt: string;
}

/** Parse boundary for arcana-lock.json: an entry missing a string field is dropped, never trusted. */
function isLockEntry(value: unknown): value is LockEntry {
  if (!isRecord(value)) return false;
  const fields = new Map(Object.entries(value));
  return ["skill", "version", "hash", "source", "installedAt"].every((k) => typeof fields.get(k) === "string");
}

export function computeHash(content: string): string {
  return createHash("sha256").update(content).digest("hex");
}

/**
 * The one skill content hash: files sorted by path (as install has always sorted them), contents
 * concatenated, SHA-256. Install, lock and verify all hash through here so their results agree.
 */
export function hashSkillFiles(files: Array<{ path: string; content: string }>): string {
  const sorted = [...files].sort((a, b) => a.path.localeCompare(b.path));
  return computeHash(sorted.map((f) => f.content).join(""));
}

/** Every regular file under skillDir except Arcana's own install metadata, with "/" paths. */
export function readSkillFiles(skillDir: string): Array<{ path: string; content: string }> {
  const files: Array<{ path: string; content: string }> = [];
  const queue = [skillDir];
  while (queue.length > 0) {
    const dir = queue.pop()!;
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      const stat = lstatSync(full);
      if (stat.isDirectory()) queue.push(full);
      else if (stat.isFile()) {
        const relPath = full.slice(skillDir.length + 1).replace(/\\/g, "/");
        if (relPath === SKILL_META_FILENAME) continue;
        files.push({ path: relPath, content: readFileSync(full, "utf-8") });
      }
    }
  }
  return files;
}

function getLockfilePath(): string {
  return arcanaPath("arcana-lock.json");
}

export function readLockfile(): LockEntry[] {
  try {
    const raw = readFileSync(getLockfilePath(), "utf-8");
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isLockEntry) : [];
  } catch {
    return [];
  }
}

export function writeLockfile(entries: LockEntry[]): void {
  const lockPath = getLockfilePath();
  ensureArcanaDir();
  atomicWriteSync(lockPath, JSON.stringify(entries, null, 2) + "\n");
}

export function updateLockEntry(
  skill: string,
  version: string,
  source: string,
  files: Array<{ path: string; content: string }>,
): void {
  const hash = hashSkillFiles(files);

  const entries = readLockfile();
  const idx = entries.findIndex((e) => e.skill === skill);
  const entry: LockEntry = {
    skill,
    version,
    hash,
    source,
    installedAt: new Date().toISOString(),
  };

  if (idx >= 0) {
    entries[idx] = entry;
  } else {
    entries.push(entry);
  }

  writeLockfile(entries);
}

export function removeLockEntry(skill: string): void {
  const entries = readLockfile();
  const filtered = entries.filter((e) => e.skill !== skill);
  writeLockfile(filtered);
}

/**
 * "stale": the files match the lock entry only when Arcana's own install metadata is hashed too, which
 * is how older releases built the entry. The skill is unchanged; `arcana lock` rewrites the entry.
 */
export type IntegrityStatus = "ok" | "modified" | "missing" | "stale";

export function verifySkillIntegrity(skillName: string, installDir: string): IntegrityStatus {
  const entries = readLockfile();
  const entry = entries.find((e) => e.skill === skillName);
  if (!entry) return "missing";

  const skillDir = join(installDir, skillName);
  if (!existsSync(skillDir)) return "modified";

  const files = readSkillFiles(skillDir);
  if (hashSkillFiles(files) === entry.hash) return "ok";
  const metaPath = join(skillDir, SKILL_META_FILENAME);
  if (existsSync(metaPath)) {
    const withMeta = [...files, { path: SKILL_META_FILENAME, content: readFileSync(metaPath, "utf-8") }];
    if (hashSkillFiles(withMeta) === entry.hash) return "stale";
  }
  return "modified";
}
