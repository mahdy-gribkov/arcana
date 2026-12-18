import * as p from "@clack/prompts";
import { CliError } from "./errors.js";
import { ui } from "./ui.js";

/**
 * The one place commands ask the user something. Without a terminal on both stdin and stdout a
 * prompt can never be answered (@clack/prompts then leaves the cursor hidden and Node exits 13), so
 * every question either takes the value its flag supplied or fails fast, before anything is drawn,
 * with exit code 2 and the flag that answers it. Exit code 2 means only that. A command whose question
 * is declined or cancelled, or whose flag value is invalid, did not do what was asked: exit code 1.
 */

export function isInteractive(): boolean {
  return Boolean(process.stdin.isTTY && process.stdout.isTTY);
}

function needsTerminal(question: string, hint: string): CliError {
  return new CliError(`${question} needs an answer, but no interactive terminal is attached`, "NO_TTY", 2, hint);
}

/** Yes/no question. `yes` (from --yes) takes the default answer. Cancel (Esc, Ctrl+C) answers no. */
export async function confirm(
  message: string,
  opts: { yes?: boolean; initialValue?: boolean; hint: string },
): Promise<boolean> {
  const initialValue = opts.initialValue ?? true;
  if (opts.yes) return initialValue;
  if (!isInteractive()) throw needsTerminal(message, opts.hint);
  const answer = await p.confirm({ message, initialValue });
  return answer === true;
}

/**
 * Free-text question. `value` (from a flag) is validated and used without asking. Returns null when
 * the user cancels.
 */
export async function text(
  message: string,
  opts: { value?: string; placeholder?: string; validate: (v: string) => string | undefined; hint: string },
): Promise<string | null> {
  if (opts.value !== undefined) {
    const problem = opts.validate(opts.value);
    if (problem) throw new CliError(`${message}: ${problem}`, "INVALID_INPUT");
    return opts.value;
  }
  if (!isInteractive()) throw needsTerminal(message, opts.hint);
  const answer = await p.text({ message, placeholder: opts.placeholder, validate: (v) => opts.validate(v ?? "") });
  return p.isCancel(answer) ? null : answer;
}

/** Progress for one step. `stop` ends it with a result line (none: the line is cleared), `fail` with an error line. */
interface Progress {
  start(msg: string): void;
  message(msg: string): void;
  stop(msg?: string): void;
  fail(msg: string): void;
}

const silent: Progress = { start: () => {}, message: () => {}, stop: () => {}, fail: () => {} };

/**
 * The one progress spinner. On a terminal it is the animated @clack/prompts spinner with lime frames.
 * When stdout is a pipe or a file there is no animation (frames and cursor codes would land in the log):
 * only the final line of each step is written, a failure on stderr. `quiet` (--json) writes nothing, so
 * stdout stays one JSON document.
 */
export function spinner(opts: { quiet?: boolean } = {}): Progress {
  if (opts.quiet) return silent;
  if (process.stdout.isTTY) {
    const s = p.spinner({ styleFrame: ui.brand });
    return {
      start: (msg) => s.start(msg),
      message: (msg) => s.message(msg),
      stop: (msg) => (msg === undefined ? s.clear() : s.stop(msg)),
      fail: (msg) => s.error(msg),
    };
  }
  return {
    start: () => {},
    message: () => {},
    stop: (msg) => {
      if (msg !== undefined) p.log.step(msg);
    },
    fail: (msg) => p.log.error(msg, { output: process.stderr }),
  };
}
