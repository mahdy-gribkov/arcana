import { existsSync, writeFileSync } from "node:fs";
import * as p from "@clack/prompts";
import { ui, bannerLines } from "./ui.js";
import { COMMANDS, COMMAND_GROUPS, type CommandDef } from "../command-defs.js";
import { OFFICIAL_REPO_SLUG, SPORESEC_TALK_URL } from "../constants.js";
import { arcanaPath, ensureArcanaDir } from "./paths.js";

const ROOT_EXAMPLES = [
  "arcana install ts-dev testing",
  "arcana curate --budget 40",
  "arcana compress --json git status",
  'arcana remember "always use pnpm"',
];

function padRight(str: string, width: number): string {
  return str + " ".repeat(Math.max(0, width - str.length));
}

/** Root help, rendered from COMMANDS: every command, grouped by its `group`, columns sized to the longest usage. */
export function buildCustomHelp(version: string, withBanner: boolean): string {
  const lines: string[] = withBanner ? bannerLines(version) : [""];
  const usage = "arcana <command> [options]";
  const width = Math.max(usage.length, ...COMMANDS.map((c) => c.command.length)) + 3;

  lines.push(`  ${ui.bold("Usage:")}`);
  lines.push(`    ${padRight(usage, width)}${ui.dim("Run a command")}`);
  lines.push(`    ${padRight("arcana", width)}${ui.dim("Open the interactive menu (in a terminal)")}`);

  for (const group of COMMAND_GROUPS) {
    const defs: CommandDef[] = COMMANDS.filter((c) => c.group === group);
    if (defs.length === 0) continue;
    lines.push("");
    lines.push(`  ${ui.bold(`${group}:`)}`);
    for (const def of defs) {
      lines.push(`    ${ui.accent(padRight(def.command, width))}${def.description}`);
    }
  }

  lines.push("");
  lines.push(`  ${ui.bold("Examples:")}`);
  for (const ex of ROOT_EXAMPLES) lines.push(`    ${ex}`);

  lines.push("");
  lines.push(`  ${ui.bold("Learn more:")}`);
  lines.push(`    ${padRight("arcana <command> --help", width)}${ui.dim("Options and examples for one command")}`);
  lines.push(`    ${padRight("arcana --version", width)}${ui.dim(`Print the version (${version})`)}`);
  lines.push(`    ${ui.dim(`https://github.com/${OFFICIAL_REPO_SLUG}`)}`);
  lines.push("");
  lines.push(`  ${ui.dim(`Built by SporeSec. Want an agent set up for your team? ${SPORESEC_TALK_URL}`)}`);
  lines.push("");

  return lines.join("\n");
}

const firstRunFlag = (): string => arcanaPath(".initialized");

export function isFirstRun(): boolean {
  return !existsSync(firstRunFlag());
}

export function markInitialized(): void {
  ensureArcanaDir();
  writeFileSync(firstRunFlag(), new Date().toISOString(), { encoding: "utf-8", mode: 0o600 });
}

/** First-run lines, printed under the banner (never a second banner). */
export function showWelcome(): void {
  p.log.step(ui.bold("Welcome. Arcana installs skills for AI coding agents and keeps each project's context lean."));
  p.log.info("Skills extend your agent (Claude, Cursor, Codex and others) with focused, tested knowledge.");
  p.log.info("Agents read a skill's description first and load the body only when the task needs it.");
}
