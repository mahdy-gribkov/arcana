import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const CLI = fileURLToPath(new URL("../..", import.meta.url));
/** Bare modules the server may load. Anything else (node:http, node:child_process, node:net...) fails. */
const ALLOWED_BARE =
  /^(?:node:(?:fs|path|crypto|url|module)|zod|yaml|@modelcontextprotocol\/server(?:\/stdio|\/ext\/skills(?:\/node)?)?)$/;
/** Write, exec and network calls; none may appear in the built server's own files (comments may name them). */
const FORBIDDEN =
  /\b(?:writeFile|appendFile|mkdir|rm|unlink|rename|createWriteStream|copyFile|symlink|chmod|chown|truncate|spawn|exec|execFile|fork|fetch|XMLHttpRequest|WebSocket|atomicWrite)\w*\s*\(/;
const IMPORT = /(?:^|\n)\s*(?:import|export)\s[^;]*?from\s+"([^"]+)"|import\("([^"]+)"\)/g;

let out: string;
beforeAll(() => {
  out = mkdtempSync(join(tmpdir(), "arcana-guard-"));
  execFileSync(join(CLI, "node_modules/.bin/tsc"), ["-p", "tsconfig.build.json", "--outDir", out], { cwd: CLI });
}, 60_000);
afterAll(() => rmSync(out, { recursive: true, force: true }));

/** Every built file reachable from `entry` through relative imports, plus the bare modules they load. */
function graph(entry: string): { files: Map<string, string>; bare: Set<string> } {
  const files = new Map<string, string>();
  const bare = new Set<string>();
  const queue = [resolve(out, entry)];
  for (let file = queue.pop(); file; file = queue.pop()) {
    if (files.has(file)) continue;
    const text = readFileSync(file, "utf-8");
    files.set(file, text);
    for (const m of text.matchAll(IMPORT)) {
      const spec = (m[1] ?? m[2])!;
      if (spec.startsWith(".")) queue.push(resolve(dirname(file), spec));
      else bare.add(spec);
    }
  }
  return { files, bare };
}

describe("the built MCP server", () => {
  it("imports no network, exec or write module and calls no write API", () => {
    const { files, bare } = graph("mcp/server.js");
    expect([...files.keys()].map((f) => relative(out, f)).sort()).toEqual([
      "constants.js",
      "mcp/catalog.js",
      "mcp/recommend.js",
      "mcp/server.js",
      "mcp/tools.js",
      "utils/bundle.js",
      "utils/frontmatter.js",
      "utils/scoring.js",
      "utils/stack-tags.js",
      "utils/tokens.js",
      "utils/validate.js",
    ]);
    expect([...bare].filter((b) => !ALLOWED_BARE.test(b))).toEqual([]);
    const hits = [...files].flatMap(([f, text]) => {
      const m = FORBIDDEN.exec(text);
      return m ? [`${relative(out, f)}: ${m[0]}`] : [];
    });
    expect(hits).toEqual([]);
  });

  it("the guard catches a write call and a network module", () => {
    expect(FORBIDDEN.test("fs.writeFileSync(p, x)")).toBe(true);
    expect(FORBIDDEN.test("await fetch(url)")).toBe(true);
    expect(FORBIDDEN.test("never bill or truncate.")).toBe(false);
    expect(ALLOWED_BARE.test("node:http")).toBe(false);
    expect(ALLOWED_BARE.test("node:child_process")).toBe(false);
  });
});
