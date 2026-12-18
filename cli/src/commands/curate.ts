import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { getInstallDir, readSkillMeta } from "../utils/fs.js";
import { extractFrontmatter, parseFrontmatter } from "../utils/frontmatter.js";
import { listInstalledSkills, readSkillContent } from "../utils/installed.js";
import { atomicWriteSync } from "../utils/atomic.js";
import { detectProjectContext } from "../utils/project-context.js";
import { rankSkills } from "../utils/scoring.js";
import { ACTIVE_FILENAME, CONTEXT_BUDGET_PCT, MODEL_CONTEXTS } from "../constants.js";
import { ui, banner } from "../utils/ui.js";
import type { SkillInfo } from "../types.js";
import { estimateTokens } from "../utils/tokens.js";

export interface CuratedSkill {
  name: string;
  score: number;
  tokens: number;
  reasons: string[];
}

export interface CurationResult {
  selected: CuratedSkill[];
  skipped: { name: string; reason: string }[];
  totalTokens: number;
  budgetTokens: number;
  budgetPct: number;
}

/** Resolve model context window size. */
function resolveModelContext(model?: string): number {
  if (!model) return MODEL_CONTEXTS["default"]!;
  // Try exact match first, then prefix match
  if (MODEL_CONTEXTS[model] !== undefined) return MODEL_CONTEXTS[model]!;
  const key = Object.keys(MODEL_CONTEXTS).find((k) => model.startsWith(k));
  return key ? MODEL_CONTEXTS[key]! : MODEL_CONTEXTS["default"]!;
}

/** Escape a tag for use inside a RegExp. */
function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Ranking input for one installed skill: tags, conflicts and companions from the provider metadata
 * saved at install, description from the meta or the SKILL.md frontmatter. A skill installed before
 * tags were saved gets the project tags its name or description names as whole words.
 */
function describeInstalled(name: string, content: string, projectTags: string[]): SkillInfo {
  const meta = readSkillMeta(name);
  const fm = extractFrontmatter(content);
  const description = meta?.description ?? (fm ? parseFrontmatter(fm.raw)?.description : undefined) ?? "";
  const text = `${name.replace(/-/g, " ")} ${description}`;
  const tags =
    meta?.tags ?? projectTags.filter((t) => new RegExp(`(^|[^a-z0-9])${escapeRegExp(t)}($|[^a-z0-9])`, "i").test(text));
  return {
    name,
    description,
    version: meta?.version ?? "0.0.0",
    source: meta?.source ?? "local",
    tags,
    conflicts: meta?.conflicts,
    companions: meta?.companions,
  };
}

/**
 * Curate skills for context: rank the installed skills by project relevance, then fill the token
 * budget greedily. Force-included skills go first; a skill that conflicts with one already selected
 * is left out.
 */
export function curateForContext(
  cwd: string,
  opts: { budgetPct?: number; model?: string; forceInclude?: string[] },
): CurationResult {
  const context = detectProjectContext(cwd);
  const installedNames = listInstalledSkills();
  if (installedNames.length === 0) {
    return { selected: [], skipped: [], totalTokens: 0, budgetTokens: 0, budgetPct: 0 };
  }

  const contents = new Map<string, { content: string; bytes: number } | null>();
  for (const name of installedNames) contents.set(name, readSkillContent(name));

  const infos = installedNames.map((name) => describeInstalled(name, contents.get(name)?.content ?? "", context.tags));
  const ranked = rankSkills(infos, context, []);

  const modelContext = resolveModelContext(opts.model);
  const budgetPct = opts.budgetPct ?? CONTEXT_BUDGET_PCT;
  const budgetTokens = Math.floor((modelContext * budgetPct) / 100);

  const selected: CuratedSkill[] = [];
  const skipped: { name: string; reason: string }[] = [];
  let totalTokens = 0;

  // Force-included skills go first and are decided there, whatever their rank
  const forced = new Set(opts.forceInclude ?? []);
  for (const name of forced) {
    const content = contents.get(name);
    if (!content) {
      skipped.push({ name, reason: installedNames.includes(name) ? "Content unreadable" : "Not installed" });
      continue;
    }
    const tokens = estimateTokens(content.bytes);
    if (totalTokens + tokens > budgetTokens) {
      skipped.push({ name, reason: `Force-included but exceeds budget (${tokens} tokens)` });
      continue;
    }
    totalTokens += tokens;
    selected.push({ name, score: 999, tokens, reasons: ["Force-included"] });
  }

  const conflictsOf = new Map(infos.map((i) => [i.name, i.conflicts ?? []]));

  // Fill remaining budget with ranked skills
  for (const verdict of ranked) {
    if (forced.has(verdict.skill)) continue;
    if (verdict.verdict !== "recommended" && verdict.verdict !== "optional") {
      skipped.push({ name: verdict.skill, reason: `Not relevant to this project (score ${verdict.score})` });
      continue;
    }
    const clash = selected.find(
      (s) => conflictsOf.get(verdict.skill)!.includes(s.name) || conflictsOf.get(s.name)?.includes(verdict.skill),
    );
    if (clash) {
      skipped.push({ name: verdict.skill, reason: `Conflicts with selected ${clash.name}` });
      continue;
    }

    const content = contents.get(verdict.skill);
    if (!content) {
      skipped.push({ name: verdict.skill, reason: "Content unreadable" });
      continue;
    }

    const tokens = estimateTokens(content.bytes);
    if (totalTokens + tokens > budgetTokens) {
      skipped.push({ name: verdict.skill, reason: `Over budget (+${tokens} tokens)` });
      continue;
    }

    totalTokens += tokens;
    selected.push({
      name: verdict.skill,
      score: verdict.score,
      tokens,
      reasons: verdict.reasons,
    });
  }

  return { selected, skipped, totalTokens, budgetTokens, budgetPct };
}

/**
 * Generate _active.md with curated skill content.
 * Writes to ~/.agents/skills/_active.md.
 */
export function regenerateActive(opts?: { budgetPct?: number; model?: string }): CurationResult {
  const result = curateForContext(process.cwd(), opts ?? {});
  const installDir = getInstallDir();
  if (!existsSync(installDir)) mkdirSync(installDir, { recursive: true });

  const parts: string[] = [];
  parts.push(`# Active Skills (${result.selected.length})`);
  parts.push("");
  parts.push(
    `Budget: ${result.totalTokens.toLocaleString()} / ${result.budgetTokens.toLocaleString()} tokens (${result.budgetPct}% of context)`,
  );
  parts.push(`Curated for project at: ${process.cwd()}`);
  parts.push(`Generated: ${new Date().toISOString()}`);
  parts.push("");
  parts.push("---");
  parts.push("");

  for (const skill of result.selected) {
    const content = readSkillContent(skill.name);
    if (!content) continue;
    parts.push(content.content);
    parts.push("");
    parts.push("---");
    parts.push("");
  }

  const activePath = join(installDir, ACTIVE_FILENAME);
  atomicWriteSync(activePath, parts.join("\n"), 0o644);

  return result;
}

export async function curateCommand(opts: {
  json?: boolean;
  budget?: number;
  model?: string;
  include?: string[];
}): Promise<void> {
  /* v8 ignore start */
  if (!opts.json) {
    banner();
    console.log(ui.bold("  Context Curation\n"));
  }
  /* v8 ignore stop */

  const result = curateForContext(process.cwd(), {
    budgetPct: opts.budget,
    model: opts.model,
    forceInclude: opts.include,
  });

  if (result.selected.length === 0 && listInstalledSkills().length === 0) {
    if (opts.json) {
      console.log(JSON.stringify({ error: "No skills installed" }));
    } else {
      /* v8 ignore next */
      console.log(ui.dim("  No skills installed. Run: arcana install --all"));
    }
    /* v8 ignore next */
    console.log();
    return;
  }

  // Write _active.md
  const installDir = getInstallDir();
  if (!existsSync(installDir)) mkdirSync(installDir, { recursive: true });

  const parts: string[] = [];
  parts.push(`# Active Skills (${result.selected.length})`);
  parts.push("");
  parts.push(
    `Budget: ${result.totalTokens.toLocaleString()} / ${result.budgetTokens.toLocaleString()} tokens (${result.budgetPct}% of context)`,
  );
  parts.push(`Curated for project at: ${process.cwd()}`);
  parts.push(`Generated: ${new Date().toISOString()}`);
  parts.push("");
  parts.push("---");
  parts.push("");

  for (const skill of result.selected) {
    const content = readSkillContent(skill.name);
    if (!content) continue;
    parts.push(content.content);
    parts.push("");
    parts.push("---");
    parts.push("");
  }

  const activePath = join(installDir, ACTIVE_FILENAME);
  atomicWriteSync(activePath, parts.join("\n"), 0o644);

  if (opts.json) {
    console.log(
      JSON.stringify({
        selected: result.selected,
        skipped: result.skipped,
        totalTokens: result.totalTokens,
        budgetTokens: result.budgetTokens,
        path: activePath,
      }),
    );
    return;
  }

  /* v8 ignore start */
  // Display results
  const budgetBar = Math.round((result.totalTokens / result.budgetTokens) * 20);
  const bar = ui.success("█".repeat(budgetBar)) + ui.dim("░".repeat(20 - budgetBar));
  console.log(`  ${bar} ${result.totalTokens.toLocaleString()} / ${result.budgetTokens.toLocaleString()} tokens`);
  console.log();

  for (const skill of result.selected) {
    const pct = Math.round((skill.tokens / result.budgetTokens) * 100);
    console.log(`  ${ui.success("[OK]")} ${skill.name} (${skill.tokens.toLocaleString()} tokens, ${pct}%)`);
    if (skill.reasons.length > 0) {
      console.log(ui.dim(`       ${skill.reasons.join(", ")}`));
    }
  }

  if (result.skipped.length > 0) {
    console.log();
    console.log(ui.dim("  Skipped:"));
    for (const skip of result.skipped.slice(0, 5)) {
      console.log(ui.dim(`    ${skip.name}: ${skip.reason}`));
    }
    if (result.skipped.length > 5) {
      console.log(ui.dim(`    ...and ${result.skipped.length - 5} more`));
    }
  }

  console.log();
  console.log(ui.dim(`  Written to: ${activePath}`));
  console.log(ui.dim("  Agents read this file automatically for project-relevant skills."));
  console.log();
  /* v8 ignore stop */
}
