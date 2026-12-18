import { createRequire } from "node:module";

/** This CLI's own version, from its package.json. */
export const CLI_VERSION = (createRequire(import.meta.url)("../package.json") as { version: string }).version;

// Retention & pruning
export const AGENT_LOG_MAX_AGE_DAYS = 7;
export const MAIN_LOG_MAX_AGE_DAYS = 30;
export const STALE_PROJECT_DAYS = 90;
/** Claude Code scratch folders under ~/.claude that `clean --claude-data` purges and `doctor` sizes. */
export const CLAUDE_AUXILIARY_DIRS = ["file-history", "debug", "shell-snapshots", "todos", "plans"] as const;
export const PRUNE_DEFAULT_DAYS = 14;
export const PRUNE_SIZE_THRESHOLD_BYTES = 10 * 1024 * 1024; // 10 MB
export const PRUNE_KEEP_NEWEST = 3;

// Skill size warnings
export const LARGE_SKILL_KB_THRESHOLD = 50;
export const CONTEXT_WINDOW_TOKENS = 200_000;

// Progressive disclosure
export const INDEX_FILENAME = "_index.md";
export const LOADED_FILENAME = "_loaded.md";
/** Per-project folder for Arcana's generated output (see utils/active.ts). */
export const PROJECT_OUTPUT_DIR = ".arcana";
export const ACTIVE_FILENAME = "active.md";
/** Install metadata Arcana writes into each skill folder; not skill content, so never hashed. */
export const SKILL_META_FILENAME = ".arcana-meta.json";

// Context curation budget
export const CONTEXT_BUDGET_PCT = 30; // Max % of model context for skills
export const MODEL_CONTEXTS: Record<string, number> = {
  // Claude (March 2026): 200K standard, 1M beta for Opus/Sonnet
  "claude-opus-4.6": 200_000,
  "claude-sonnet-4.6": 200_000,
  "claude-haiku-4.5": 200_000,
  // OpenAI (March 2026)
  "gpt-5.4": 1_000_000,
  // Google Gemini (March 2026)
  "gemini-3.1-pro": 1_000_000,
  "gemini-3.1-flash": 1_000_000,
  "gemini-3.1-thinking": 1_000_000,
  default: 200_000,
};

// Official skill repository: the one home for its location (provider, default config, help text).
export const OFFICIAL_REPO = { owner: "mahdy-gribkov", name: "arcana" } as const;
/**
 * The official skills are read from the release tag that matches this CLI (`v<version>`), so an install
 * gets the skills that shipped and were tested with it, never the moving default branch. The one
 * override is the ARCANA_SKILLS_REF environment variable (a branch or tag, e.g. `master`), set on purpose.
 */
export const SKILLS_REF_ENV = "ARCANA_SKILLS_REF";
export const OFFICIAL_REPO_SLUG = `${OFFICIAL_REPO.owner}/${OFFICIAL_REPO.name}`;
/** Where the help footer invites a talk with SporeSec, the maker of Arcana. */
export const SPORESEC_TALK_URL = "https://sporesec.com/en/book";
/** Earlier homes of the official repo; a saved config that still names one is read as OFFICIAL_REPO_SLUG. */
export const RETIRED_REPO_SLUGS: readonly string[] = ["medy-gribkov/arcana"];

// Validation
/** Agent Skills spec: 1-64 chars, lowercase letters and digits, single hyphens, no hyphen at either end. */
export const SKILL_NAME_REGEX = /^(?=.{1,64}$)[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** Agent Skills spec limit for SKILL.md; detail beyond it belongs in references/. */
export const SKILL_MAX_LINES = 500;
export const JACCARD_THRESHOLD = 0.5;

// Cache
export const CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000; // 24 hours

// Diagnostics thresholds
export const MEMORY_MAX_LINES = 200;
export const AGENT_BLOAT_PERCENT = 70;
export const DISK_WARN_BYTES = 1 * 1024 * 1024 * 1024; // 1 GB

// Display
export const DESCRIPTION_TRUNCATION = 50;
