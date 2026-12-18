import * as p from "@clack/prompts";
import { getInstallDir, isSkillInstalled } from "../utils/fs.js";
import { listInstalledSkills } from "../utils/installed.js";
import { verifySkillIntegrity, type IntegrityStatus } from "../utils/integrity.js";
import { validateSlug } from "../utils/validate.js";
import { ui, glyph, printJson, countSkills } from "../utils/ui.js";

interface VerifyResult {
  skill: string;
  status: IntegrityStatus;
}

/** Resolve the skills to verify, or return the reason the input is unusable. */
function resolveSkills(skillNames: string[], all: boolean | undefined): { skills: string[] } | { error: string } {
  if (all) return { skills: listInstalledSkills() };
  if (skillNames.length === 0) return { error: "Specify a skill name or use --all" };
  for (const name of skillNames) {
    try {
      validateSlug(name, "skill name");
    } catch (err) {
      return { error: err instanceof Error ? err.message : `Invalid skill name: ${name}` };
    }
    if (!isSkillInstalled(name)) return { error: `Skill ${name} is not installed.` };
  }
  return { skills: skillNames };
}

export function verifyCommand(skillNames: string[], opts: { all?: boolean; json?: boolean }): void {
  const resolved = resolveSkills(skillNames, opts.all);

  if (opts.json) {
    if ("error" in resolved) {
      printJson({ error: resolved.error });
      process.exit(1);
      return;
    }
    return verifyJson(resolved.skills);
  }
  console.log();
  p.intro(ui.bold("Verify skill integrity"));

  if ("error" in resolved) {
    p.cancel(resolved.error);
    p.log.info("Usage: arcana verify <skill-name> [skill2 ...]");
    p.log.info("       arcana verify --all");
    process.exit(1);
    return;
  }

  if (resolved.skills.length === 0) {
    p.log.info("No installed skills found.");
    p.outro("Nothing to verify.");
    return;
  }

  const results = runVerify(resolved.skills);
  for (const { skill, status } of results) {
    if (status === "ok") p.log.info(`${glyph.ok} ${skill}`);
    else if (status === "modified") p.log.warn(`${ui.warn("[MODIFIED]")} ${skill}`);
    else if (status === "stale") p.log.warn(`${ui.warn("[STALE LOCK]")} ${skill}`);
    else p.log.info(`${ui.dim("[MISSING]")} ${skill}`);
  }

  const s = summarize(results);
  console.log();
  if (s.stale > 0) {
    p.log.info(
      `${s.stale} lock ${s.stale === 1 ? "entry was" : "entries were"} written by an older Arcana that also hashed its install metadata. The skill files are unchanged. Run \`arcana lock\` to rewrite the lockfile.`,
    );
  }
  p.outro(
    `${countSkills(s.total)} verified, ${s.ok} OK, ${s.modified} modified, ${s.stale} stale lock, ${s.missing} not tracked`,
  );

  if (s.modified > 0) process.exit(1);
}

function runVerify(skills: string[]): VerifyResult[] {
  const installDir = getInstallDir();
  return skills.map((skill) => ({ skill, status: verifySkillIntegrity(skill, installDir) }));
}

function summarize(results: VerifyResult[]): {
  total: number;
  ok: number;
  modified: number;
  stale: number;
  missing: number;
} {
  return {
    total: results.length,
    ok: results.filter((r) => r.status === "ok").length,
    modified: results.filter((r) => r.status === "modified").length,
    stale: results.filter((r) => r.status === "stale").length,
    missing: results.filter((r) => r.status === "missing").length,
  };
}

function verifyJson(skills: string[]): void {
  const results = runVerify(skills);
  const summary = summarize(results);
  const hint = summary.stale > 0 ? { hint: "stale lock entries hash the install metadata too; run `arcana lock`" } : {};
  printJson({ results, summary, ...hint });
  if (summary.modified > 0) process.exit(1);
}
