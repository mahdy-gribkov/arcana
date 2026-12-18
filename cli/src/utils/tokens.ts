/**
 * The one token estimate: about 4 bytes of UTF-8 text per token. A rough rule for English prose
 * and code, used only to compare skills and budgets, never to bill or truncate.
 */
const BYTES_PER_TOKEN = 4;

export function estimateTokens(bytes: number): number {
  return Math.ceil(bytes / BYTES_PER_TOKEN);
}
