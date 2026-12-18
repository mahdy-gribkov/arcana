import { createRequire } from "node:module";
import { Command, InvalidArgumentError } from "commander";
import { ui } from "./utils/ui.js";
import { COMMANDS } from "./command-defs.js";

const require = createRequire(import.meta.url);
const pkg = require("../package.json") as { version: string };

/**
 * The one parser for whole-number options. Commander calls it as (value, previous), so it never reads a
 * second argument (parseInt would take `previous` as a radix). Rejects garbage, fractions and out-of-range
 * values with InvalidArgumentError, which commander reports and exits 1 on.
 */
export function intOption(min: number, max: number): (value: string) => number {
  return (value: string) => {
    const trimmed = value.trim();
    if (!/^-?\d+$/.test(trimmed)) throw new InvalidArgumentError(`Expected a whole number from ${min} to ${max}.`);
    const n = Number(trimmed);
    if (n < min || n > max) throw new InvalidArgumentError(`Expected a whole number from ${min} to ${max}.`);
    return n;
  };
}

export function createCli(): Command {
  const program = new Command();

  program.name("arcana").description("Universal AI development CLI").version(pkg.version);

  // Custom help formatter for root command
  const defaultFormatHelp = program.createHelp().formatHelp.bind(program.createHelp());
  program.configureHelp({
    formatHelp: (cmd, helper) => {
      if (cmd.name() === "arcana") {
        const { buildCustomHelp } = require("./utils/help.js") as typeof import("./utils/help.js");
        return buildCustomHelp(pkg.version);
      }
      return defaultFormatHelp(cmd, helper);
    },
  });
  program.addHelpCommand(false);
  // Lets a command (compress) take everything after its first argument as that argument's own argv.
  program.enablePositionalOptions();
  program.showSuggestionAfterError(true);
  program.configureOutput({
    outputError: (str) => {
      const cleaned = str.replace(/^error: /, "");
      console.error();
      console.error(ui.error("  Error: ") + cleaned.trim());
      console.error(ui.dim("  Run arcana <command> --help for usage"));
      console.error();
    },
  });

  // Default action: interactive menu or help
  program.argument("[command]", "", "").action(async (cmd: string | undefined) => {
    if (cmd) {
      console.error();
      console.error(ui.error("  Error: ") + `unknown command '${cmd}'`);
      const { findClosestCommand } = await import("./command-defs.js");
      const match = findClosestCommand(cmd);
      if (match) {
        console.error(ui.dim(`  Did you mean '${match}'?`));
      }
      console.error(ui.dim("  Run arcana --help for all commands"));
      console.error();
      process.exit(1);
    }
    const { isFirstRun, showWelcome, markInitialized, buildCustomHelp } = await import("./utils/help.js");

    const { isInteractive } = await import("./utils/prompt.js");
    if (!isInteractive()) {
      console.log(buildCustomHelp(pkg.version));
      return;
    }

    if (isFirstRun()) {
      showWelcome(pkg.version);
      markInitialized();
    }
    const { showInteractiveMenu } = await import("./interactive/index.js");
    await showInteractiveMenu(pkg.version);
  });

  // Register all commands from definitions
  for (const def of COMMANDS) {
    const cmd = program.command(def.command).description(def.description);
    if (def.passThroughOptions) cmd.passThroughOptions();
    for (const opt of def.options ?? []) {
      if (opt.int) {
        cmd.option(opt.flags, opt.description, intOption(opt.int.min, opt.int.max));
      } else {
        cmd.option(opt.flags, opt.description);
      }
    }
    if (def.helpText) cmd.addHelpText("after", def.helpText);
    cmd.action(async (...args: unknown[]) => {
      const mod = (await import(def.module)) as Record<string, (...a: unknown[]) => Promise<void>>;
      // Commander passes: [positionalArgs..., opts, Command] — strip Command
      return mod[def.handler]!(...args.slice(0, -1));
    });
  }

  return program;
}
