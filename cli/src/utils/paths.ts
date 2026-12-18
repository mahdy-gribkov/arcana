import { chmodSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";

/**
 * The one home for every filesystem location Arcana reads or writes outside a project.
 * Resolved on each call (not at import) so ARCANA_HOME and a mocked homedir apply.
 */

/** Arcana's own data directory: ARCANA_HOME when it is an absolute path, else ~/.arcana. */
export function arcanaHome(): string {
  const env = process.env.ARCANA_HOME;
  return env && isAbsolute(env) ? env : join(homedir(), ".arcana");
}

/** A file or folder inside Arcana's data directory. */
export function arcanaPath(...parts: string[]): string {
  return join(arcanaHome(), ...parts);
}

/** Default skill install directory, shared by the agent tools that read ~/.agents/skills. */
export function defaultInstallDir(): string {
  return join(homedir(), ".agents", "skills");
}

/** A path inside Claude Code's per-user directory (~/.claude). */
export function claudePath(...parts: string[]): string {
  return join(homedir(), ".claude", ...parts);
}

/** Claude Code's account and user-scope MCP file. */
export function claudeJsonPath(): string {
  return join(homedir(), ".claude.json");
}

/**
 * Create Arcana's data directory (and an optional subfolder) owner-only (0700).
 * An existing home directory is tightened to 0700 too; that chmod is best effort
 * because a read-only or foreign-owned home must not stop the command, and the
 * files inside are still written 0600 by atomicWriteSync.
 */
export function ensureArcanaDir(...parts: string[]): string {
  const home = arcanaHome();
  mkdirSync(home, { recursive: true, mode: 0o700 });
  try {
    chmodSync(home, 0o700);
  } catch {
    /* best effort: see the doc comment */
  }
  const dir = join(home, ...parts);
  if (parts.length > 0) mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}
