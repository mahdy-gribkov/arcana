import { registerRule } from "../engine.js";

/** One compiler diagnostic: `file.ts(3,5): error TS2322: ...` or `file.ts:3:5 - error TS2322: ...`. */
const DIAGNOSTIC_RE = /^(.+?\.[cm]?tsx?)(?:\((\d+),(\d+)\)|:(\d+):(\d+))\s*[:-]\s*(error|warning)\s+TS\d+/;

registerRule({
  name: "tsc-errors",
  tools: ["tsc", "typescript"],
  compress(lines: string[]): string[] {
    // Group diagnostics by file. Every diagnostic is kept with its indented continuation lines;
    // only source excerpts (pretty mode) and blank lines are dropped.
    if (!lines.some((l) => DIAGNOSTIC_RE.test(l.trim()))) return lines;

    const byFile = new Map<string, string[][]>();
    let current: string[] | null = null;
    let summary = "";

    for (const line of lines) {
      const trimmed = line.trim();
      const match = trimmed.match(DIAGNOSTIC_RE);
      if (match) {
        const file = match[1]!;
        current = [trimmed];
        if (!byFile.has(file)) byFile.set(file, []);
        byFile.get(file)!.push(current);
      } else if (/^Found \d+ errors?/.test(trimmed)) {
        summary = trimmed;
        current = null;
      } else if (current && /^\s{2,}\S/.test(line) && !/^\s*\d+\s/.test(line) && !/^\s*~+\s*$/.test(line)) {
        current.push(`  ${trimmed}`);
      } else if (trimmed === "") {
        current = null;
      }
    }

    const result: string[] = [];
    for (const [file, diags] of byFile) {
      result.push(`${file} (${diags.length} error${diags.length > 1 ? "s" : ""}):`);
      for (const diag of diags) result.push(...diag.map((l) => `  ${l}`));
    }
    if (summary) result.push(summary);
    return result;
  },
});
