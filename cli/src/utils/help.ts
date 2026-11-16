import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import * as p from "@clack/prompts";
import chalk from "chalk";
import { ui, BRAND_HEX, BRAND_LABEL_HEX } from "./ui.js";
import { getGroupedCommands } from "../command-defs.js";
import { OFFICIAL_REPO_SLUG, SPORESEC_TALK_URL } from "../constants.js";

/* v8 ignore start */
const noColor = !!(process.env.NO_COLOR || process.env.TERM === "dumb");

function shade(hex: string, text: string): string {
  if (noColor) return text;
  return chalk.hex(hex)(text);
}

// SporeSec design system v2 lime ramp, light to deep (lime-450, lime-400, lime-500, lime-800).
const BANNER_HEXES = ["#C6EE74", "#B5E655", "#B5E655", "#9FD13F", "#9FD13F", "#5E8F12"];

// The SporeSec wordmark comes first; the tool name is a small label under it (one banner for every SporeSec CLI).
const BANNER_LINES = [
  "███████╗██████╗  ██████╗ ██████╗ ███████╗███████╗███████╗ ██████╗",
  "██╔════╝██╔══██╗██╔═══██╗██╔══██╗██╔════╝██╔════╝██╔════╝██╔════╝",
  "███████╗██████╔╝██║   ██║██████╔╝█████╗  ███████╗█████╗  ██║     ",
  "╚════██║██╔═══╝ ██║   ██║██╔══██╗██╔══╝  ╚════██║██╔══╝  ██║     ",
  "███████║██║     ╚██████╔╝██║  ██║███████╗███████║███████╗╚██████╗",
  "╚══════╝╚═╝      ╚═════╝ ╚═╝  ╚═╝╚══════╝╚══════╝╚══════╝ ╚═════╝",
];

export const TOOL_LABEL = "arcana";

export function renderBanner(): string {
  const art = BANNER_LINES.map((line, i) => `  ${shade(BANNER_HEXES[i]!, line)}`);
  const label = noColor ? TOOL_LABEL : chalk.hex(BRAND_LABEL_HEX).bold(TOOL_LABEL);
  return [...art, `  ${label}`].join("\n");
}
/* v8 ignore stop */

// Help groups: subset of registry for --help display (keeps output scannable)
const HELP_GROUPS: Record<string, string[]> = {
  "GETTING STARTED": ["init", "doctor"],
  SKILLS: ["list", "search", "install", "update", "uninstall", "recommend"],
  "CONTEXT INTELLIGENCE": ["curate", "compress", "remember", "recall", "mcp"],
  SECURITY: ["scan", "verify", "lock"],
  CONFIGURATION: ["config", "providers", "clean"],
};

const EXAMPLES = [
  "$ arcana install --all && arcana curate",
  '$ arcana remember "always use pnpm"',
  "$ arcana compress git status --json",
  "$ arcana init",
];

function padRight(str: string, width: number): string {
  return str + " ".repeat(Math.max(0, width - str.length));
}

/* v8 ignore start */
export function buildCustomHelp(version: string): string {
  const lines: string[] = [];

  lines.push("");
  lines.push(renderBanner());
  lines.push("");
  lines.push(`  ${ui.bold("Context intelligence for AI coding agents.")}${" ".repeat(11)}${ui.dim(`v${version}`)}`);
  lines.push("");
  lines.push(`  ${ui.dim("USAGE")}`);
  lines.push("    arcana <command> [options]");

  const allCommands = getGroupedCommands();
  const allFlat = Object.values(allCommands).flat();
  for (const [group, names] of Object.entries(HELP_GROUPS)) {
    lines.push("");
    lines.push(`  ${ui.dim(group)}`);
    for (const name of names) {
      const entry = allFlat.find((c) => c.name === name);
      if (!entry) continue;
      lines.push(`    ${ui.cyan(padRight(entry.usage, 22))}${ui.dim(entry.description)}`);
    }
  }

  lines.push("");
  lines.push(`  ${ui.dim("EXAMPLES")}`);
  for (const ex of EXAMPLES) {
    lines.push(`    ${ui.cyan(ex)}`);
  }

  lines.push("");
  lines.push(`  ${ui.dim("LEARN MORE")}`);
  lines.push(`    arcana <command> --help          ${ui.dim("Show help for a command")}`);
  lines.push(`    ${ui.dim(`https://github.com/${OFFICIAL_REPO_SLUG}`)}`);
  lines.push("");
  lines.push(`  ${ui.dim("Built by SporeSec: AI agents and integrations for businesses.")}`);
  lines.push(`  ${ui.dim("Want an agent set up for your team? Talk to us:")} ${SPORESEC_TALK_URL}`);
  lines.push("");

  return lines.join("\n");
}
/* v8 ignore stop */

const FIRST_RUN_FLAG = join(homedir(), ".arcana", ".initialized");

export function isFirstRun(): boolean {
  return !existsSync(FIRST_RUN_FLAG);
}

export function markInitialized(): void {
  const dir = join(homedir(), ".arcana");
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
  writeFileSync(FIRST_RUN_FLAG, new Date().toISOString(), "utf-8");
}

/* v8 ignore start */
export function showWelcome(version: string): void {
  console.log();
  console.log(renderBanner());
  console.log();
  p.intro(chalk.hex(BRAND_HEX).bold(`sporesec ${TOOL_LABEL} v${version}`));
  p.log.step(chalk.bold("Welcome! Arcana by SporeSec is a skill manager for AI coding agents."));
  p.log.info("Skills extend your agent (Claude, Cursor, Codex, etc.) with expert knowledge.");
  p.log.info("They install on-demand and only load when relevant, not all at once.");
  console.log();
}
/* v8 ignore stop */
