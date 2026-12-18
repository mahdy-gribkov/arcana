/**
 * Output compression engine (RTK concept).
 * 4-stage pipeline: filter -> group -> truncate -> dedup
 */

import { estimateTokens } from "../utils/tokens.js";

export interface CompressRule {
  name: string;
  /** Tool names this rule applies to (e.g. "git", "npm") */
  tools: string[];
  /** Apply compression to lines of output */
  compress(lines: string[]): string[];
}

const rules: CompressRule[] = [];

export function registerRule(rule: CompressRule): void {
  rules.push(rule);
}

/** Strip ANSI CSI sequences (colors, cursor moves, line clears). */
function stripAnsi(str: string): string {
  // eslint-disable-next-line no-control-regex
  return str.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "");
}

/**
 * Stage 1: Filter - drop terminal animation, never content. A line redrawn with carriage returns
 * keeps only its final frame; a line whose first glyph is a spinner frame (Braille, or the
 * quarter circles @clack/prompts draws) is dropped; a
 * line that is only a duration is dropped. Lines starting with "-", "/", "|" or "\\" are content
 * (ls -l, paths, tables, diffs) and stay.
 */
function filterLines(lines: string[]): string[] {
  const out: string[] = [];
  for (const raw of lines) {
    const line = raw.replace(/\r+$/, "").split("\r").pop()!;
    const clean = stripAnsi(line).trim();
    if (/^[\u2800-\u28ff\u25d0-\u25d3]/.test(clean)) continue;
    if (/^\d+(\.\d+)?\s*(ms|s|sec|seconds)$/.test(clean)) continue;
    out.push(line);
  }
  return out;
}

/** A commit hash: 7 to 40 hex characters with at least one letter and one digit. */
const HASH_RE = /\b(?=[0-9a-f]*[a-f])(?=[0-9a-f]*\d)[0-9a-f]{7,40}\b/g;
const TIME_RE = /\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?/g;

/**
 * Stage 2: Group - collapse runs of consecutive lines that are identical once timestamps and
 * commit hashes are masked. Other numbers are kept, so two errors at different lines stay two lines.
 */
function groupLines(lines: string[]): string[] {
  const result: string[] = [];
  let lastPattern: string | null = null;
  let count = 0;

  const flush = (): void => {
    if (count > 1) result.push(`  ... (${count}x similar)`);
  };

  for (const line of lines) {
    const pattern = stripAnsi(line).replace(TIME_RE, "<time>").replace(HASH_RE, "<hash>").trim();
    if (pattern === lastPattern && pattern !== "" && count < 100) {
      count++;
    } else {
      flush();
      result.push(line);
      lastPattern = pattern;
      count = 1;
    }
  }
  flush();
  return result;
}

/** Stage 3: Truncate - cap output length */
function truncateLines(lines: string[], maxLines: number): string[] {
  if (lines.length <= maxLines) return lines;
  const head = lines.slice(0, Math.floor(maxLines * 0.6));
  const tail = lines.slice(-Math.floor(maxLines * 0.3));
  const omitted = lines.length - head.length - tail.length;
  return [...head, `\n... ${omitted} lines omitted ...\n`, ...tail];
}

/** Stage 4: Dedup - collapse consecutive blank lines */
function dedupBlanks(lines: string[]): string[] {
  const result: string[] = [];
  let lastBlank = false;
  for (const line of lines) {
    const isBlank = stripAnsi(line).trim() === "";
    if (isBlank && lastBlank) continue;
    result.push(line);
    lastBlank = isBlank;
  }
  return result;
}

/** Run the full 4-stage compression pipeline. */
export function compress(input: string, tool?: string, maxLines = 80): string {
  // A final newline ends the last line; it is put back after the rules so output stays line-terminated.
  const terminated = input.endsWith("\n");
  let lines = (terminated ? input.slice(0, -1) : input).split("\n");

  // Apply tool-specific rules first
  if (tool) {
    const matching = rules.filter((r) => r.tools.includes(tool));
    for (const rule of matching) {
      lines = rule.compress(lines);
    }
  }

  // Generic pipeline
  lines = filterLines(lines);
  lines = groupLines(lines);
  lines = truncateLines(lines, maxLines);
  lines = dedupBlanks(lines);

  return lines.join("\n") + (terminated ? "\n" : "");
}

/** Calculate compression stats. */
export function compressionStats(
  original: string,
  compressed: string,
): {
  originalTokens: number;
  compressedTokens: number;
  savedTokens: number;
  savedPct: number;
} {
  const originalTokens = estimateTokens(Buffer.byteLength(original, "utf-8"));
  const compressedTokens = estimateTokens(Buffer.byteLength(compressed, "utf-8"));
  const savedTokens = originalTokens - compressedTokens;
  const savedPct = originalTokens > 0 ? Math.round((savedTokens / originalTokens) * 100) : 0;
  return { originalTokens, compressedTokens, savedTokens, savedPct };
}
