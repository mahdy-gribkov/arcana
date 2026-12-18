import { readSkillContent } from "./installed.js";

/**
 * The one token estimate: about 4 bytes of UTF-8 text per token. A rough rule for English prose
 * and code, used only to compare skills and budgets, never to bill or truncate.
 */
const BYTES_PER_TOKEN = 4;

export function estimateTokens(bytes: number): number {
  return Math.ceil(bytes / BYTES_PER_TOKEN);
}

/** Tokens and KB of the text an agent loads for an installed skill (SKILL.md, references, rules). */
export function skillTokenEstimate(skillName: string): { tokens: number; kb: number } {
  const bytes = readSkillContent(skillName)?.bytes ?? 0;
  return { tokens: estimateTokens(bytes), kb: Math.round(bytes / 1024) };
}
