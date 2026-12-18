import { existsSync, rmSync } from "node:fs";
import * as p from "@clack/prompts";
import { getSkillDir, isInside, listSymlinks, readSkillMeta } from "../utils/fs.js";
import { validateSlug } from "../utils/validate.js";
import { backupSkill } from "../utils/backup.js";
import { confirm, spinner } from "../utils/prompt.js";
import { ui, printJson, countSkills } from "../utils/ui.js";

export async function uninstallCommand(
  skillNames: string[],
  opts: { yes?: boolean; json?: boolean } = {},
): Promise<void> {
  if (opts.json) {
    return uninstallJson(skillNames);
  }

  /* v8 ignore start */
  console.log();

  if (skillNames.length === 0) {
    p.intro(ui.bold("Uninstall skill"));
    p.cancel("Specify one or more skill names");
    process.exit(1);
  }

  for (const name of skillNames) {
    try {
      validateSlug(name, "skill name");
    } catch (err) {
      p.cancel(err instanceof Error ? err.message : `Invalid skill name: ${name}`);
      process.exit(1);
    }
  }

  if (skillNames.length === 1) {
    await uninstallOneInteractive(skillNames[0]!, opts.yes);
  } else {
    await uninstallMultipleInteractive(skillNames, opts.yes);
  }
  /* v8 ignore stop */
}

/* v8 ignore start */
async function uninstallOneInteractive(skillName: string, skipConfirm?: boolean): Promise<void> {
  p.intro(ui.bold("Uninstall skill"));

  const skillDir = getSkillDir(skillName);

  if (!existsSync(skillDir)) {
    p.cancel(`Skill "${skillName}" is not installed.`);
    process.exit(1);
  }

  if (!(await confirm(`Uninstall ${ui.bold(skillName)}?`, { yes: skipConfirm, hint: "pass --yes to confirm" }))) {
    p.cancel("Cancelled.");
    process.exit(1);
  }

  const spin = spinner();
  spin.start(`Backing up and removing ${skillName}...`);

  backupSkill(skillName);
  rmSync(skillDir, { recursive: true, force: true });

  const symlinksRemoved = removeSymlinksFor(skillName);

  // Refresh this project's active curation
  try {
    const { regenerateActive } = await import("./curate.js");
    regenerateActive();
  } catch {
    /* best-effort */
  }

  spin.stop(`Removed ${ui.bold(skillName)}`);

  if (symlinksRemoved > 0) {
    p.log.info(`Removed ${symlinksRemoved} symlink${symlinksRemoved > 1 ? "s" : ""}`);
  }

  p.outro(`Next: ${ui.accent("arcana list --installed")}`);
}
/* v8 ignore stop */

/* v8 ignore start */
async function uninstallMultipleInteractive(skillNames: string[], skipConfirm?: boolean): Promise<void> {
  p.intro(ui.bold(`Uninstall ${countSkills(skillNames.length)}`));

  const missing: string[] = [];
  for (const name of skillNames) {
    if (!existsSync(getSkillDir(name))) {
      missing.push(name);
    }
  }

  if (missing.length > 0) {
    p.log.warn(`Not installed: ${missing.join(", ")}`);
  }

  const toRemove = skillNames.filter((n) => existsSync(getSkillDir(n)));
  if (toRemove.length === 0) {
    p.cancel("No installed skills to remove.");
    process.exit(1);
  }

  const question = `Uninstall ${countSkills(toRemove.length)} (${toRemove.join(", ")})?`;
  if (!(await confirm(question, { yes: skipConfirm, hint: "pass --yes to confirm" }))) {
    p.cancel("Cancelled.");
    process.exit(1);
  }

  const spin = spinner();
  let totalSymlinks = 0;

  for (let i = 0; i < toRemove.length; i++) {
    const skillName = toRemove[i]!;
    spin.start(`Removing ${ui.bold(skillName)} (${i + 1}/${toRemove.length})...`);
    backupSkill(skillName);
    rmSync(getSkillDir(skillName), { recursive: true, force: true });
    totalSymlinks += removeSymlinksFor(skillName);
  }

  // Refresh this project's active curation
  try {
    const { regenerateActive } = await import("./curate.js");
    regenerateActive();
  } catch {
    /* best-effort */
  }

  spin.stop(`Removed ${countSkills(toRemove.length)}`);

  if (totalSymlinks > 0) {
    p.log.info(`Removed ${totalSymlinks} symlink${totalSymlinks > 1 ? "s" : ""}`);
  }

  p.outro(`Next: ${ui.accent("arcana list --installed")}`);
}
/* v8 ignore stop */

/** Remove the links in ~/.claude/skills that point at this skill's folder (relative targets included). */
export function removeSymlinksFor(skillName: string): number {
  let removed = 0;
  const skillDir = getSkillDir(skillName);
  for (const link of listSymlinks()) {
    if (!isInside(link.target, skillDir)) continue;
    try {
      rmSync(link.fullPath);
      removed++;
    } catch {
      /* the link stays and is reported as broken by doctor; clean --yes removes it later */
    }
  }
  return removed;
}

function uninstallJson(skillNames: string[]): void {
  if (skillNames.length === 0) {
    printJson({ error: "No skill specified" });
    process.exit(1);
  }

  const results: { name: string; success: boolean; version?: string; error?: string; symlinksRemoved: number }[] = [];

  for (const skillName of skillNames) {
    try {
      validateSlug(skillName, "skill name");
    } catch (err) {
      results.push({
        name: skillName,
        success: false,
        error: err instanceof Error ? err.message : "Invalid name",
        symlinksRemoved: 0,
      });
      continue;
    }

    const skillDir = getSkillDir(skillName);

    if (!existsSync(skillDir)) {
      results.push({ name: skillName, success: false, error: "Not installed", symlinksRemoved: 0 });
      continue;
    }

    // Read meta before deleting
    const meta = readSkillMeta(skillName);

    try {
      rmSync(skillDir, { recursive: true, force: true });
    } catch (err) {
      results.push({
        name: skillName,
        success: false,
        version: meta?.version,
        error: err instanceof Error ? err.message : "Failed to remove",
        symlinksRemoved: 0,
      });
      continue;
    }

    const symlinksRemoved = removeSymlinksFor(skillName);
    results.push({ name: skillName, success: true, version: meta?.version, symlinksRemoved });
  }

  if (results.length === 1) {
    const r = results[0]!;
    const output: Record<string, unknown> = {
      uninstalled: r.name,
      success: r.success,
      symlinksRemoved: r.symlinksRemoved,
    };
    if (r.version) output.version = r.version;
    if (r.error) output.error = r.error;
    printJson(output);
  } else {
    printJson({ results });
  }

  if (results.some((r) => !r.success)) process.exit(1);
}
