import * as p from "@clack/prompts";
import { CliError } from "./errors.js";

/**
 * The one place commands ask the user something. Without a terminal on both stdin and stdout a
 * prompt can never be answered (@clack/prompts then leaves the cursor hidden and Node exits 13), so
 * every question either takes the value its flag supplied or fails fast, before anything is drawn,
 * with exit code 2 and the flag that answers it. A command whose question is declined or cancelled
 * did not do what was asked, so it ends with exit code 1.
 */

export function isInteractive(): boolean {
  return Boolean(process.stdin.isTTY && process.stdout.isTTY);
}

function needsTerminal(question: string, hint: string): CliError {
  return new CliError(`${question} needs an answer, but no interactive terminal is attached. ${hint}`, "NO_TTY", 2);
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
    if (problem) throw new CliError(`${message}: ${problem}`, "INVALID_INPUT", 2);
    return opts.value;
  }
  if (!isInteractive()) throw needsTerminal(message, opts.hint);
  const answer = await p.text({ message, placeholder: opts.placeholder, validate: (v) => opts.validate(v ?? "") });
  return p.isCancel(answer) ? null : answer;
}

/** The part of a progress spinner commands use. */
export interface Progress {
  start(msg: string): void;
  message(msg: string): void;
  stop(msg: string): void;
}

/**
 * Progress for a step. On a terminal it is the animated @clack/prompts spinner. When stdout is a pipe
 * or a file there is no animation (frames and cursor codes would land in the log): only the final
 * message of each step is written, as one line.
 */
export function spinner(): Progress {
  if (process.stdout.isTTY) return p.spinner();
  return {
    start: () => {},
    message: () => {},
    stop: (msg) => p.log.step(msg),
  };
}
