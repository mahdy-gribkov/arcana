import { stripVTControlCharacters, styleText } from "node:util";
import ora, { type Ora } from "ora";

/** The one tagline: README, banner.svg, the root help and package.json `description` start with it. */
export const TAGLINE = "Context intelligence for AI coding agents";

type ColorLevel = 0 | 1 | 2 | 3;

/**
 * The one color switch (L-brand-terminal.md "Color detection"), first match wins:
 * NO_COLOR non-empty, then FORCE_COLOR (its own level, even when piped), then TERM=dumb or a non-TTY stream, then
 * the terminal's detected level.
 */
export function resolveColorLevel(env: NodeJS.ProcessEnv, isTTY: boolean, detected: ColorLevel): ColorLevel {
  if (env.NO_COLOR) return 0;
  if (env.FORCE_COLOR !== undefined) return forcedLevel(env.FORCE_COLOR);
  if (env.TERM === "dumb" || !isTTY) return 0;
  return detected;
}

/** FORCE_COLOR as the de facto standard reads it: "0" or "false" off, "" or "true" or "1" basic, "2" 256, "3" truecolor. */
export function forcedLevel(value: string): ColorLevel {
  if (value === "false" || value === "0") return 0;
  const n = Number.parseInt(value, 10);
  return n === 2 ? 2 : n >= 3 ? 3 : 1;
}

/** A TTY's own color depth (node:tty getColorDepth: 1, 4, 8 or 24 bits) as a level; a pipe has none. */
export function terminalLevel(stream: NodeJS.WriteStream, env: NodeJS.ProcessEnv): ColorLevel {
  // isTTY alone is not proof: wrappers and tests set it on plain streams that have no getColorDepth.
  if (!stream.isTTY || typeof stream.getColorDepth !== "function") return 0;
  const depth = stream.getColorDepth(env);
  return depth >= 24 ? 3 : depth >= 8 ? 2 : depth >= 4 ? 1 : 0;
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

type Format = "green" | "magenta" | "red" | "yellow" | "dim" | "bold";

/** A foreground color by SGR parameters (38;2;r;g;b or 38;5;n), closed with 39; a nested close re-opens it. */
function foreground(params: string): Paint {
  const open = `\x1b[${params}m`;
  const close = "\x1b[39m";
  return (text) => open + text.replaceAll(close, close + open) + close;
}

function truecolor(hex: string): string {
  const n = Number.parseInt(hex.slice(1), 16);
  return `38;2;${(n >> 16) & 255};${(n >> 8) & 255};${n & 255}`;
}

/**
 * The roles at one color level. Named styles go through node:util styleText; the level was already decided by
 * resolveColorLevel, so validateStream is off. Design-system hex and 256 indexes have no styleText name, so they
 * are written as SGR codes.
 */
export function createPalette(level: ColorLevel): Palette {
  const style =
    (format: Format): Paint =>
    (text) =>
      level === 0 ? text : styleText(format, text, { validateStream: false });
  const tone = (t: Tone): Paint =>
    level >= 3 ? foreground(truecolor(t.hex)) : level === 2 ? foreground(`38;5;${t.ansi256}`) : style(t.basic);
  return {
    brand: tone(BRAND),
    accent: tone(ACCENT),
    success: style("green"),
    warn: style("yellow"),
    error: tone(ERROR),
    dim: style("dim"),
    bold: style("bold"),
  };
}

/** Color level of stdout and stderr; also handed to commander so its help and errors follow the same switch. */
export const colorLevel = {
  out: resolveColorLevel(process.env, process.stdout.isTTY, terminalLevel(process.stdout, process.env)),
  err: resolveColorLevel(process.env, process.stderr.isTTY, terminalLevel(process.stderr, process.env)),
};

/** Roles for stdout. Every color in the CLI goes through this object (or `glyph`), never through escape codes. */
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

/**
 * The one JSON writer: indented for a person at a terminal, one line for a pipe or a script. `indent` keeps a
 * document people save and diff (the export manifest and SBOM) indented when piped to a file.
 */
export function printJson(value: unknown, opts: { indent?: boolean } = {}): void {
  console.log(JSON.stringify(value, null, opts.indent || process.stdout.isTTY ? 2 : undefined));
}
