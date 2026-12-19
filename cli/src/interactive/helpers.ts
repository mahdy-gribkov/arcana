import * as p from "@clack/prompts";
import { CLI_VERSION } from "../constants.js";
import { clearProviderCache } from "../registry.js";
import { isInteractive } from "../utils/prompt.js";
import { ui, bannerLines } from "../utils/ui.js";

/*
 * In-place screens. @clack/prompts (1.9) has no clear or redraw option: a finished prompt stays on screen as a
 * "◇ answer" line, so a menu loop prints a new block per step. On a terminal the menu therefore runs on the
 * alternate screen (DEC 1049, as less and vim do) and each screen starts with home + erase display. The alternate
 * screen has no scrollback, so the erase removes the previous step completely, and leaving it gives back the
 * shell's screen and scrollback untouched. Plain `\x1b[2J\x1b[3J` on the main screen would also work, but erasing
 * scrollback (3J) deletes the user's own shell history, and without 3J terminals such as iTerm2 keep the old
 * blocks in scrollback. Without a terminal, or in CI, nothing is cleared and the output stays a plain log.
 */
const ALT_SCREEN_ON = "\x1b[?1049h";
const ALT_SCREEN_OFF = "\x1b[?1049l";
const CLEAR = "\x1b[H\x1b[2J";

let onAltScreen = false;

/** True when menu screens redraw in place: a terminal on stdin and stdout, and not CI. */
export function redrawsInPlace(): boolean {
  return isInteractive() && !p.isCI();
}

function onSignal(): void {
  leaveScreen();
  process.exit(130);
}

/** Switch to the alternate screen when screens redraw in place. Every exit path leaves it again. */
export function enterScreen(): void {
  if (onAltScreen || !redrawsInPlace()) return;
  process.stdout.write(ALT_SCREEN_ON);
  onAltScreen = true;
  process.on("exit", leaveScreen);
  process.on("SIGINT", onSignal);
  process.on("SIGTERM", onSignal);
}

/** Back to the main screen (idempotent). Called on return, on cancel and from the exit handler. */
export function leaveScreen(): void {
  if (!onAltScreen) return;
  process.stdout.write(ALT_SCREEN_OFF);
  onAltScreen = false;
  process.off("exit", leaveScreen);
  process.off("SIGINT", onSignal);
  process.off("SIGTERM", onSignal);
}

/** Start a menu screen: clear it (alternate screen only), then the banner (main menu) or the breadcrumb header. */
export function screen(crumbs: string[]): void {
  if (onAltScreen) process.stdout.write(CLEAR);
  console.log(bannerLines(CLI_VERSION, crumbs).join("\n"));
}

/** After a result-only view, hold it until Enter so the next screen's clear does not wipe it. Cancel also goes back. */
export async function pause(): Promise<void> {
  if (!onAltScreen) return;
  await p.select({ message: "Press Enter to go back", options: [{ value: "back", label: "Back" }] });
}

function cancelAndExit(): never {
  leaveScreen();
  clearProviderCache();
  p.cancel("Goodbye.");
  process.exit(0);
}

/** Exits on a clack cancel; afterwards the value is narrowed to the answer type. */
export function handleCancel<T>(value: T): asserts value is Exclude<T, symbol> {
  if (p.isCancel(value)) cancelAndExit();
}

/** The warning before removing folders Arcana did not install (no .arcana-meta.json). */
export function notArcanaWarning(names: string[]): string {
  const list = names.join(", ");
  return `Arcana did not install ${list} (no .arcana-meta.json). Another tool manages ${names.length === 1 ? "this folder" : "these folders"}; removing ${names.length === 1 ? "it" : "them"} can break that tool. A backup is kept.`;
}

export function truncate(str: string, max: number): string {
  return str.length > max ? str.slice(0, max) + "..." : str;
}

/** Skills in the install dir: `managed` ones carry Arcana's meta, `inCatalog` of those are in the provider's list. */
export interface InstalledSummary {
  total: number;
  managed: number;
  inCatalog: number;
  unmanaged: number;
}

export function summarizeInstalled(
  installed: { managed: string[]; foreign: string[] },
  catalog: ReadonlySet<string>,
): InstalledSummary {
  return {
    total: installed.managed.length + installed.foreign.length,
    managed: installed.managed.length,
    inCatalog: installed.managed.filter((n) => catalog.has(n)).length,
    unmanaged: installed.foreign.length,
  };
}

/** The main menu's status line. Counts only skills Arcana installed against the catalog the menu installs from. */
export function statusLine(s: InstalledSummary, catalogSize: number, providerName: string): string {
  const parts: string[] = [];
  if (catalogSize > 0) {
    let head = `${s.inCatalog}/${catalogSize} ${providerName} skills installed`;
    const otherProviders = s.managed - s.inCatalog;
    if (otherProviders > 0) head += `, ${otherProviders} from other providers`;
    parts.push(head);
  } else {
    parts.push(`${s.managed} installed`, `${providerName} catalog unavailable (offline?)`);
  }
  if (s.unmanaged > 0) parts.push(`${s.unmanaged} not installed by Arcana`);
  return parts.join(" | ");
}

export function buildMenuOptions(s: InstalledSummary) {
  const isNew = s.managed === 0;
  const options: { value: string; label: string; hint?: string }[] = [];

  if (isNew) {
    options.push({
      value: "setup",
      label: ui.accent("Get Started"),
      hint: "detect project, install recommended skills",
    });
  }
  if (s.total > 0) {
    const hint = s.unmanaged > 0 ? `${s.managed} installed, ${s.unmanaged} from other tools` : `${s.managed} installed`;
    options.push({ value: "installed", label: "Your skills", hint: `${hint}, manage & update` });
  }

  options.push({ value: "browse", label: "Browse marketplace" });
  options.push({ value: "search", label: "Search skills" });

  if (!isNew) {
    options.push({ value: "setup", label: "Get Started", hint: "detect project, add more skills" });
  }

  options.push({ value: "curate", label: "Curate context", hint: "auto-select skills for token budget" });
  options.push({ value: "doctor", label: "Health check", hint: "arcana doctor" });
  options.push({ value: "ref", label: "CLI reference" });
  options.push({ value: "exit", label: "Exit" });

  return options;
}
