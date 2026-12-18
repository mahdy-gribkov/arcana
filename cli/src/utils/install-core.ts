import type { Provider } from "../providers/base.js";
import type { SkillFile, SkillInfo } from "../types.js";
import { existsSync } from "node:fs";
import { getInstallDir, getSkillDir, installSkill, isSkillInstalled, readSkillMeta } from "./fs.js";
import { scanSkillContent } from "./scanner.js";
import { hashSkillFiles, updateLockEntry } from "./integrity.js";
import { backupSkill } from "./backup.js";
import { checkConflicts } from "./conflict-check.js";
import { detectProjectContext } from "./project-context.js";
import { LARGE_SKILL_KB_THRESHOLD, SKILL_NAME_REGEX } from "../constants.js";
import { estimateTokens } from "./tokens.js";
import { confirm, isInteractive } from "./prompt.js";

/** Why the pipeline refused a skill. Each is a stop before anything is written. */
type InstallBlock = "scan" | "conflict" | "unmanaged" | "hash";

export interface InstallOneResult {
  success: boolean;
  skillName: string;
  files?: SkillFile[];
  sizeKB?: number;
  error?: string;
  blocked?: InstallBlock;
  conflictWarnings?: string[];
  /** Where the previous folder was copied before it was replaced. */
  backupPath?: string;
  version?: string;
}

export interface InstallOneOpts {
  /** Accept a conflict block, a CRITICAL finding (after a terminal confirmation) and a folder Arcana did not install. */
  force?: boolean;
  /** Skip conflict detection. */
  noCheck?: boolean;
  /** Provider metadata the caller already holds (update reads the provider's list); saves an info() call. */
  remote?: SkillInfo | null;
  /** The SHA-256 the fetched files must hash to (import checks the lockfile's pin). */
  expectedHash?: string;
}

/** A file an agent runs rather than reads: its findings count at least as high. */
const SCRIPT_FILE = /(?:^|\/)scripts\/|\.(?:sh|bash|zsh|py|js|mjs|cjs|ts|ps1|rb|pl)$/;

/**
 * Scan every fetched file for security threats: SKILL.md, the references it tells the agent to read and the
 * scripts it tells the agent to run. A medium finding in a script counts as high. Returns proceed: false on a
 * CRITICAL finding unless force.
 */
export function preInstallScan(
  _skillName: string,
  files: SkillFile[],
  force?: boolean,
): { proceed: boolean; critical: string[]; high: string[] } {
  const critical: string[] = [];
  const high: string[] = [];
  for (const file of files) {
    const script = SCRIPT_FILE.test(file.path);
    for (const i of scanSkillContent(file.content)) {
      const finding = `${file.path}:${i.line} ${i.category}: ${i.detail}`;
      if (i.level === "critical") critical.push(finding);
      else if (i.level === "high" || script) high.push(finding);
    }
  }
  // When force is true with critical findings, proceed but return the findings so the caller can ask
  return { proceed: critical.length === 0 || Boolean(force), critical, high };
}

/** Check for conflicts with existing project context. Returns warnings/blocks. */
export function preInstallConflictCheck(
  skillName: string,
  remote: SkillInfo | null,
  files: SkillFile[],
  force?: boolean,
): { proceed: boolean; blocks: string[]; warnings: string[] } {
  const context = detectProjectContext(process.cwd());
  const skillMd = files.find((f) => f.path.endsWith("SKILL.md"));
  const warnings = checkConflicts(skillName, remote, skillMd?.content ?? null, context);
  const blocks = warnings.filter((w) => w.severity === "block").map((w) => w.message);
  const warns = warnings.filter((w) => w.severity === "warn").map((w) => w.message);

  if (blocks.length > 0 && !force) {
    return { proceed: false, blocks, warnings: warns };
  }
  return { proceed: true, blocks, warnings: warns };
}

/**
 * The one install pipeline. install, update, import and both menus run every skill through it:
 * name check -> ownership (a folder without Arcana's meta is replaced only with force) -> fetch ->
 * lock pin check -> security scan -> conflict check -> backup of the old folder -> atomic swap of the new
 * folder with its meta -> lock entry -> active curation refresh. Nothing is written before the swap.
 */
export async function installOneCore(
  skillName: string,
  provider: Provider,
  opts: InstallOneOpts,
): Promise<InstallOneResult> {
  if (!SKILL_NAME_REGEX.test(skillName)) {
    return {
      success: false,
      skillName,
      error: `Invalid skill name "${skillName}". Must match: lowercase alphanumeric with hyphens, 1-64 chars.`,
    };
  }

  const existing = existsSync(getSkillDir(skillName));
  const previous = existing ? readSkillMeta(skillName) : null;
  if (existing && !previous && !opts.force) {
    return {
      success: false,
      skillName,
      blocked: "unmanaged",
      error: `${skillName} exists in ${getInstallDir()} but Arcana did not install it; --force replaces it (a backup is kept)`,
    };
  }

  const files = await provider.fetch(skillName);

  if (opts.expectedHash !== undefined && hashSkillFiles(files) !== opts.expectedHash) {
    return {
      success: false,
      skillName,
      blocked: "hash",
      error: `${provider.name} serves different content than the lockfile pins (the skill changed since the lock was written)`,
    };
  }

  // Security scan
  const scan = preInstallScan(skillName, files, opts.force);
  if (!scan.proceed) {
    return { success: false, skillName, blocked: "scan", error: "Blocked by security scan" };
  }

  // When --force bypasses critical findings, a person must confirm at a terminal. Without one (piped stdin
  // or stdout) the skill is not installed: --force alone never accepts a critical finding.
  if (opts.force && scan.critical.length > 0) {
    if (!isInteractive()) {
      return {
        success: false,
        skillName,
        blocked: "scan",
        error: "CRITICAL findings need confirmation at an interactive terminal; not installed",
      };
    }
    const confirmed = await confirm(`${skillName} has ${scan.critical.length} CRITICAL finding(s). Install anyway?`, {
      initialValue: false,
      hint: "run the install in an interactive terminal",
    });
    if (!confirmed) {
      return { success: false, skillName, blocked: "scan", error: "User declined forced install" };
    }
  }

  const remote = opts.remote !== undefined ? opts.remote : await provider.info(skillName);

  // Conflict detection
  let conflictWarnings: string[] = [];
  if (!opts.noCheck) {
    const conflict = preInstallConflictCheck(skillName, remote, files, opts.force);
    conflictWarnings = conflict.warnings;
    if (!conflict.proceed) {
      return { success: false, skillName, blocked: "conflict", error: "Blocked by conflict detection" };
    }
  }

  const backupPath = existing ? (backupSkill(skillName) ?? undefined) : undefined;

  // Provider metadata wins; a field the provider omits keeps its value from the same provider's last install.
  const kept = previous?.source === provider.name ? previous : null;
  const version = remote?.version ?? "0.0.0";
  const sizeBytes = files.reduce((s, f) => s + f.content.length, 0);
  installSkill(skillName, files, {
    version,
    installedAt: new Date().toISOString(),
    source: provider.name,
    description: remote?.description ?? kept?.description,
    tags: remote?.tags ?? kept?.tags,
    conflicts: remote?.conflicts ?? kept?.conflicts,
    companions: remote?.companions ?? kept?.companions,
    fileCount: files.length,
    sizeBytes,
  });
  updateLockEntry(skillName, version, provider.name, files);

  // Refresh this project's active curation
  try {
    const { regenerateActive } = await import("../commands/curate.js");
    regenerateActive();
  } catch {
    /* non-critical, active curation is best-effort */
  }

  const sizeKB = sizeBytes / 1024;
  return { success: true, skillName, files, sizeKB, conflictWarnings, backupPath, version };
}

/** Compute size warning message if skill exceeds threshold. */
export function sizeWarning(sizeKB: number): string | null {
  if (sizeKB <= LARGE_SKILL_KB_THRESHOLD) return null;
  return `Large skill (${sizeKB.toFixed(0)} KB, ~${estimateTokens(sizeKB * 1024)} tokens). May use significant context.`;
}

/** Check if a skill can be installed (not already present or force mode). */
export function canInstall(skillName: string, force?: boolean): { proceed: boolean; reason?: string } {
  if (!isSkillInstalled(skillName)) return { proceed: true };
  if (force) return { proceed: true };
  return { proceed: false, reason: `${skillName} is already installed. Use --force to reinstall.` };
}

/** Read existing meta to detect provider change on reinstall. */
export function detectProviderChange(skillName: string, newProvider: string): string | null {
  const meta = readSkillMeta(skillName);
  if (meta?.source && meta.source !== newProvider) {
    return `Overwriting ${skillName} (was from ${meta.source}, now from ${newProvider})`;
  }
  return null;
}
