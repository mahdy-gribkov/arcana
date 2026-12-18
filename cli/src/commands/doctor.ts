import {
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
  openSync,
  readSync,
  closeSync,
  mkdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { ui, banner, suggest } from "../utils/ui.js";
import { getInstallDir, getDirSize, listSymlinks, isOrphanedProject } from "../utils/fs.js";
import { listInstalledSkills, readSkillContent } from "../utils/installed.js";
import type { DoctorCheck } from "../types.js";
import { arcanaHome, claudePath } from "../utils/paths.js";
import { configPath } from "../utils/config.js";
import { estimateTokens } from "../utils/tokens.js";
import { LARGE_SKILL_KB_THRESHOLD, CLAUDE_AUXILIARY_DIRS, SKILL_NAME_REGEX } from "../constants.js";

/** A fix that is an arcana command: `fix` is the text shown, `fixArgs` the argv the interactive menu runs. */
function arcanaFix(...args: string[]): Pick<DoctorCheck, "fix" | "fixArgs"> {
  return { fix: `Run: arcana ${args.join(" ")}`, fixArgs: args };
}

/** Auto-fix a doctor check. Returns true if fixed. */
function autoFix(check: DoctorCheck): boolean {
  try {
    switch (check.name) {
      case "Skills directory": {
        const dir = getInstallDir();
        if (!existsSync(dir)) {
          mkdirSync(dir, { recursive: true });
          return true;
        }
        return false;
      }
      case "Symlinks": {
        const broken = listSymlinks().filter((s) => s.broken);
        for (const s of broken) {
          try {
            rmSync(s.fullPath);
          } catch {
            /* skip */
          }
        }
        return broken.length > 0;
      }
      case "Arcana config": {
        const configFile = configPath();
        const dir = arcanaHome();
        if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
        writeFileSync(configFile, JSON.stringify({ defaultProvider: "arcana", providers: [] }, null, 2));
        return true;
      }
      default:
        return false;
    }
  } catch {
    return false;
  }
}

function checkNodeVersion(): DoctorCheck {
  const major = parseInt(process.version.slice(1));
  if (major >= 18) {
    return { name: "Node.js", status: "pass", message: `${process.version}` };
  }
  return {
    name: "Node.js",
    status: "fail",
    message: `${process.version} (need 18+)`,
    fix: "Install Node.js 18 or later",
  };
}

function checkInstallDir(): DoctorCheck {
  const dir = getInstallDir();
  if (!existsSync(dir)) {
    return {
      name: "Skills directory",
      status: "warn",
      message: "~/.agents/skills/ not found",
      ...arcanaFix("install", "--all"),
    };
  }
  const skills = listInstalledSkills();
  return { name: "Skills directory", status: "pass", message: `${skills.length} skills installed` };
}

function checkBrokenSymlinks(): DoctorCheck {
  const symlinks = listSymlinks();
  if (symlinks.length === 0) {
    return { name: "Symlinks", status: "pass", message: "No symlink directory" };
  }
  const broken = symlinks.filter((s) => s.broken).length;
  if (broken > 0) {
    return {
      name: "Symlinks",
      status: "warn",
      message: `${broken}/${symlinks.length} broken symlinks`,
      ...arcanaFix("clean", "--yes"),
    };
  }
  return { name: "Symlinks", status: "pass", message: `${symlinks.length} symlinks ok` };
}

/** A git config value, or "" when unset (`git config --get` exits 1 for an unset key). */
function gitConfigValue(key: string): string {
  const result = spawnSync("git", ["config", "--get", key], { encoding: "utf-8" });
  return result.status === 0 ? result.stdout.trim() : "";
}

function checkGitConfig(): DoctorCheck {
  const version = spawnSync("git", ["--version"], { encoding: "utf-8" });
  if (version.error || version.status !== 0) {
    return {
      name: "Git config",
      status: "warn",
      message: "Git not found",
      fix: "Install Git from https://git-scm.com",
    };
  }
  const name = gitConfigValue("user.name");
  const email = gitConfigValue("user.email");
  if (!name || !email) {
    const missing = [name ? "" : "user.name", email ? "" : "user.email"].filter(Boolean);
    return {
      name: "Git config",
      status: "warn",
      message: `Git identity not set: ${missing.join(", ")}`,
      fix: `Set it yourself: ${missing.map((k) => `git config --global ${k} "<your ${k.slice(5)}>"`).join(" && ")}`,
    };
  }
  return { name: "Git config", status: "pass", message: `${name} <${email}>` };
}

function checkArcanaConfig(): DoctorCheck {
  const configFile = configPath();
  if (!existsSync(configFile)) {
    return { name: "Arcana config", status: "pass", message: "Using defaults" };
  }
  try {
    JSON.parse(readFileSync(configFile, "utf-8"));
    return { name: "Arcana config", status: "pass", message: "Valid config" };
  } catch {
    return { name: "Arcana config", status: "fail", message: "Invalid JSON", ...arcanaFix("config", "reset") };
  }
}

const DISK_USAGE_THRESHOLD_MB = 500;

function checkDiskUsage(): DoctorCheck {
  const projectsDir = claudePath("projects");
  if (!existsSync(projectsDir)) {
    return { name: "Disk usage", status: "pass", message: "No Claude project data" };
  }

  let totalSize = 0;
  let dirCount = 0;
  try {
    for (const entry of readdirSync(projectsDir)) {
      const full = join(projectsDir, entry);
      if (statSync(full).isDirectory()) {
        dirCount++;
        totalSize += getDirSize(full);
      }
    }
  } catch {
    /* skip */
  }

  const mb = (totalSize / (1024 * 1024)).toFixed(1);
  if (totalSize > DISK_USAGE_THRESHOLD_MB * 1024 * 1024) {
    return {
      name: "Disk usage",
      status: "warn",
      message: `${mb} MB across ${dirCount} projects (threshold: ${DISK_USAGE_THRESHOLD_MB} MB). Preview: arcana clean --claude-data`,
    };
  }
  return { name: "Disk usage", status: "pass", message: `${mb} MB across ${dirCount} projects` };
}

function checkSkillValidity(): DoctorCheck {
  const dir = getInstallDir();
  if (!existsSync(dir)) {
    return { name: "Skill health", status: "pass", message: "No skills to check" };
  }

  let total = 0;
  const missingMd: string[] = [];
  const badFrontmatter: string[] = [];

  for (const entry of readdirSync(dir)) {
    const skillDir = join(dir, entry);
    if (!statSync(skillDir).isDirectory()) continue;
    total++;
    const skillMd = join(skillDir, "SKILL.md");
    if (!existsSync(skillMd)) {
      missingMd.push(entry);
      continue;
    }
    try {
      const fd = openSync(skillMd, "r");
      const buf = Buffer.alloc(4);
      readSync(fd, buf, 0, 4, 0);
      closeSync(fd);
      if (!buf.toString("utf-8").startsWith("---")) badFrontmatter.push(entry);
    } catch {
      badFrontmatter.push(entry);
    }
  }

  const invalid = missingMd.length + badFrontmatter.length;
  if (invalid === 0) {
    return { name: "Skill health", status: "pass", message: `${total} skills valid` };
  }

  const details: string[] = [];
  let fix: Pick<DoctorCheck, "fix" | "fixArgs">;
  if (missingMd.length > 0) {
    details.push(`${missingMd.length} missing SKILL.md (${missingMd.join(", ")})`);
    // Only names a skill could have are passed to a command; anything else is removed by hand.
    const removable = missingMd.filter((n) => SKILL_NAME_REGEX.test(n));
    fix =
      removable.length === missingMd.length
        ? arcanaFix("uninstall", ...removable)
        : { fix: `Remove the folders without SKILL.md from ${dir} by hand` };
  } else {
    fix = arcanaFix("validate", "--all", "--fix");
  }
  if (badFrontmatter.length > 0) {
    details.push(`${badFrontmatter.length} invalid frontmatter`);
  }

  return {
    name: "Skill health",
    status: "warn",
    message: `${invalid}/${total} skills have issues (${details.join("; ")})`,
    ...fix,
  };
}

function checkSkillSizes(): DoctorCheck {
  const dir = getInstallDir();
  if (!existsSync(dir)) {
    return { name: "Skill sizes", status: "pass", message: "No skills to check" };
  }

  const large: { name: string; kb: number }[] = [];
  let totalBytes = 0;
  for (const entry of listInstalledSkills()) {
    const bytes = readSkillContent(entry)?.bytes ?? 0;
    totalBytes += bytes;
    if (bytes / 1024 > LARGE_SKILL_KB_THRESHOLD) large.push({ name: entry, kb: bytes / 1024 });
  }
  const totalKB = totalBytes / 1024;
  const totalK = Math.round(estimateTokens(totalBytes) / 1000);

  if (large.length === 0) {
    return {
      name: "Skill sizes",
      status: "pass",
      message: `All skills under ${LARGE_SKILL_KB_THRESHOLD} KB of loaded text (total: ${totalKB.toFixed(0)} KB, ~${totalK}K tokens)`,
    };
  }

  large.sort((a, b) => b.kb - a.kb);
  const top3 = large
    .slice(0, 3)
    .map((s) => `${s.name} (${s.kb.toFixed(0)} KB)`)
    .join(", ");
  return {
    name: "Skill sizes",
    status: "warn",
    message: `${large.length} skills >${LARGE_SKILL_KB_THRESHOLD} KB of loaded text (high token usage). Total: ${totalKB.toFixed(0)} KB (~${totalK}K tokens). Largest: ${top3}`,
  };
}

function checkOrphanedProjects(): DoctorCheck {
  const projectsDir = claudePath("projects");
  if (!existsSync(projectsDir)) {
    return { name: "Orphaned projects", status: "pass", message: "No project data" };
  }

  const orphans: { name: string; sizeMB: number }[] = [];
  for (const entry of readdirSync(projectsDir)) {
    const full = join(projectsDir, entry);
    if (!statSync(full).isDirectory()) continue;
    if (entry === "memory" || entry.startsWith(".")) continue;
    if (isOrphanedProject(entry)) {
      orphans.push({ name: entry, sizeMB: getDirSize(full) / (1024 * 1024) });
    }
  }

  if (orphans.length === 0) {
    return { name: "Orphaned projects", status: "pass", message: "All project dirs have matching source" };
  }

  const totalMB = orphans.reduce((sum, o) => sum + o.sizeMB, 0).toFixed(1);
  return {
    name: "Orphaned projects",
    status: "warn",
    message: `${orphans.length} orphaned project dirs (${totalMB} MB). Source code no longer exists.`,
    ...arcanaFix("clean", "--claude-data"),
  };
}

function checkSessionBloat(): DoctorCheck {
  const projectsDir = claudePath("projects");
  if (!existsSync(projectsDir)) {
    return { name: "Session bloat", status: "pass", message: "No session data" };
  }

  const bloated: { project: string; file: string; sizeMB: number }[] = [];
  for (const project of readdirSync(projectsDir)) {
    const projDir = join(projectsDir, project);
    if (!statSync(projDir).isDirectory()) continue;
    for (const file of readdirSync(projDir)) {
      if (!file.endsWith(".jsonl")) continue;
      const stat = statSync(join(projDir, file));
      const mb = stat.size / (1024 * 1024);
      if (mb > 50) {
        bloated.push({ project, file, sizeMB: mb });
      }
    }
  }

  if (bloated.length === 0) {
    return { name: "Session bloat", status: "pass", message: "No session files >50 MB" };
  }

  bloated.sort((a, b) => b.sizeMB - a.sizeMB);
  const top = bloated[0]!;
  const totalMB = bloated.reduce((sum, b) => sum + b.sizeMB, 0).toFixed(0);
  return {
    name: "Session bloat",
    status: "warn",
    message: `${bloated.length} session files >50 MB (${totalMB} MB total). Largest: ${top.project} (${top.sizeMB.toFixed(0)} MB)`,
    ...arcanaFix("clean", "--claude-data", "--aggressive"),
  };
}

function checkAuxiliaryBloat(): DoctorCheck {
  const claudeDir = claudePath();
  let totalMB = 0;
  const bloated: string[] = [];

  for (const dirName of CLAUDE_AUXILIARY_DIRS) {
    const dir = join(claudeDir, dirName);
    if (!existsSync(dir)) continue;
    const sizeMB = getDirSize(dir) / (1024 * 1024);
    totalMB += sizeMB;
    if (sizeMB > 10) bloated.push(`${dirName} (${sizeMB.toFixed(0)} MB)`);
  }

  if (totalMB < 10) {
    return { name: "Auxiliary data", status: "pass", message: `${totalMB.toFixed(1)} MB across temp directories` };
  }

  return {
    name: "Auxiliary data",
    status: "warn",
    message: `${totalMB.toFixed(0)} MB in temp directories${bloated.length > 0 ? `. Bloated: ${bloated.join(", ")}` : ""}`,
    ...arcanaFix("clean", "--claude-data"),
  };
}

export function runDoctorChecks(): DoctorCheck[] {
  return [
    checkNodeVersion(),
    checkInstallDir(),
    checkBrokenSymlinks(),
    checkSkillValidity(),
    checkSkillSizes(),
    checkGitConfig(),
    checkArcanaConfig(),
    checkDiskUsage(),
    checkOrphanedProjects(),
    checkSessionBloat(),
    checkAuxiliaryBloat(),
  ];
}

export async function doctorCommand(opts: { json?: boolean; fix?: boolean } = {}): Promise<void> {
  /* v8 ignore start */
  if (!opts.json) {
    banner();
    console.log(ui.bold("  Environment Health Check\n"));
  }
  /* v8 ignore stop */

  const checks = runDoctorChecks();

  if (opts.json) {
    console.log(
      JSON.stringify(
        {
          checks: checks.map((c) => ({
            name: c.name,
            status: c.status,
            message: c.message,
            ...(c.fix ? { fix: c.fix } : {}),
          })),
        },
        null,
        2,
      ),
    );
    return;
  }

  /* v8 ignore start */
  let fixed = 0;
  for (const check of checks) {
    const icon =
      check.status === "pass" ? ui.success("[OK]") : check.status === "warn" ? ui.warn("[!!]") : ui.error("[XX]");

    console.log(`  ${icon} ${ui.bold(check.name)}: ${check.message}`);

    // Auto-fix if --fix flag and check has issues
    if (opts.fix && check.status !== "pass" && check.fix) {
      const wasFixed = autoFix(check);
      if (wasFixed) {
        console.log(ui.success(`    Fixed automatically`));
        fixed++;
      } else {
        console.log(ui.dim(`    Manual fix: ${check.fix}`));
      }
    } else if (check.fix && !opts.fix) {
      console.log(ui.dim(`    Fix: ${check.fix}`));
    }
  }

  const fails = checks.filter((c) => c.status === "fail").length;
  const warns = checks.filter((c) => c.status === "warn").length;
  console.log();

  if (opts.fix && fixed > 0) {
    console.log(ui.success(`  Auto-fixed ${fixed} issue${fixed > 1 ? "s" : ""}`));
  }
  if (fails > 0) {
    console.log(ui.error(`  ${fails} issue${fails > 1 ? "s" : ""} found`));
  } else if (warns > 0) {
    console.log(ui.warn(`  ${warns} warning${warns > 1 ? "s" : ""}`));
  } else {
    console.log(ui.success("  All checks passed"));
  }
  console.log();

  if (fails === 0 && warns === 0) {
    suggest("arcana list");
  }
  /* v8 ignore stop */
}
