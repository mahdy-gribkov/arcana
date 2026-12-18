/**
 * A command's parsed --json output in tests. Every key and index gives another node, arrays keep their
 * methods, and leaves are compared through expect, so tests read the output without casting each field.
 */
type JsonTree = { readonly [key: string]: JsonTree } & readonly JsonTree[];

export function parseJson(raw: unknown): JsonTree {
  if (typeof raw !== "string") throw new TypeError(`expected JSON text, got ${typeof raw}`);
  return JSON.parse(raw) as JsonTree;
}
