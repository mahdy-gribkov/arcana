import { describe, it, expect } from "vitest";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { COMMANDS } from "./command-defs.js";
import { loadCatalog } from "./mcp/catalog.js";
import { registerTools } from "./mcp/tools.js";
import type { McpServer } from "@modelcontextprotocol/server";

// Regression: the README advertised 74 skills and commands that do not exist (hook, snapshot,
// trim, benchmark, profile, team) long after the code changed.
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const readme = readFileSync(join(ROOT, "README.md"), "utf-8");
const skills = readdirSync(join(ROOT, "skills"), { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(join(ROOT, "skills", d.name, "SKILL.md")))
  .map((d) => d.name);
const commandNames = new Set(COMMANDS.map((c) => c.command.split(" ")[0]!));

/** `arcana <word>` where a reader would type it: fenced code blocks and inline code spans, at the start of a command. */
function invokedCommands(markdown: string): string[] {
  const fenced = [...markdown.matchAll(/```[^\n]*\n([\s\S]*?)```/g)].map((m) => m[1]!);
  const prose = markdown.replace(/```[\s\S]*?```/g, "");
  const inline = [...prose.matchAll(/`([^`\n]+)`/g)].map((m) => m[1]!);
  return [...fenced, ...inline].flatMap((code) =>
    [...code.matchAll(/(?:^|[\s$|&;(])arcana ([a-z][a-z-]*)/gm)].map((m) => m[1]!),
  );
}

describe("README matches the code", () => {
  // Every release before 6.0.0 is deprecated on npm (npm deprecate run 2026-12-19; npm view @sporesec/arcana@5.1.0 deprecated).
  it("SECURITY.md states the npm deprecation of the versions before 6.0.0 as done", () => {
    const security = readFileSync(join(ROOT, "SECURITY.md"), "utf-8").replace(/\s+/g, " ");
    expect(security).toContain("Versions before 6.0.0 are unsupported and are deprecated on npm.");
    expect(security).not.toContain("will be deprecated");
  });

  it("states the exit codes the code uses: 2 only for a question with no terminal", () => {
    expect(readme.replace(/\s+/g, " ")).toContain(
      "Exit codes: 0 success; 1 failure, invalid input or a declined question; 2 a question with no terminal to answer it",
    );
    const srcDir = join(ROOT, "cli", "src");
    const sources = readdirSync(srcDir, { recursive: true, encoding: "utf-8" })
      .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))
      .map((f) => readFileSync(join(srcDir, f), "utf-8"));
    const exitTwo = sources.flatMap((code) =>
      [...code.matchAll(/new CliError\([^;]*?"(\w+)",\s*2\b/g)].map((m) => m[1]),
    );
    expect(exitTwo).toEqual(["NO_TTY"]);
    expect(sources.some((code) => /process\.exit(?:Code\s*=\s*|\()2\b/.test(code))).toBe(false);
  });

  it("names every skill and states the real count", () => {
    expect(skills.filter((name) => !readme.includes(`\`${name}\``))).toEqual([]);
    expect(readme).toContain(`${skills.length} focused, tested skills`);
    expect(readme).toContain(`badge/Skills-${skills.length}-`);
  });

  it("shows only registered commands", () => {
    const shown = invokedCommands(readme);
    expect(shown.length).toBeGreaterThan(5);
    expect(shown.filter((name) => !commandNames.has(name))).toEqual([]);
  });

  it("lists every registered command, so a command added to the CLI is documented", () => {
    const listed = new Set([...readme.matchAll(/`([a-z][a-z-]*)(?: \[[^\]`]*\])?`/g)].map((m) => m[1]!));
    expect([...commandNames].filter((name) => !listed.has(name))).toEqual([]);
  });

  it("names exactly the tools the MCP server registers", async () => {
    const registered: string[] = [];
    const server = { registerTool: (name: string) => registered.push(name) } as unknown as McpServer;
    registerTools(server, await loadCatalog(join(ROOT, "skills")), () => {});
    const documented = [...readme.matchAll(/^\| `([a-z_]+)` \|/gm)].map((m) => m[1]!).filter((n) => n.includes("_"));
    expect(documented.sort()).toEqual(registered.sort());
  });

  it("reads commands from code only, so prose like 'arcana skills' is not a command", () => {
    const sample =
      "Arcana keeps arcana skills small.\n\n```bash\narcana install ts-dev  # then\n$ arcana curate\n```\nRun `arcana doctor`.";
    expect(invokedCommands(sample)).toEqual(["install", "curate", "doctor"]);
  });
});
