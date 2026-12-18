import { CLI_VERSION } from "../constants.js";
import { fillBudget, rankSkills, type BudgetFill } from "../utils/scoring.js";
import { infraTags, tagsForStack, typeAndLang, type ProjectContext } from "../utils/stack-tags.js";
import type { SkillInfo } from "../types.js";
import type { Catalog } from "./catalog.js";

/** What the agent tells the server about its project. The server never reads the client's disk. */
export interface RecommendInput {
  /** The task in the agent's words. */
  task?: string;
  /** Project paths the agent already listed, relative to the project root. */
  files?: string[];
  /** Package names or stack words: `next`, `fastapi`, `github.com/gin-gonic/gin`, `docker`. */
  stack?: string[];
  budgetTokens: number;
  /** Skills the agent already has loaded or does not want. */
  exclude?: string[];
}

export interface Recommendation extends BudgetFill {
  budgetTokens: number;
}

/** A tsconfig.json or any TypeScript source the agent listed makes the project TypeScript. */
const TS_FILE = /(?:^tsconfig\.json|\.[cm]?tsx?)$/;
const PNPM_MARKERS = new Set(["pnpm-lock.yaml", "pnpm-workspace.yaml"]);
const NEXT_CONFIG = /^next\.config\.(?:js|mjs|cjs|ts|mts)$/;

/**
 * A ProjectContext built only from the agent's inputs: manifest and marker files from `files`, package
 * names from `stack`, and every word of `task` that is a tag some bundled skill carries. The task
 * itself also stands in for the CLAUDE.md preferences, which scoring matches against descriptions.
 */
export function contextFromInputs(input: RecommendInput, knownTags: ReadonlySet<string>): ProjectContext {
  const paths = (input.files ?? []).map((f) => f.replace(/\\/g, "/").replace(/^\.\//, ""));
  const basenames = new Set(paths.map((f) => f.slice(f.lastIndexOf("/") + 1)));
  const has = (marker: string): boolean =>
    basenames.has(marker) || paths.some((f) => f === marker || f.startsWith(`${marker}/`));

  const stack = [...(input.stack ?? [])];
  // A next.config.* stands for the next package; its tags come from the same table as a listed `next`.
  if ([...basenames].some((b) => NEXT_CONFIG.test(b))) stack.push("next");
  const deps = new Set(stack.map((s) => s.trim().toLowerCase()));
  const typescript = [...basenames].some((b) => TS_FILE.test(b));
  if (typescript) deps.add("typescript");
  const { type, lang } = typeAndLang(has, deps);

  const tags = new Set<string>(tagsForStack(stack));
  if (lang !== "general") tags.add(lang);
  infraTags(has).forEach((t) => tags.add(t));
  if (typescript) tags.add("typescript");
  if ([...basenames].some((b) => PNPM_MARKERS.has(b))) tags.add("pnpm");
  const task = input.task?.trim() ?? "";
  for (const word of task.toLowerCase().split(/[^a-z0-9.+-]+/)) {
    if (knownTags.has(word)) tags.add(word);
  }

  return {
    name: "project",
    type,
    lang,
    tags: [...tags],
    preferences: task ? [task] : [],
    ruleFiles: [],
    claudeMdContent: null,
    installedSkills: [],
  };
}

/**
 * Rank the bundled skills for the agent's project with the same scoring as `arcana recommend`, then
 * fill `budgetTokens` with the same greedy fill as `arcana curate`.
 */
export function recommendSkills(catalog: Catalog, input: RecommendInput): Recommendation {
  const excluded = new Set(input.exclude ?? []);
  const knownTags = new Set([...catalog.skills.values()].flatMap((s) => s.tags));
  const context = contextFromInputs(input, knownTags);

  const infos: SkillInfo[] = [...catalog.skills.values()]
    .filter((s) => !excluded.has(s.name))
    .map((s) => ({
      name: s.name,
      description: s.description,
      version: CLI_VERSION,
      source: "arcana",
      tags: s.tags,
      conflicts: s.conflicts,
      companions: s.companions,
    }));
  const candidates = new Map(
    [...catalog.skills.values()].map((s) => [s.name, { tokens: s.tokens, conflicts: s.conflicts }]),
  );
  const fill = fillBudget(rankSkills(infos, context, []), candidates, input.budgetTokens);

  for (const name of excluded) {
    fill.skipped.push({ name, reason: catalog.skills.has(name) ? "Excluded by request" : "Unknown skill" });
  }
  return { ...fill, budgetTokens: input.budgetTokens };
}
