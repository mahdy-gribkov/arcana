import type { SkillInfo, SkillFile } from "../types.js";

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

export abstract class Provider {
  abstract readonly name: string;
  abstract readonly displayName: string;

  abstract list(): Promise<SkillInfo[]>;
  abstract fetch(skillName: string): Promise<SkillFile[]>;

  /** Substring match on name, description and tags; with no hit, names within edit distance 3. */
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
    // Default no-op. Subclasses with caching should override.
  }

  async info(skillName: string): Promise<SkillInfo | null> {
    const skills = await this.list();
    return skills.find((s) => s.name === skillName) ?? null;
  }
}
