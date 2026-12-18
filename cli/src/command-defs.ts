import { CLI_VERSION } from "./constants.js";

export interface CommandOption {
  flags: string;
  description: string;
  /** Parse the value as a whole number in [min, max]; anything else is rejected before the handler runs. */
  int?: { min: number; max: number };
  /** Accepted but left out of help and completions: an old spelling kept so 5.x scripts keep working. */
  hidden?: true;
}

/** Root help sections, in display order. */
export const COMMAND_GROUPS = ["Getting started", "Skills", "Context", "Security", "Authoring", "Setup"] as const;
export type CommandGroup = (typeof COMMAND_GROUPS)[number];

export interface CommandDef {
  /** Commander command string, e.g. "install [skills...]" or "info <skill>" */
  command: string;
  description: string;
  group: CommandGroup;
  options?: CommandOption[];
  /** Prose shown under the options in `arcana <command> --help`. */
  details?: string;
  /** Real invocations with real skills (ts-dev, testing), shown in `arcana <command> --help`. */
  examples: string[];
  /** Module path for lazy import (relative to src/) */
  module: string;
  /** Export name of the handler function */
  handler: string;
  /** Options after the first argument belong to that argument (a wrapped command), not to arcana. */
  passThroughOptions?: boolean;
}

export const COMMANDS: CommandDef[] = [
  // ── Getting Started ─────────────────────────────────────────
  {
    command: "init",
    description: "Initialize arcana in current project",
    group: "Getting started",
    options: [
      {
        flags: "-t, --tool <name>",
        description: "Target tool (claude, cursor, codex, gemini, antigravity, windsurf, aider, all)",
      },
      { flags: "-y, --yes", description: "Accept the defaults: detected tools, curate now, no MCP server" },
    ],
    examples: ["arcana init", "arcana init --tool claude", "arcana init --tool all --yes"],
    module: "./commands/init.js",
    handler: "initCommand",
  },
  {
    command: "doctor",
    description: "Check environment and diagnose issues",
    group: "Getting started",
    options: [
      { flags: "-f, --fix", description: "Auto-fix issues where possible" },
      { flags: "-j, --json", description: "Output as JSON" },
    ],
    examples: ["arcana doctor", "arcana doctor --fix", "arcana doctor --json"],
    module: "./commands/doctor.js",
    handler: "doctorCommand",
  },

  // ── Skills ──────────────────────────────────────────────────
  {
    command: "list",
    description: "List available skills",
    group: "Skills",
    options: [
      { flags: "-p, --provider <name>", description: "Provider to list from" },
      { flags: "-a, --all", description: "List from all providers" },
      { flags: "--installed", description: "Show only installed skills" },
      { flags: "--no-cache", description: "Bypass skill cache" },
      { flags: "-j, --json", description: "Output as JSON" },
    ],
    examples: ["arcana list", "arcana list --installed", "arcana list --all --no-cache"],
    module: "./commands/list.js",
    handler: "listCommand",
  },
  {
    command: "search <query>",
    description: "Search for skills across providers",
    group: "Skills",
    options: [
      { flags: "-p, --provider <name>", description: "Limit search to provider" },
      { flags: "--no-cache", description: "Bypass skill cache" },
      { flags: "-t, --tag <tag>", description: "Filter by tech stack tag" },
      { flags: "-s, --smart", description: "Context-aware ranking (uses project detection)" },
      { flags: "-j, --json", description: "Output as JSON" },
    ],
    examples: [
      "arcana search testing",
      'arcana search "code review"',
      "arcana search react --tag typescript",
      "arcana search api --smart",
    ],
    module: "./commands/search.js",
    handler: "searchCommand",
  },
  {
    command: "info <skill>",
    description: "Show skill details",
    group: "Skills",
    options: [
      { flags: "-p, --provider <name>", description: "Provider to search" },
      { flags: "-j, --json", description: "Output as JSON" },
    ],
    examples: ["arcana info ts-dev", "arcana info testing --json"],
    module: "./commands/info.js",
    handler: "infoCommand",
  },
  {
    command: "install [skills...]",
    description: "Install one or more skills",
    group: "Skills",
    options: [
      { flags: "-p, --provider <name>", description: "Provider to install from" },
      { flags: "-a, --all", description: "Install all skills" },
      { flags: "-f, --force", description: "Reinstall even if already installed" },
      { flags: "-n, --dry-run", description: "Show what would be installed without installing" },
      { flags: "-j, --json", description: "Output as JSON" },
      { flags: "--no-check", description: "Skip conflict detection" },
    ],
    examples: [
      "arcana install ts-dev",
      "arcana install ts-dev testing security-review",
      "arcana install --all --force",
    ],
    module: "./commands/install.js",
    handler: "installCommand",
  },
  {
    command: "update [skills...]",
    description: "Update installed skills",
    group: "Skills",
    options: [
      { flags: "-a, --all", description: "Update all installed skills" },
      { flags: "-p, --provider <name>", description: "Update from specific provider" },
      { flags: "-n, --dry-run", description: "Show what would be updated without updating" },
      { flags: "-j, --json", description: "Output as JSON" },
    ],
    examples: ["arcana update ts-dev", "arcana update ts-dev testing", "arcana update --all --dry-run"],
    module: "./commands/update.js",
    handler: "updateCommand",
  },
  {
    command: "uninstall [skills...]",
    description: "Uninstall one or more skills",
    group: "Skills",
    options: [
      { flags: "-y, --yes", description: "Skip confirmation prompt" },
      { flags: "-j, --json", description: "Output as JSON" },
    ],
    examples: ["arcana uninstall ts-dev", "arcana uninstall ts-dev testing --yes"],
    module: "./commands/uninstall.js",
    handler: "uninstallCommand",
  },
  {
    command: "recommend",
    description: "Get smart skill recommendations for current project",
    group: "Skills",
    options: [
      { flags: "-j, --json", description: "Output as JSON" },
      { flags: "-l, --limit <n>", description: "Max results per category", int: { min: 1, max: 50 } },
      { flags: "-p, --provider <name>", description: "Limit to provider" },
    ],
    examples: ["arcana recommend", "arcana recommend --json", "arcana recommend --limit 5"],
    module: "./commands/recommend.js",
    handler: "recommendCommand",
  },

  // ── Context Intelligence ────────────────────────────────────
  {
    command: "curate",
    description: "Write this project's .arcana/active.md with the relevant skills that fit the budget",
    group: "Context",
    options: [
      {
        flags: "-b, --budget <pct>",
        description: "Max % of context window for skills (default: 30)",
        int: { min: 1, max: 100 },
      },
      { flags: "-m, --model <name>", description: "Target model for context budget (e.g. claude-opus-4.6, gpt-5.4)" },
      { flags: "-i, --include <skills...>", description: "Force-include specific skills" },
      { flags: "-j, --json", description: "Output as JSON" },
    ],
    examples: ["arcana curate", "arcana curate --model gpt-5.4 --budget 40", "arcana curate --include go-dev ts-dev"],
    module: "./commands/curate.js",
    handler: "curateCommand",
  },
  {
    command: "compress [command...]",
    description: "Run a command with output compression (saves tokens)",
    group: "Context",
    options: [
      { flags: "--stdin", description: "Read from stdin instead of running a command" },
      { flags: "-t, --tool <name>", description: "Tool type hint for compression rules (git, npm, tsc, vitest)" },
      { flags: "-j, --json", description: "Print stats, exit code and compressed output as JSON" },
    ],
    passThroughOptions: true,
    details:
      "Arcana options go before the command; everything after it is passed to the command unchanged.\nThe exit code is the command's own (127 when it cannot start).",
    examples: [
      "arcana compress npm test",
      "arcana compress --json git status --short",
      "tsc --noEmit | arcana compress --stdin --tool tsc",
    ],
    module: "./commands/compress.js",
    handler: "compressCommand",
  },
  {
    command: "remember [content...]",
    description: "Save a fact or preference for cross-session persistence",
    group: "Context",
    options: [
      { flags: "-t, --tag <tags...>", description: "Tags for the memory" },
      { flags: "-j, --json", description: "Output as JSON" },
    ],
    examples: ['arcana remember "always use pnpm"', 'arcana remember "use vitest" --tag testing'],
    module: "./commands/remember.js",
    handler: "rememberCommand",
  },
  {
    command: "recall [query...]",
    description: "Search saved memories",
    group: "Context",
    options: [
      { flags: "-a, --all", description: "List all memories" },
      { flags: "-p, --project <name>", description: "Filter by project" },
      { flags: "-j, --json", description: "Output as JSON" },
    ],
    examples: ['arcana recall "package manager"', "arcana recall --all", "arcana recall --project arcana"],
    module: "./commands/remember.js",
    handler: "recallCommand",
  },
  {
    command: "forget <id>",
    description: "Remove a saved memory by ID",
    group: "Context",
    options: [{ flags: "-j, --json", description: "Output as JSON" }],
    examples: ["arcana recall --all", "arcana forget <id>"],
    module: "./commands/remember.js",
    handler: "forgetCommand",
  },
  {
    command: "mcp",
    description: "Serve the bundled skills to your agent as an MCP server (stdio)",
    group: "Context",
    options: [
      {
        flags: "--skills-dir <path>",
        description: "Serve the skills in this folder instead of the bundled ones (skill authoring and tests)",
      },
    ],
    details: `Agents start this command themselves; it reads JSON-RPC on stdin and writes only protocol on stdout.\nTools: list_skills, search_skills, get_skill, get_skill_file, recommend_skills (all read-only, offline).\nAlso serves the MCP Skills extension (skills/list, skills/get, skill:// resources).\nClient config: command npx, args ["-y", "@sporesec/arcana@${CLI_VERSION}", "mcp"].`,
    examples: [
      `claude mcp add arcana -- npx -y @sporesec/arcana@${CLI_VERSION} mcp`,
      "arcana mcp --skills-dir ./skills",
    ],
    module: "./commands/mcp.js",
    handler: "mcpCommand",
  },

  // ── Development ─────────────────────────────────────────────
  {
    command: "create <name>",
    description: "Create a new skill from template",
    group: "Authoring",
    options: [
      { flags: "-d, --description <text>", description: "Skill description (skips the prompt)" },
      { flags: "--dir <path>", description: "Parent folder for the new skill (default: ./skills)" },
    ],
    examples: [
      "arcana create my-skill",
      'arcana create my-skill --description "Review Go services for context leaks"',
      "arcana create my-skill --dir ./my-skills",
    ],
    module: "./commands/create.js",
    handler: "createCommand",
  },
  {
    command: "validate [skill]",
    description: "Validate skill structure and metadata",
    group: "Authoring",
    options: [
      { flags: "-a, --all", description: "Validate all installed skills" },
      { flags: "-f, --fix", description: "Auto-fix common issues" },
      { flags: "-j, --json", description: "Output as JSON" },
      { flags: "--source <dir>", description: "Validate from source directory instead of install dir" },
      { flags: "--cross", description: "Run cross-validation (marketplace sync, companions, orphans)" },
      {
        flags: "--min-score <n>",
        description: "Minimum quality score (0-100), fail if any skill scores below",
        int: { min: 0, max: 100 },
      },
    ],
    examples: ["arcana validate ts-dev", "arcana validate --all --min-score 80", "arcana validate --all --fix"],
    module: "./commands/validate.js",
    handler: "validateCommand",
  },
  {
    command: "audit [skill]",
    description: "Audit skill quality (code examples, BAD/GOOD pairs, structure)",
    group: "Authoring",
    options: [
      { flags: "-a, --all", description: "Audit all installed skills" },
      { flags: "-j, --json", description: "Output as JSON" },
      { flags: "--source <dir>", description: "Audit from source directory instead of install dir" },
    ],
    examples: ["arcana audit ts-dev", "arcana audit --all --json"],
    module: "./commands/audit.js",
    handler: "auditCommand",
  },

  // ── Security ────────────────────────────────────────────────
  {
    command: "scan [skill]",
    description: "Scan skills for security threats (prompt injection, malware, credential theft)",
    group: "Security",
    options: [
      { flags: "-a, --all", description: "Scan all installed skills" },
      { flags: "--strict", description: "Scan all lines including BAD/DON'T examples (no scope filtering)" },
      { flags: "-v, --verbose", description: "Show suppressed findings from BAD/DON'T blocks" },
      { flags: "-j, --json", description: "Output as JSON" },
    ],
    examples: ["arcana scan ts-dev", "arcana scan --all", "arcana scan --all --strict", "arcana scan --all --json"],
    module: "./commands/scan.js",
    handler: "scanCommand",
  },
  {
    command: "verify [skills...]",
    description: "Verify installed skill integrity against lockfile",
    group: "Security",
    options: [
      { flags: "-a, --all", description: "Verify all installed skills" },
      { flags: "-j, --json", description: "Output as JSON" },
    ],
    examples: ["arcana verify ts-dev", "arcana verify --all", "arcana verify --all --json"],
    module: "./commands/verify.js",
    handler: "verifyCommand",
  },
  {
    command: "lock",
    description: "Generate or validate lockfile from installed skills",
    group: "Security",
    options: [
      { flags: "--ci", description: "Validate lockfile matches installed skills (CI mode)" },
      { flags: "-j, --json", description: "Output as JSON" },
    ],
    examples: ["arcana lock", "arcana lock --ci", "arcana lock --json"],
    module: "./commands/lock.js",
    handler: "lockCommand",
  },

  // ── Inspection ──────────────────────────────────────────────
  {
    command: "diff <skill>",
    description: "Show changes between installed and remote skill version",
    group: "Skills",
    options: [
      { flags: "-p, --provider <name>", description: "Provider to compare against" },
      { flags: "-j, --json", description: "Output as JSON" },
    ],
    examples: ["arcana diff ts-dev", "arcana diff ts-dev --json"],
    module: "./commands/diff.js",
    handler: "diffCommand",
  },
  {
    command: "outdated",
    description: "List skills with newer versions available",
    group: "Skills",
    options: [
      { flags: "-p, --provider <name>", description: "Check against specific provider" },
      { flags: "-j, --json", description: "Output as JSON" },
    ],
    examples: ["arcana outdated", "arcana outdated --json"],
    module: "./commands/outdated.js",
    handler: "outdatedCommand",
  },

  // ── Configuration ───────────────────────────────────────────
  {
    command: "config [action] [value]",
    description: "View or modify arcana configuration",
    group: "Setup",
    options: [{ flags: "-j, --json", description: "Output as JSON" }],
    examples: ["arcana config", "arcana config path", "arcana config defaultProvider arcana", "arcana config reset"],
    module: "./commands/config.js",
    handler: "configCommand",
  },
  {
    command: "providers",
    description: "Manage skill providers",
    group: "Setup",
    options: [
      { flags: "--add <owner/repo>", description: "Add a GitHub provider" },
      { flags: "--remove <name>", description: "Remove a provider" },
      { flags: "-j, --json", description: "Output as JSON" },
    ],
    examples: ["arcana providers", "arcana providers --add owner/repo", "arcana providers --remove repo"],
    module: "./commands/providers.js",
    handler: "providersCommand",
  },
  {
    command: "clean",
    description: "Preview, then with --yes remove, broken skill links and Arcana's cache",
    group: "Setup",
    options: [
      { flags: "-y, --yes", description: "Delete what the preview lists (without it nothing is deleted)" },
      { flags: "-n, --dry-run", description: "Preview only, even with --yes" },
      {
        flags: "--claude-data",
        description: "Also include Claude Code transcripts, session logs and caches under ~/.claude",
      },
      { flags: "--aggressive", description: "With --claude-data: target all session logs regardless of age" },
      {
        flags: "--keep-days <days>",
        description: "With --claude-data: keep main session logs newer than N days (default: 30)",
        int: { min: 0, max: 3650 },
      },
      { flags: "--trim", description: "Trim bloat from the latest session (large tool results, base64)" },
      { flags: "-j, --json", description: "Output as JSON" },
    ],
    examples: ["arcana clean", "arcana clean --yes", "arcana clean --claude-data --keep-days 14"],
    module: "./commands/clean.js",
    handler: "cleanCommand",
  },

  // ── Portability ─────────────────────────────────────────────
  {
    command: "export",
    description: "Export installed skills as a manifest",
    group: "Setup",
    options: [
      { flags: "--sbom", description: "Export as an SPDX 2.3 JSON software bill of materials" },
      { flags: "-j, --json", description: "Accepted for symmetry; export always writes JSON", hidden: true },
    ],
    examples: ["arcana export > arcana-skills.json", "arcana export --sbom > arcana.spdx.json"],
    module: "./commands/export-cmd.js",
    handler: "exportCommand",
  },
  {
    command: "import <file>",
    description: "Import and install skills from a manifest file",
    group: "Setup",
    options: [
      { flags: "-f, --force", description: "Reinstall even if already installed" },
      { flags: "-j, --json", description: "Output as JSON" },
    ],
    examples: ["arcana import manifest.json", "arcana import manifest.json --force"],
    module: "./commands/import-cmd.js",
    handler: "importCommand",
  },
  {
    command: "completions <shell>",
    description: "Generate shell completion scripts",
    group: "Setup",
    options: [{ flags: "-j, --json", description: "Output as JSON" }],
    details: "Supported shells: bash, zsh, fish",
    examples: [
      "arcana completions bash >> ~/.bashrc",
      "arcana completions zsh >> ~/.zshrc",
      "arcana completions fish > ~/.config/fish/completions/arcana.fish",
    ],
    module: "./commands/completions.js",
    handler: "completionsCommand",
  },

  // ── Progressive Disclosure ──────────────────────────────────
  {
    command: "index",
    description: "Generate skill metadata index for on-demand loading",
    group: "Context",
    options: [{ flags: "-j, --json", description: "Output as JSON" }],
    examples: ["arcana index", "arcana index --json"],
    module: "./commands/index.js",
    handler: "indexCommand",
  },
  {
    command: "load [skills...]",
    description: "Load full skill content on demand",
    group: "Context",
    options: [
      { flags: "--append", description: "Write loaded skills to _loaded.md aggregate file" },
      { flags: "-j, --json", description: "Output as JSON" },
    ],
    examples: ["arcana load go-dev", "arcana load go-dev ts-dev", "arcana load go-dev --append"],
    module: "./commands/load.js",
    handler: "loadCommand",
  },
];

// ── Derived views: help, completions and the menu's reference all read COMMANDS ──

export function commandName(def: CommandDef): string {
  return def.command.split(/\s/)[0]!;
}

export function getCommandNames(): string[] {
  return COMMANDS.map(commandName);
}

export function getCliReference(): string {
  return COMMANDS.map((c) => `arcana ${c.command}`).join("\n");
}
