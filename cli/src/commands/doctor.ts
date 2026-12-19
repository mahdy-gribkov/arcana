import { existsSync, readFileSync, openSync, readSync, closeSync, mkdirSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import semver from "semver";
import { spawnSync } from "node:child_process";
import { ui, glyph, suggest, printJson, countSkills } from "../utils/ui.js";
import { getInstallDir, listSymlinks, removableSymlinks } from "../utils/fs.js";
import { partitionInstalled, readSkillContent } from "../utils/installed.js";
import type { DoctorCheck } from "../types.js";
import { configPath, resetConfigToDefaults } from "../utils/config.js";
import { estimateTokens } from "../utils/tokens.js";
import { LARGE_SKILL_KB_THRESHOLD, NODE_RANGE } from "../constants.js";

/** A fix that is an arcana command, shown as the text to run. */
function arcanaFix(...args: string[]): Pick<DoctorCheck, "fix"> {
  return { fix: `Run: arcana ${args.join(" ")}` };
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
        let removed = 0;
        for (const s of removableSymlinks()) {
          try {
            unlinkSync(s.fullPath);
            removed++;
          } catch {
            /* not fixed: the check stays a warning and the next doctor run reports the link again */
          }
        }
        return removed > 0;
      }
      case "Arcana config": {
        resetConfigToDefaults();
        return true;
      }
      default:
        return false;
    }
  } catch {
    return false;
  }
}

export function checkNodeVersion(version = process.version): DoctorCheck {
  if (semver.satisfies(version, NODE_RANGE)) {
    return { name: "Node.js", status: "pass", message: version };
  }
  return {
    name: "Node.js",
    status: "fail",
    message: `${version} (need ${NODE_RANGE})`,
    fix: `Install Node.js ${semver.minVersion(NODE_RANGE)?.version ?? NODE_RANGE} or later`,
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
  // Only folders Arcana installed are its skills; another tool's folders are named once here and otherwise left alone.
  const { managed, foreign } = partitionInstalled();
  return {
    name: "Skills directory",
    status: "pass",
    message: `${countSkills(managed.length)} installed`,
    ...(foreign.length > 0
      ? {
          note: `${foreign.length} other folder${foreign.length === 1 ? "" : "s"} in ${dir} not installed by Arcana (not checked)`,
        }
      : {}),
  };
}

function checkBrokenSymlinks(): DoctorCheck {
  const symlinks = listSymlinks();
  if (symlinks.length === 0) {
    return { name: "Symlinks", status: "pass", message: "No symlink directory" };
  }
  const broken = symlinks.filter((s) => s.broken);
  if (broken.length > 0) {
    const others = broken.filter((s) => !s.intoInstallDir).map((s) => s.name);
    return {
      name: "Symlinks",
      status: "warn",
      message: `${broken.length}/${symlinks.length} broken symlinks`,
      ...(others.length === 0
        ? arcanaFix("clean", "--yes")
        : { fix: `Not made by Arcana, remove by hand if unused: ${others.join(", ")}` }),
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

function checkSkillValidity(): DoctorCheck {
  const dir = getInstallDir();
  if (!existsSync(dir)) {
    return { name: "Skill health", status: "pass", message: "No skills to check" };
  }

  // Arcana's own installs only. Their names passed SKILL_NAME_REGEX, so a fix can name them in a command.
  const { managed } = partitionInstalled();
  const missingMd: string[] = [];
  const badFrontmatter: string[] = [];

  for (const entry of managed) {
    const skillMd = join(dir, entry, "SKILL.md");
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
    return { name: "Skill health", status: "pass", message: `${countSkills(managed.length)} valid` };
  }

  const details: string[] = [];
  if (missingMd.length > 0) details.push(`${missingMd.length} missing SKILL.md (${missingMd.join(", ")})`);
  if (badFrontmatter.length > 0) details.push(`${badFrontmatter.length} invalid frontmatter`);

  return {
    name: "Skill health",
    status: "warn",
    message: `${invalid}/${managed.length} skills have issues (${details.join("; ")})`,
    ...(missingMd.length > 0 ? arcanaFix("uninstall", ...missingMd) : arcanaFix("validate", "--all", "--fix")),
  };
}

function checkSkillSizes(): DoctorCheck {
  const dir = getInstallDir();
  if (!existsSync(dir)) {
    return { name: "Skill sizes", status: "pass", message: "No skills to check" };
  }

  const large: { name: string; kb: number }[] = [];
  let totalBytes = 0;
  for (const entry of partitionInstalled().managed) {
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
    message: `${countSkills(large.length)} >${LARGE_SKILL_KB_THRESHOLD} KB of loaded text (high token usage). Total: ${totalKB.toFixed(0)} KB (~${totalK}K tokens). Largest: ${top3}`,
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
  ];
}

export function doctorCommand(opts: { json?: boolean; fix?: boolean } = {}): void {
  /* v8 ignore start */
  if (!opts.json) {
    console.log(ui.bold("  Environment Health Check\n"));
  }
  /* v8 ignore stop */

  const checks = runDoctorChecks();

  if (opts.json) {
    printJson({
      checks: checks.map((c) => ({
        name: c.name,
        status: c.status,
        message: c.message,
        ...(c.fix ? { fix: c.fix } : {}),
        ...(c.note ? { note: c.note } : {}),
      })),
    });
    return;
  }

  /* v8 ignore start */
  let fixed = 0;
  for (const check of checks) {
    const icon = check.status === "pass" ? glyph.ok : check.status === "warn" ? glyph.warn : glyph.fail;

    console.log(`  ${icon} ${ui.bold(check.name)}: ${check.message}`);
    if (check.note) console.log(ui.dim(`    ${check.note}`));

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
