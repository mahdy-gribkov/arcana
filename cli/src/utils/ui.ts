import { stripVTControlCharacters } from "node:util";
import { Chalk, supportsColor, supportsColorStderr, type ChalkInstance } from "chalk";
import ora, { type Ora } from "ora";

/** The one tagline: README, banner.svg, the root help and package.json `description` start with it. */
export const TAGLINE = "Context intelligence for AI coding agents";

type ColorLevel = 0 | 1 | 2 | 3;

/**
 * The one color switch (L-brand-terminal.md "Color detection"), first match wins:
 * NO_COLOR non-empty, then FORCE_COLOR (chalk's own reading of it), then TERM=dumb or a non-TTY stream, then
 * chalk's detected level.
 */
export function resolveColorLevel(env: NodeJS.ProcessEnv, isTTY: boolean, detected: ColorLevel): ColorLevel {
  if (env.NO_COLOR) return 0;
  if (env.FORCE_COLOR !== undefined) return detected;
  if (env.TERM === "dumb" || !isTTY) return 0;
  return detected;
}

/** ASCII glyphs where the console font lacks the symbols: legacy Windows console and the Linux VT. */
export function useAsciiGlyphs(env: NodeJS.ProcessEnv, platform: NodeJS.Platform): boolean {
  return (platform === "win32" && !env.WT_SESSION) || env.TERM === "linux";
}

/** A palette role at each color depth: design-system hex at truecolor, the 256 index, the 16-color ANSI name. */
interface Tone {
  hex: string;
  ansi256: number;
  basic: "green" | "magenta" | "red";
}

// SporeSec design system v2 tokens (L-brand-terminal.md "Roles"). Lime is never body text: it colors marks only.
const BRAND: Tone = { hex: "#B5E655", ansi256: 149, basic: "green" };
const ACCENT: Tone = { hex: "#DCCFF8", ansi256: 189, basic: "magenta" };
const ERROR: Tone = { hex: "#E7A9C4", ansi256: 218, basic: "red" };

type Paint = (text: string) => string;

interface Palette {
  /** Lime: the banner mark, spinner frames, the success glyph. Never the only copy of a word. */
  brand: Paint;
  /** Lilac: the tool label, a skill or command name. */
  accent: Paint;
  /** Words that report a good state ("installed", "3 passed"): ANSI green, which every terminal theme adapts. */
  success: Paint;
  warn: Paint;
  error: Paint;
  /** The muted role: hints, paths, sizes, the tagline. */
  dim: Paint;
  /** The strong role: headings, the product word. */
  bold: Paint;
}

export function createPalette(level: ColorLevel): Palette {
  const c: ChalkInstance = new Chalk({ level });
  const tone =
    (t: Tone): Paint =>
    (text) =>
      level >= 3 ? c.hex(t.hex)(text) : level === 2 ? c.ansi256(t.ansi256)(text) : c[t.basic](text);
  return {
    brand: tone(BRAND),
    accent: tone(ACCENT),
    success: (text) => c.green(text),
    warn: (text) => c.yellow(text),
    error: tone(ERROR),
    dim: (text) => c.dim(text),
    bold: (text) => c.bold(text),
  };
}

const detected = (info: typeof supportsColor): ColorLevel => (info ? info.level : 0);
/** Color level of stdout and stderr; also handed to commander so its help and errors follow the same switch. */
export const colorLevel = {
  out: resolveColorLevel(process.env, process.stdout.isTTY === true, detected(supportsColor)),
  err: resolveColorLevel(process.env, process.stderr.isTTY === true, detected(supportsColorStderr)),
};

/** Roles for stdout. Every color in the CLI goes through this object (or `glyph`), never through chalk directly. */
export const ui: Palette = createPalette(colorLevel.out);
const uiErr: Palette = createPalette(colorLevel.err);

export function glyphSet(ascii: boolean) {
  return ascii
    ? { ok: "ok", warn: "!", fail: "x", info: "-", mark: "*" }
    : { ok: "\u2713", warn: "!", fail: "\u2717", info: "\u00b7", mark: "\u25cf" };
}
const G = glyphSet(useAsciiGlyphs(process.env, process.platform));

/** Colored status glyphs for stdout lines and lists: `${glyph.ok} ts-dev`. */
export const glyph = {
  ok: ui.brand(G.ok),
  warn: ui.warn(G.warn),
  fail: ui.error(G.fail),
  info: ui.dim(G.info),
};

/** The only banner: bare `arcana` and `arcana --help`, on a TTY. */
export function bannerLines(version: string): string[] {
  return [
    "",
    `  ${ui.brand(G.mark)} ${ui.bold("sporesec")}  ${ui.bold(ui.accent("arcana"))} ${ui.dim(version)}`,
    `    ${ui.dim(TAGLINE)}`,
    "",
  ];
}

export function spinner(text: string): Ora {
  const s = ora({ text, color: false, ...(G.ok === "ok" ? { spinner: "line" as const } : {}) });
  s.spinner = { ...s.spinner, frames: s.spinner.frames.map((frame) => ui.brand(frame)) };
  return s;
}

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

/** The one ANSI stripper: colors, cursor moves, line clears and OSC links (node:util). */
export function stripAnsi(str: string): string {
  return stripVTControlCharacters(str);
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

/** `  ✓ Installed 3 skills` on stdout: past tense, names the object. */
export function printSuccess(message: string): void {
  console.log(`  ${glyph.ok} ${message}`);
}

/** `  · message` on stdout, for info and progress lines. */
export function printInfo(message: string): void {
  console.log(`  ${glyph.info} ${message}`);
}

/** `  ! warning: message` (and `    hint: ...`) on stderr. */
export function printWarning(message: string, hint?: string): void {
  console.error(`  ${uiErr.warn(`${G.warn} warning:`)} ${message}`);
  if (hint) console.error(uiErr.dim(`    hint: ${hint}`));
}

/** The error block on stderr: a blank line, `  ✗ error: message`, `    hint: next step`, a blank line. */
export function printError(message: string, hint?: string): void {
  console.error();
  console.error(`  ${uiErr.error(`${G.fail} error:`)} ${message}`);
  if (hint) console.error(uiErr.dim(`    hint: ${hint}`));
  console.error();
}

const NETWORK_PATTERNS = ["ECONNREFUSED", "ETIMEDOUT", "ENOTFOUND", "ENETUNREACH", "EAI_AGAIN"];

export function getErrorHint(err: unknown): string | undefined {
  if (!(err instanceof Error)) return undefined;
  const msg = err.message;
  if (NETWORK_PATTERNS.some((p) => msg.includes(p))) {
    return "check your internet connection and try again";
  }
  if (/\b(429|500|502|503|504)\b/.test(msg)) {
    return "try again in a moment, or check your connection";
  }
  if (msg.includes("404") || msg.includes("Not Found")) {
    return "arcana search <query> finds skills by name";
  }
  return undefined;
}

export function printErrorWithHint(err: unknown, showMessage = false): void {
  const hint = getErrorHint(err);
  if (showMessage && err instanceof Error) {
    printError(err.message, hint);
  } else if (hint) {
    console.error(uiErr.dim(`    hint: ${hint}`));
  }
}

/** One next step after a human-readable result; silent when stdout is piped. */
export function suggest(text: string): void {
  if (!process.stdout.isTTY) return;
  console.log(`  ${glyph.info} ${ui.dim("next:")} ${text}`);
  console.log();
}

export function errorAndExit(message: string, hint = "arcana doctor"): never {
  printError(message, hint);
  process.exit(1);
}

/** The one JSON writer for `--json`: indented for a person at a terminal, one line for a pipe or a script. */
export function printJson(value: unknown): void {
  console.log(JSON.stringify(value, null, process.stdout.isTTY ? 2 : undefined));
}
