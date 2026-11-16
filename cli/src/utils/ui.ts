import chalk from "chalk";
import ora, { type Ora } from "ora";

/* v8 ignore next 3 -- runtime color detection */
if (process.env.NO_COLOR || process.env.TERM === "dumb") {
  chalk.level = 0;
}

// SporeSec design system v2: lime-400 is the one primary, lilac-200 the accent. Terminals are mostly dark, so ink is not used.
export const BRAND_HEX = "#B5E655";
export const BRAND_LABEL_HEX = "#DCCFF8";
export const BRAND = chalk.hex(BRAND_HEX);

export const ui = {
  brand: (text: string) => BRAND.bold(text),
  success: (text: string) => chalk.green(text),
  error: (text: string) => chalk.red(text),
  warn: (text: string) => chalk.yellow(text),
  dim: (text: string) => chalk.dim(text),
  bold: (text: string) => chalk.bold(text),
  cyan: (text: string) => chalk.cyan(text),
};

/* v8 ignore start -- display-only functions */
export function banner(): void {
  console.log();
  console.log(
    ui.brand("  sporesec") +
      " " +
      chalk.hex(BRAND_LABEL_HEX)("arcana") +
      ui.dim("  context intelligence for AI coding agents"),
  );
  console.log();
}

export function spinner(text: string): Ora {
  // ora colors frames by ANSI name only (yellow read as the old amber); tint its own frames with the brand lime.
  const s = ora({ text, color: false });
  s.spinner = { ...s.spinner, frames: s.spinner.frames.map((frame) => BRAND(frame)) };
  return s;
}
/* v8 ignore stop */

export function noopSpinner() {
  return {
    start: () => {},
    stop: () => {},
    succeed: (_m: string) => {},
    info: (_m: string) => {},
    fail: (_m: string) => {},
    text: "",
    message: (_m: string) => {},
  };
}

// eslint-disable-next-line no-control-regex
const ANSI_REGEX = /\x1b\[[0-9;]*m/g;

function stripAnsi(str: string): string {
  return str.replace(ANSI_REGEX, "");
}

function padWithAnsi(str: string, width: number): string {
  const visible = stripAnsi(str).length;
  const padding = Math.max(0, width - visible);
  return str + " ".repeat(padding);
}

export function table(rows: string[][]): void {
  if (rows.length === 0) return;

  const firstRow = rows[0];
  if (!firstRow) return;
  const colWidths = firstRow.map((_, colIdx) => Math.max(...rows.map((row) => stripAnsi(row[colIdx] ?? "").length)));

  for (const row of rows) {
    const line = row
      .map((cell, i) => padWithAnsi(cell, (colWidths[i] ?? 0) + 2))
      .join("")
      .trimEnd();
    console.log("  " + line);
  }
}

const NETWORK_PATTERNS = ["ECONNREFUSED", "ETIMEDOUT", "ENOTFOUND", "ENETUNREACH", "EAI_AGAIN"];

export function getErrorHint(err: unknown): string | undefined {
  if (!(err instanceof Error)) return undefined;
  const msg = err.message;
  if (NETWORK_PATTERNS.some((p) => msg.includes(p))) {
    return "Check your internet connection and try again.";
  }
  if (msg.includes("404") || msg.includes("Not Found")) {
    return "Skill not found. Run `arcana search <query>` to find skills.";
  }
  return undefined;
}

export function printErrorWithHint(err: unknown, showMessage = false): void {
  if (showMessage && err instanceof Error) {
    console.error(ui.dim(`  ${err.message}`));
  }
  const hint = getErrorHint(err);
  if (hint) console.error(ui.dim(`  Hint: ${hint}`));

  // Retry advice for transient errors
  if (err instanceof Error) {
    const msg = err.message;
    const isTransient = NETWORK_PATTERNS.some((p) => msg.includes(p)) || /\b(429|500|502|503|504)\b/.test(msg);
    if (isTransient) {
      console.error(ui.dim("  Try again in a moment, or check your connection."));
    }
  }
}

/* v8 ignore start -- display-only suggestion */
export function suggest(text: string): void {
  if (!process.stdout.isTTY) return;
  console.log(ui.dim("  Next: ") + text);
  console.log();
}
/* v8 ignore stop */

export function errorAndExit(message: string, hint?: string): never {
  console.error();
  console.error(ui.error("  Error: ") + message);
  if (hint) {
    console.error(ui.dim("  Hint: ") + hint);
  } else {
    console.error(ui.dim("  Hint: Run `arcana doctor` to diagnose"));
  }
  console.error();
  process.exit(1);
}
