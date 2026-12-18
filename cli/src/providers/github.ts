import path from "node:path";
import { Provider } from "./base.js";
import type { SkillInfo, SkillFile } from "../types.js";
import { httpGet } from "../utils/http.js";
import { printWarning } from "../utils/ui.js";
import { validateSlug } from "../utils/validate.js";
import { parallelMap } from "../utils/parallel.js";
import { readCache, writeCache, clearCacheFile } from "../utils/cache.js";
import { OFFICIAL_REPO_SLUG, SKILL_NAME_REGEX } from "../constants.js";
import { extractFrontmatter, parseFrontmatter } from "../utils/frontmatter.js";

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0) as number[]);
  for (let i = 0; i <= m; i++) dp[i]![0] = i;
  for (let j = 0; j <= n; j++) dp[0]![j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i]![j] = Math.min(dp[i - 1]![j]! + 1, dp[i]![j - 1]! + 1, dp[i - 1]![j - 1]! + cost);
    }
  }
  return dp[m]![n]!;
}

interface GitHubTreeItem {
  path: string;
  type: string;
  url: string;
}

export { validateSlug } from "../utils/validate.js";

/** One skill read from a marketplace entry; description is undefined until read from its SKILL.md. */
interface MarketplaceEntry {
  name: string;
  description: string | undefined;
  version: string;
  tags?: string[];
  conflicts?: string[];
  companions?: string[];
  author?: string;
  bundle?: { name: string; description: string };
}

const BUNDLE_SKILL_PATH = /^\.\/skills\/([^/]+)\/?$/;

function stringArray(v: unknown): string[] | undefined {
  return Array.isArray(v) && v.every((x) => typeof x === "string") ? v : undefined;
}

/**
 * Parse one marketplace.json plugin entry into the skills it serves, or null when it is malformed.
 * Two shapes: a single skill (Arcana: name, description, tags, metadata.arcana) and a bundle
 * (anthropics/skills: `skills: ["./skills/<name>", ...]`). version is optional in the Claude Code
 * marketplace format, so a missing one falls back to metadata.version, then "0.0.0".
 */
function parseEntry(plugin: unknown, releaseVersion: string | undefined): MarketplaceEntry[] | null {
  if (plugin === null || typeof plugin !== "object") return null;
  const p = plugin as Record<string, unknown>;
  if (typeof p.name !== "string" || typeof p.description !== "string") return null;
  if (p.version !== undefined && typeof p.version !== "string") return null;
  const version = (p.version as string | undefined) ?? releaseVersion ?? "0.0.0";
  const author = (p.author as { name?: unknown } | undefined)?.name;
  const authorName = typeof author === "string" ? author : undefined;

  if (p.skills !== undefined) {
    const paths = stringArray(p.skills);
    if (!paths) return null;
    const names = paths.map((path) => BUNDLE_SKILL_PATH.exec(path)?.[1]);
    if (names.length === 0 || names.some((n) => n === undefined || !SKILL_NAME_REGEX.test(n))) return null;
    return names.map((name) => ({
      name: name!,
      description: undefined,
      version,
      author: authorName,
      bundle: { name: p.name as string, description: p.description as string },
    }));
  }

  const arcana = (p.metadata as { arcana?: { conflicts?: unknown; companions?: unknown } } | undefined)?.arcana;
  return [
    {
      name: p.name,
      description: p.description,
      version,
      tags: stringArray(p.tags),
      conflicts: stringArray(arcana?.conflicts),
      companions: stringArray(arcana?.companions),
      author: authorName,
    },
  ];
}

export class GitHubProvider extends Provider {
  readonly name: string;
  readonly displayName: string;
  private owner: string;
  private repo: string;
  private branch: string;
  private cache: SkillInfo[] | null = null;
  private treeCache: GitHubTreeItem[] | null = null;

  constructor(owner: string, repo: string, opts?: { name?: string; displayName?: string; branch?: string }) {
    super();
    validateSlug(owner, "owner");
    validateSlug(repo, "repo");
    const branch = opts?.branch ?? "main";
    if (opts?.branch) validateSlug(branch, "branch");
    this.owner = owner;
    this.repo = repo;
    this.branch = branch;
    this.name = opts?.name ?? `${owner}/${repo}`;
    this.displayName = opts?.displayName ?? `${owner}/${repo}`;
  }

  private parseJSON<T>(raw: string, context: string): T {
    try {
      return JSON.parse(raw) as T;
    } catch {
      throw new Error(`Failed to parse response from ${context}. The server may be down or returned invalid data.`);
    }
  }

  private get cacheKey(): string {
    return `${this.owner}-${this.repo}-${this.branch}`;
  }

  async list(): Promise<SkillInfo[]> {
    if (this.cache) return this.cache;

    // Check disk cache
    const cached = readCache<SkillInfo[]>(this.cacheKey);
    if (cached) {
      this.cache = cached;
      return this.cache;
    }

    const base = `https://raw.githubusercontent.com/${this.owner}/${this.repo}/${this.branch}`;
    const { body: raw } = await httpGet(`${base}/.claude-plugin/marketplace.json`);
    const data = this.parseJSON<{ plugins?: unknown; metadata?: { version?: unknown } }>(
      raw,
      `${this.name}/marketplace.json`,
    );

    if (!data.plugins || !Array.isArray(data.plugins)) {
      throw new Error(`Invalid marketplace.json in ${this.name}: missing plugins array`);
    }

    const releaseVersion = typeof data.metadata?.version === "string" ? data.metadata.version : undefined;
    const entries: MarketplaceEntry[] = [];
    let skipped = 0;
    for (const plugin of data.plugins as unknown[]) {
      const parsed = parseEntry(plugin, releaseVersion);
      if (parsed) entries.push(...parsed);
      else skipped++;
    }

    // A bundle entry lists skill folders without their descriptions: read each SKILL.md frontmatter.
    const described = await parallelMap(
      entries,
      async (e) => {
        if (e.description !== undefined) return e;
        try {
          const { body } = await httpGet(`${base}/skills/${e.name}/SKILL.md`);
          const fm = extractFrontmatter(body);
          return { ...e, description: (fm && parseFrontmatter(fm.raw)?.description) || e.bundle!.description };
        } catch {
          // The skill stays listed; install fetches the files and reports a real failure there.
          return { ...e, description: e.bundle!.description };
        }
      },
      6,
    );

    const isOfficial = `${this.owner}/${this.repo}` === OFFICIAL_REPO_SLUG;
    const seen = new Set<string>();
    this.cache = [];
    for (const e of described) {
      if (seen.has(e.name)) continue;
      seen.add(e.name);
      this.cache.push({
        name: e.name,
        description: e.description!,
        version: e.version,
        source: this.name,
        repo: `https://github.com/${this.owner}/${this.repo}`,
        tags: e.tags,
        conflicts: e.conflicts,
        companions: e.companions,
        // Trust comes from where the skill is served, never from a flag the manifest sets on itself.
        verified: isOfficial,
        author: e.author,
      });
    }

    if (skipped > 0) {
      printWarning(
        `${skipped} malformed ${skipped === 1 ? "entry" : "entries"} in ${this.name}/marketplace.json skipped`,
      );
    }

    // An empty list is never cached: a format this version cannot read must not hide skills for a day.
    if (this.cache.length > 0) writeCache(this.cacheKey, this.cache);

    return this.cache;
  }

  private async getTree(): Promise<GitHubTreeItem[]> {
    if (this.treeCache) return this.treeCache;

    const treeUrl = `https://api.github.com/repos/${this.owner}/${this.repo}/git/trees/${this.branch}?recursive=1`;
    const { body: raw } = await httpGet(treeUrl);
    const tree = this.parseJSON<{ tree: GitHubTreeItem[]; truncated?: boolean }>(raw, `${this.name}/tree`);
    // A truncated listing would silently drop files from a skill; refuse it instead.
    if (tree.truncated) throw new Error(`The file list of ${this.name} at ${this.branch} is too large for one GitHub read.`);
    this.treeCache = tree.tree;
    return this.treeCache;
  }

  async fetch(skillName: string): Promise<SkillFile[]> {
    validateSlug(skillName, "skill name");

    const tree = await this.getTree();

    const prefix = `skills/${skillName}/`;
    // evals/ holds the skill's test cases for claude plugin eval; agents never read them.
    const devOnly = `${prefix}evals/`;
    const files = tree.filter(
      (item) => item.path.startsWith(prefix) && !item.path.startsWith(devOnly) && item.type === "blob",
    );

    if (files.length === 0) {
      throw new Error(`Skill "${skillName}" not found in ${this.name}`);
    }

    const results = await parallelMap(
      files,
      async (file) => {
        const relativePath = file.path.slice(prefix.length);
        if (relativePath.includes("..") || path.isAbsolute(relativePath)) {
          return null;
        }
        const contentUrl = `https://raw.githubusercontent.com/${this.owner}/${this.repo}/${this.branch}/${file.path}`;
        try {
          const { body: content } = await httpGet(contentUrl);
          return { path: relativePath, content } as SkillFile;
        } catch (err) {
          throw new Error(
            `Failed to fetch file "${relativePath}" for skill "${skillName}": ${err instanceof Error ? err.message : String(err)}`,
            { cause: err },
          );
        }
      },
      6,
    );

    return results.filter((r): r is SkillFile => r !== null);
  }

  async search(query: string): Promise<SkillInfo[]> {
    const all = await this.list();
    const q = query.toLowerCase();
    const exact = all.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q) ||
        s.tags?.some((t) => t.toLowerCase().includes(q)),
    );
    if (exact.length > 0) return exact;

    // Fuzzy fallback: match skills where Levenshtein distance to name <= 3
    // Skip fuzzy matching for very short queries (too many false positives)
    if (q.length < 3) return [];
    return all.filter((s) => levenshtein(q, s.name.toLowerCase()) <= 3);
  }

  clearCache(): void {
    this.cache = null;
    this.treeCache = null;
    clearCacheFile(this.cacheKey);
  }
}
