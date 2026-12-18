import { existsSync, writeFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, dirname } from "node:path";
import * as p from "@clack/prompts";
import chalk from "chalk";
import { renderBanner } from "../utils/help.js";
import { confirm } from "../utils/prompt.js";
import { detectProjectContext } from "../utils/project-context.js";

type ToolName = "claude" | "cursor" | "codex" | "gemini" | "antigravity" | "windsurf" | "aider";

interface ProjectInfo {
  name: string;
  type: string;
  lang: string;
}

export function detectProject(cwd: string): ProjectInfo {
  const ctx = detectProjectContext(cwd);
  return { name: ctx.name, type: ctx.type, lang: ctx.lang };
}

/**
 * Where each tool shows it is in use: a config file in the project, or its per-user folder in the home directory.
 * Home markers are the folders each tool creates on first run.
 */
const TOOL_MARKERS: Record<ToolName, { project: string[]; home: string[] }> = {
  claude: { project: ["CLAUDE.md", ".claude"], home: [".claude"] },
  cursor: { project: [".cursor", ".cursorrules"], home: [".cursor"] },
  codex: { project: ["AGENTS.md"], home: [".codex"] },
  gemini: { project: ["GEMINI.md", ".gemini"], home: [".gemini"] },
  antigravity: { project: ["AGENT.md", ".agent"], home: [join(".gemini", "antigravity")] },
  windsurf: { project: [".windsurfrules", ".windsurf"], home: [join(".codeium", "windsurf")] },
  aider: { project: [".aider.conf.yml"], home: [".aider.conf.yml"] },
};

/** Detect which AI tools are in use for this project or for this user. */
export function detectInstalledTools(cwd: string, home: string = homedir()): ToolName[] {
  return (Object.keys(TOOL_MARKERS) as ToolName[]).filter(
    (tool) =>
      TOOL_MARKERS[tool].project.some((m) => existsSync(join(cwd, m))) ||
      TOOL_MARKERS[tool].home.some((m) => existsSync(join(home, m))),
  );
}

function claudeTemplate(proj: ProjectInfo): string {
  return `# CLAUDE.md - ${proj.name}

## Project
- **Type:** ${proj.type}
- **Language:** ${proj.lang}

## Skills
Read .arcana/active.md: the skills curated for this project by \`arcana curate\`.
Full index at ~/.agents/skills/_index.md (\`arcana index\`).
Run \`arcana curate\` to refresh after project changes.
Run \`arcana load <skill>\` for additional skills on demand.

## Coding Preferences
- Follow existing patterns in the codebase
- Handle errors explicitly
- Use meaningful variable names, no abbreviations

## Build & Test
<!-- Add build/test commands so Claude can verify changes -->
<!-- Example: npm test, go test ./..., pytest -->

## Project Structure
<!-- Describe your project structure here -->
`;
}

function cursorTemplate(proj: ProjectInfo): string {
  return `---
description: Project conventions for ${proj.name}
globs:
---

# ${proj.name} (${proj.type})

## Language
${proj.lang}

## Coding Standards
- Follow existing patterns in the codebase
- Handle errors explicitly
- Use meaningful variable names
`;
}

function codexTemplate(proj: ProjectInfo): string {
  return `# AGENTS.md - ${proj.name}

## Project
Type: ${proj.type} | Language: ${proj.lang}

## Skills
Read .arcana/active.md: the skills curated for this project by \`arcana curate\`.
Full index at ~/.agents/skills/_index.md (\`arcana index\`).
Run \`arcana curate\` to refresh. Run \`arcana load <skill>\` for on-demand loading.

## Guidelines
- Follow existing patterns in the codebase
- Handle errors explicitly
- Use meaningful variable names
`;
}

function geminiTemplate(proj: ProjectInfo): string {
  return `# GEMINI.md - ${proj.name}

## Project Context
This is a ${proj.type} project using ${proj.lang}.

## Project Files
<!-- List key files and directories so Gemini can navigate the codebase -->
<!-- Example: src/ - main source, tests/ - test files -->

## Instructions
- Follow existing patterns in the codebase
- Handle errors explicitly
- Use meaningful variable names
`;
}

function antigravityTemplate(proj: ProjectInfo): string {
  return `# Antigravity - ${proj.name}

## Project Context
This is a ${proj.type} project using ${proj.lang}.
Antigravity workspace: \`.agent/\` (rules, workflows, skills)

## Project Files
<!-- List key files and directories so the agent can navigate the codebase -->
<!-- Example: src/ - main source, tests/ - test files -->

## Instructions
- Follow existing patterns in the codebase
- Handle errors explicitly
- Use meaningful variable names
`;
}

function windsurfTemplate(proj: ProjectInfo): string {
  return `# Windsurf Cascades Rules - ${proj.name}

Project: ${proj.name} (${proj.type})
Language: ${proj.lang}

## Rules
- Follow existing patterns in the codebase
- Handle errors explicitly
- Use meaningful variable names
- Always explain changes before applying them
`;
}

function conventionsTemplate(proj: ProjectInfo): string {
  return `# Conventions - ${proj.name}

- Follow existing patterns in the codebase
- Handle errors explicitly
- Use meaningful variable names
`;
}

/** Only documented .aider.conf.yml keys: load the conventions file read-only, and leave commits to the user. */
function aiderTemplate(_proj: ProjectInfo): string {
  return `# Aider configuration (https://aider.chat/docs/config/aider_conf.html)
read: CONVENTIONS.md
auto-commits: false
`;
}

type Template = (p: ProjectInfo) => string;

const TOOL_FILES: Record<ToolName, { label: string; files: { path: string; template: Template }[] }> = {
  claude: { label: "Claude Code", files: [{ path: "CLAUDE.md", template: claudeTemplate }] },
  cursor: { label: "Cursor", files: [{ path: join(".cursor", "rules", "project.mdc"), template: cursorTemplate }] },
  codex: { label: "Codex CLI", files: [{ path: "AGENTS.md", template: codexTemplate }] },
  gemini: { label: "Gemini CLI", files: [{ path: "GEMINI.md", template: geminiTemplate }] },
  antigravity: { label: "Antigravity", files: [{ path: "AGENT.md", template: antigravityTemplate }] },
  windsurf: { label: "Windsurf", files: [{ path: ".windsurfrules", template: windsurfTemplate }] },
  aider: {
    label: "Aider",
    files: [
      { path: "CONVENTIONS.md", template: conventionsTemplate },
      { path: ".aider.conf.yml", template: aiderTemplate },
    ],
  },
};

const TOOL_NAMES = Object.keys(TOOL_FILES) as ToolName[];

export const SKILL_SUGGESTIONS: Record<string, string[]> = {
  Go: ["go-dev", "testing", "security-review"],
  Rust: ["testing", "security-review"],
  Python: ["python-best-practices", "testing", "security-review"],
  "Next.js": ["ts-dev", "nextjs-16", "tailwind-css", "performance-optimization", "security-review"],
  React: ["ts-dev", "tailwind-css", "accessibility-wcag", "testing"],
  "Node.js": ["ts-dev", "api-design", "testing", "security-review"],
};

export const SKILL_SUGGESTIONS_DEFAULT = ["codebase-analysis", "security-review", "testing", "git-workflow"];

/**
 * Pick the tools to write config for. --tool <name> or --tool all decide directly. Without --tool, a terminal
 * session is asked (detected tools preselected) and --yes takes the detected tools; a non-interactive run
 * with neither writes nothing and says how to choose. Returns null when nothing should be written.
 */
async function chooseTools(
  opts: { tool?: string; yes?: boolean },
  cwd: string,
  interactive: boolean,
): Promise<ToolName[] | null> {
  if (opts.tool === "all") return TOOL_NAMES;
  if (opts.tool) {
    if (opts.tool in TOOL_FILES) return [opts.tool as ToolName];
    p.cancel(`Unknown tool: ${opts.tool}. Valid: ${TOOL_NAMES.join(", ")}, all`);
    process.exitCode = 1;
    return null;
  }

  const detected = detectInstalledTools(cwd);
  if (opts.yes && detected.length > 0) return detected;
  if (!interactive) {
    p.log.warn(
      `No --tool given${detected.length > 0 ? ` (detected: ${detected.join(", ")})` : ""}. Nothing was written.\n` +
        `Choose with: arcana init --tool <${TOOL_NAMES.join("|")}|all>`,
    );
    process.exitCode = 1;
    return null;
  }

  const picked = await p.multiselect({
    message: "Write config for which tools? (detected tools are preselected)",
    options: TOOL_NAMES.map((t) => ({ value: t, label: TOOL_FILES[t].label })),
    initialValues: detected,
    required: false,
  });
  if (p.isCancel(picked)) {
    p.cancel("Cancelled");
    process.exitCode = 1;
    return null;
  }
  if (picked.length === 0) {
    p.log.info("No tools selected. Nothing was written.");
    return null;
  }
  return picked;
}

/** Write each missing config file for the chosen tools; existing files are never overwritten. */
function writeToolFiles(tools: ToolName[], cwd: string, proj: ProjectInfo): void {
  let created = 0;
  let skipped = 0;
  for (const tool of tools) {
    const entry = TOOL_FILES[tool];
    for (const file of entry.files) {
      const fullPath = join(cwd, file.path);
      if (existsSync(fullPath)) {
        p.log.info(`Skip ${file.path} (already exists)`);
        skipped++;
        continue;
      }
      try {
        mkdirSync(dirname(fullPath), { recursive: true });
        writeFileSync(fullPath, file.template(proj), { encoding: "utf-8", flag: "wx" });
      } catch (err) {
        p.log.warn(`Failed to create ${file.path}: ${err instanceof Error ? err.message : String(err)}`);
        continue;
      }
      p.log.success(`Created ${chalk.cyan(file.path)} (${entry.label})`);
      created++;
    }
  }
  if (created > 0) p.log.info(`${created} file${created > 1 ? "s" : ""} created. Edit them to match your project.`);
  if (skipped > 0) p.log.info(`${skipped} skipped (already exist)`);
}

export async function initCommand(opts: { tool?: string; yes?: boolean }): Promise<void> {
  console.log(renderBanner());
  console.log();
  p.intro(chalk.bold("Initialize arcana"));

  const cwd = process.cwd();
  const proj = detectProject(cwd);
  const interactive = Boolean(process.stdin.isTTY && process.stdout.isTTY);

  p.log.step(`Project detected: ${chalk.cyan(proj.name)} (${proj.type})`);

  const tools = await chooseTools(opts, cwd, interactive);
  if (!tools) return;

  // Every question is answered before anything is written, so a run without a terminal and without
  // --yes fails (exit 2, from confirm) with the project untouched.
  const hint = "Pass --yes to accept the defaults (curate now, no MCP server).";
  const doCurate = await confirm("Curate skills for this project now? (writes .arcana/active.md)", {
    yes: opts.yes,
    initialValue: true,
    hint,
  });
  const doMcp = await confirm("Add the Context7 MCP server to Claude Code? (live library docs)", {
    yes: opts.yes,
    initialValue: false,
    hint,
  });

  writeToolFiles(tools, cwd, proj);

  const suggestions = SKILL_SUGGESTIONS[proj.type] || SKILL_SUGGESTIONS_DEFAULT;
  p.note(suggestions.map((s) => `arcana install ${s}`).join("\n"), "Recommended skills");

  if (doCurate) {
    const { curateForContext } = await import("./curate.js");
    const { writeActiveFile } = await import("../utils/active.js");
    const result = curateForContext(cwd, {});
    if (result.selected.length === 0) {
      p.log.info("No installed skill fits this project yet. Run arcana curate after installing skills.");
    } else {
      writeActiveFile(cwd, result);
      p.log.success(`Curated ${result.selected.length} skills (${result.totalTokens.toLocaleString()} tokens)`);
    }
  }

  if (doMcp) {
    const { installMcpServer } = await import("../mcp/install.js");
    const result = installMcpServer("context7", "claude", cwd);
    if (result.installed) p.log.success(`Context7 MCP configured in ${result.path}`);
    else p.log.warn(`MCP setup: ${result.error}`);
  }

  p.outro(`Next: ${chalk.cyan("arcana install <skill>")} or ${chalk.cyan("arcana install --all")}`);
}
