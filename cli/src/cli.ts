import { createRequire } from "node:module";
import { Command, Help, InvalidArgumentError, Option } from "commander";
import { ui, colorLevel, printError, TAGLINE, bannerLines } from "./utils/ui.js";
import { COMMANDS, commandName } from "./command-defs.js";
import { buildCustomHelp } from "./utils/help.js";
import { CliError } from "./utils/errors.js";
import { HttpError, RateLimitError } from "./utils/http.js";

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

/**
 * Turns commander's error text ("error: unknown option '--jsn'\n(Did you mean --json?)") into the spec's
 * error block: the message, then one hint that names the real help command.
 */
export function formatCommanderError(raw: string, helpCommand: string): { message: string; hint: string } {
  const [first = "", ...rest] = raw.trim().split("\n");
  const message = first.replace(/^error: /, "");
  const suggestion = /\(Did you mean (.+)\?\)/.exec(rest.join(" "));
  const hint = suggestion ? `did you mean ${suggestion[1]}? ${helpCommand}` : helpCommand;
  return { message, hint };
}

function outputFor(helpCommand: string) {
  return {
    outputError: (str: string) => {
      const { message, hint } = formatCommanderError(str, helpCommand);
      printError(message, hint);
    },
    getOutHasColors: () => colorLevel.out > 0,
    getErrHasColors: () => colorLevel.err > 0,
  };
}

export function createCli(): Command {
  const program = new Command();

  program.name("arcana").description(TAGLINE).version(pkg.version);
  program.configureOutput(outputFor("arcana --help"));
  program.configureHelp({
    formatHelp: (cmd, helper) =>
      cmd === program
        ? buildCustomHelp(pkg.version, process.stdout.isTTY === true)
        : Help.prototype.formatHelp.call(helper, cmd, helper),
    styleTitle: (str) => ui.bold(str),
  });
  program.helpCommand(false);
  // Lets a command (compress) take everything after its first argument as that argument's own argv.
  program.enablePositionalOptions();
  program.showSuggestionAfterError(true);

  for (const def of COMMANDS) {
    const name = commandName(def);
    const cmd = program.command(def.command).description(def.description);
    cmd.configureOutput(outputFor(`arcana ${name} --help`));
    if (def.passThroughOptions) cmd.passThroughOptions();
    for (const opt of def.options ?? []) {
      const option = new Option(opt.flags, opt.description);
      if (opt.int) option.argParser(intOption(opt.int.min, opt.int.max));
      if (opt.hidden) option.hideHelp();
      cmd.addOption(option);
    }
    const after = [def.details, `Examples:\n${def.examples.map((e) => `  ${e}`).join("\n")}`].filter(Boolean);
    cmd.addHelpText("after", `\n${after.join("\n\n")}`);
    cmd.action(async (...args: unknown[]) => {
      const mod = (await import(def.module)) as Record<string, (...a: unknown[]) => Promise<void>>;
      // Commander passes: [positionalArgs..., opts, Command] — strip Command
      return mod[def.handler]!(...args.slice(0, -1));
    });
  }

  return program;
}

/** Bare `arcana`: the banner and the menu in a terminal, the root help otherwise. */
async function runBare(): Promise<void> {
  const { isInteractive } = await import("./utils/prompt.js");
  if (!isInteractive()) {
    console.log(buildCustomHelp(pkg.version, false));
    return;
  }
  console.log(bannerLines(pkg.version).join("\n"));
  const { isFirstRun, showWelcome, markInitialized } = await import("./utils/help.js");
  if (isFirstRun()) {
    showWelcome();
    markInitialized();
  }
  const { showInteractiveMenu } = await import("./interactive/menu.js");
  await showInteractiveMenu();
}

/** Prints a fatal error in the spec's format and returns the exit code. */
export function reportFatal(err: unknown): number {
  if (err instanceof RateLimitError) {
    printError(err.message, "set GITHUB_TOKEN for a higher limit");
    return 1;
  }
  if (err instanceof HttpError) {
    printError(`network: ${err.message}`, "arcana doctor");
    return 1;
  }
  if (err instanceof CliError) {
    printError(err.message);
    return err.exitCode;
  }
  const message = err instanceof Error ? err.message : String(err);
  printError(`unexpected: ${message}`, "rerun with DEBUG=1 for the stack trace");
  if (process.env.DEBUG && err instanceof Error) console.error(err.stack);
  return 1;
}

/** The whole CLI: argv in, exit code set. Unknown commands reach commander, which suggests the closest one. */
export async function run(argv: string[]): Promise<void> {
  try {
    if (argv.length <= 2) await runBare();
    else await createCli().parseAsync(argv);
  } catch (err) {
    process.exit(reportFatal(err));
  }
}
