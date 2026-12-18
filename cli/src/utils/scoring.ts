import type { SkillInfo } from "../types.js";
import type { ProjectContext } from "./stack-tags.js";

export interface RecommendVerdict {
  skill: string;
  verdict: "recommended" | "optional" | "skip" | "conflict";
  score: number;
  reasons: string[];
}

/** Category keywords mapped to context types for category matching */
const TYPE_CATEGORY_MAP: Record<string, string[]> = {
  "Next.js": ["web", "react", "node"],
  React: ["web", "react"],
  "Node.js": ["node", "web"],
  Go: ["go", "golang"],
  Rust: ["rust"],
  Python: ["python"],
};

export function scoreSkill(
  skill: SkillInfo,
  context: ProjectContext,
  installedSkills: string[],
  allSkills: SkillInfo[],
): RecommendVerdict {
  const reasons: string[] = [];
  let score = 0;

  // Already installed -> skip
  if (installedSkills.includes(skill.name)) {
    return { skill: skill.name, verdict: "skip", score: 0, reasons: ["Already installed"] };
  }

  // Explicit conflict with installed skill
  if (skill.conflicts && skill.conflicts.length > 0) {
    const conflicting = skill.conflicts.filter((c) => installedSkills.includes(c));
    if (conflicting.length > 0) {
      return {
        skill: skill.name,
        verdict: "conflict",
        score: -100,
        reasons: [`Conflicts with installed: ${conflicting.join(", ")}`],
      };
    }
  }

  // Tag match (+20 per tag, max +60), and +10 when the skill's first tag, its subject, is the project's
  // language, so a language skill outranks an infra skill that matches one tag too (go-dev over
  // docker-kubernetes in a Go repo) while a skill that only touches the language (llm-integration:
  // ai api typescript) gets no lift.
  if (skill.tags && skill.tags.length > 0) {
    const matchingTags = skill.tags.filter((t) => context.tags.includes(t));
    if (matchingTags.length > 0) {
      const tagScore = Math.min(matchingTags.length * 20, 60);
      score += tagScore;
      reasons.push(`Tags: ${matchingTags.join(", ")}`);
    }
    if (skill.tags[0] === context.lang) {
      score += 10;
      reasons.push(`Project language: ${context.lang}`);
    }
  }

  // Category match based on project type (+10)
  const typeKeywords = TYPE_CATEGORY_MAP[context.type];
  if (typeKeywords && skill.tags) {
    const categoryMatch = skill.tags.some((t) => typeKeywords.includes(t));
    if (categoryMatch && !reasons.some((r) => r.startsWith("Tags:"))) {
      score += 10;
      reasons.push("Category match");
    }
  }

  // Companion boost (+15): if an installed skill lists this as companion
  const companionOf = allSkills.filter((s) => installedSkills.includes(s.name) && s.companions?.includes(skill.name));
  if (companionOf.length > 0) {
    score += 15;
    reasons.push(`Companion of: ${companionOf.map((s) => s.name).join(", ")}`);
  }

  // Rule overlap penalty (-30)
  const ruleBasenames = context.ruleFiles.map((f) => f.replace(/\.md$/, "").toLowerCase());
  if (ruleBasenames.includes(skill.name.toLowerCase())) {
    score -= 30;
    reasons.push(`Rule overlap: ${skill.name}.md exists in .claude/rules/`);
  }

  // Preference alignment (+10): check if skill description keywords match preferences
  if (context.preferences.length > 0 && skill.description) {
    const descLower = skill.description.toLowerCase();
    const prefMatch = context.preferences.some((pref) => {
      const words = pref.toLowerCase().split(/\s+/);
      return words.some((w) => w.length > 4 && descLower.includes(w));
    });
    if (prefMatch) {
      score += 10;
      reasons.push("Matches project preferences");
    }
  }

  // Determine verdict
  let verdict: RecommendVerdict["verdict"];
  if (score >= 40) verdict = "recommended";
  else if (score >= 15) verdict = "optional";
  else verdict = "skip";

  return { skill: skill.name, verdict, score, reasons };
}

/**
 * Rank skills for the project. `installed` lists skills that score as "Already installed" and that
 * conflicts are checked against: recommend passes the installed set; curate ranks the installed
 * skills themselves, so it passes [] and resolves conflicts among the skills it selects.
 */
export function rankSkills(
  skills: SkillInfo[],
  context: ProjectContext,
  installed: string[] = context.installedSkills,
): RecommendVerdict[] {
  const verdicts = skills.map((s) => scoreSkill(s, context, installed, skills));
  return verdicts.sort((a, b) => b.score - a.score);
}

/** One skill a budget fill selected. */
export interface CuratedSkill {
  name: string;
  score: number;
  tokens: number;
  reasons: string[];
}

/** What a budget fill knows of each candidate: its size (null when its text could not be read) and conflicts. */
export interface BudgetCandidate {
  tokens: number | null;
  conflicts: readonly string[];
}

export interface BudgetFill {
  selected: CuratedSkill[];
  skipped: { name: string; reason: string }[];
  totalTokens: number;
}

/**
 * Fill a token budget greedily from ranked verdicts. Forced names go first, whatever their rank;
 * a forced name with no candidate is skipped with `missingReason`. Then recommended and optional
 * verdicts in rank order; a skill that conflicts (either direction) with one already selected is left out.
 * Shared by `arcana curate` and the MCP `recommend_skills` tool.
 */
export function fillBudget(
  ranked: readonly RecommendVerdict[],
  candidates: ReadonlyMap<string, BudgetCandidate>,
  budgetTokens: number,
  opts: { forced?: Iterable<string>; missingReason?: string } = {},
): BudgetFill {
  const selected: CuratedSkill[] = [];
  const skipped: { name: string; reason: string }[] = [];
  let totalTokens = 0;

  const forced = new Set(opts.forced ?? []);
  for (const name of forced) {
    const candidate = candidates.get(name);
    if (!candidate || candidate.tokens === null) {
      skipped.push({ name, reason: candidate ? "Content unreadable" : (opts.missingReason ?? "Not found") });
      continue;
    }
    if (totalTokens + candidate.tokens > budgetTokens) {
      const over = totalTokens + candidate.tokens - budgetTokens;
      skipped.push({ name, reason: `Force-included but exceeds budget by ${over} tokens (needs ${candidate.tokens})` });
      continue;
    }
    totalTokens += candidate.tokens;
    selected.push({ name, score: 999, tokens: candidate.tokens, reasons: ["Force-included"] });
  }

  for (const verdict of ranked) {
    if (forced.has(verdict.skill)) continue;
    if (verdict.verdict !== "recommended" && verdict.verdict !== "optional") {
      skipped.push({ name: verdict.skill, reason: `Not relevant to this project (score ${verdict.score})` });
      continue;
    }
    const candidate = candidates.get(verdict.skill);
    const clash = selected.find(
      (s) => candidate?.conflicts.includes(s.name) || candidates.get(s.name)?.conflicts.includes(verdict.skill),
    );
    if (clash) {
      skipped.push({ name: verdict.skill, reason: `Conflicts with selected ${clash.name}` });
      continue;
    }
    if (!candidate || candidate.tokens === null) {
      skipped.push({ name: verdict.skill, reason: "Content unreadable" });
      continue;
    }
    if (totalTokens + candidate.tokens > budgetTokens) {
      const over = totalTokens + candidate.tokens - budgetTokens;
      skipped.push({ name: verdict.skill, reason: `Over budget by ${over} tokens (needs ${candidate.tokens})` });
      continue;
    }
    totalTokens += candidate.tokens;
    selected.push({ name: verdict.skill, score: verdict.score, tokens: candidate.tokens, reasons: verdict.reasons });
  }

  return { selected, skipped, totalTokens };
}
