import { existsSync, readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { ui, banner } from "../utils/ui.js";
import { getDirSize, listSymlinks, isOrphanedProject } from "../utils/fs.js";

interface CleanResult {
  dryRun: boolean;
  actions: number;
  reclaimedBytes: number;
  removedSymlinks: string[];
  removedProjects: { name: string; sizeMB: string; reason: string }[];
  removedCacheFiles: string[];
  removedSessionLogs: { project: string; file: string; sizeMB: string; daysOld: number; reason: string }[];
  purgedDirs: { name: string; sizeMB: string }[];
  failedSymlinks?: string[];
}

import {
  STALE_PROJECT_DAYS,
  AGENT_LOG_MAX_AGE_DAYS,
  MAIN_LOG_MAX_AGE_DAYS,
  CLAUDE_AUXILIARY_DIRS,
} from "../constants.js";
import { arcanaPath, claudePath } from "../utils/paths.js";

function purgeDir(dir: string, dryRun: boolean): number {
  if (!existsSync(dir)) return 0;
  let reclaimed = 0;
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    try {
      const stat = statSync(full);
      reclaimed += stat.isDirectory() ? getDirSize(full) : stat.size;
      if (!dryRun) rmSync(full, { recursive: true, force: true });
    } catch {
      /* skip locked files */
    }
  }
  return reclaimed;
}

function isAgentLog(filename: string): boolean {
  return filename.startsWith("agent-") && filename.endsWith(".jsonl");
}

/**
 * Plan, and with --yes run, a cleanup.
 * Default scope is Arcana's own data: broken skill symlinks in ~/.claude/skills and ~/.arcana/cache.
 * Claude Code's data (~/.claude/projects transcripts, session logs, file-history, debug, todos, plans)
 * belongs to Claude Code and is planned only with --claude-data. Nothing is deleted without --yes.
 */
export async function cleanCommand(opts: {
  yes?: boolean;
  dryRun?: boolean;
  claudeData?: boolean;
  aggressive?: boolean;
  keepDays?: number;
  trim?: boolean;
  json?: boolean;
}): Promise<void> {
  // --trim: session bloat trimming (large tool results, base64)
  if (opts.trim) {
    const { findLatestSession } = await import("../utils/sessions.js");
    const { analyzeSession, trimSession } = await import("../session/trim.js");
    const sessionPath = findLatestSession(process.cwd());
    if (!sessionPath) {
      if (opts.json) {
        console.log(JSON.stringify({ error: "No session found" }));
        return;
      }
      /* v8 ignore start */
      console.log(`${ui.warn("[!!]")} No session found for current project.`);
      return;
      /* v8 ignore stop */
    }
    if (opts.dryRun) {
      const analysis = analyzeSession(sessionPath);
      if (opts.json) {
        console.log(JSON.stringify(analysis));
        return;
      }
      /* v8 ignore start */
      banner();
      console.log(ui.bold("  Trim Analysis (dry run)\n"));
      console.log(`  Original: ${(analysis.originalBytes / 1024).toFixed(0)} KB (${analysis.originalLines} lines)`);
      console.log(`  Would trim: ${(analysis.savedBytes / 1024).toFixed(0)} KB (${analysis.savedPct}%)`);
      console.log(`  Tool results > 500 chars: ${analysis.toolResultsTrimmed}`);
      console.log(`  Base64 images: ${analysis.base64Removed}`);
      console.log();
      return;
      /* v8 ignore stop */
    }
    const trimmed = trimSession(sessionPath);
    if (!trimmed) {
      if (opts.json) {
        console.log(JSON.stringify({ error: "Trim failed" }));
        return;
      }
      /* v8 ignore start */
      console.log(`${ui.warn("[!!]")} Trim failed.`);
      return;
      /* v8 ignore stop */
    }
    if (opts.json) {
      console.log(JSON.stringify({ ...trimmed.result, destPath: trimmed.destPath }));
      return;
    }
    /* v8 ignore start */
    banner();
    console.log(ui.bold("  Session Trim\n"));
    console.log(
      `  ${ui.success("[OK]")} Saved ${(trimmed.result.savedBytes / 1024).toFixed(0)} KB (${trimmed.result.savedPct}%)`,
    );
    console.log(`  Tool results trimmed: ${trimmed.result.toolResultsTrimmed}`);
    console.log(`  Base64 removed: ${trimmed.result.base64Removed}`);
    console.log(ui.dim(`  Trimmed copy: ${trimmed.destPath}`));
    console.log(ui.dim("  Original session unchanged."));
    console.log();
    return;
    /* v8 ignore stop */
  }

  if (!opts.claudeData && (opts.aggressive || opts.keepDays !== undefined)) {
    const error = "--aggressive and --keep-days apply to Claude Code session logs; add --claude-data.";
    process.exitCode = 1;
    if (opts.json) console.log(JSON.stringify({ error }));
    else console.error(`${ui.error("[XX]")} ${error}`);
    return;
  }

  if (!opts.json) banner();

  const dryRun = opts.dryRun === true || opts.yes !== true;
  const aggressive = opts.aggressive ?? false;
  const keepDays = opts.keepDays ?? MAIN_LOG_MAX_AGE_DAYS;
  const agentKeepDays = aggressive ? 0 : AGENT_LOG_MAX_AGE_DAYS;
  const mainKeepDays = aggressive ? 0 : keepDays;

  if (dryRun && !opts.json) console.log(ui.warn("  Preview only: nothing is deleted without --yes\n"));
  if (aggressive && !opts.json) console.log(ui.warn("  Aggressive: every Claude Code session log is targeted\n"));

  const result: CleanResult = {
    dryRun,
    actions: 0,
    reclaimedBytes: 0,
    removedSymlinks: [],
    removedProjects: [],
    removedCacheFiles: [],
    removedSessionLogs: [],
    purgedDirs: [],
  };

  // 1. Clean broken symlinks
  const failedSymlinks: string[] = [];
  /* v8 ignore next */
  if (!opts.json) console.log(ui.bold("  Symlinks"));
  for (const link of listSymlinks().filter((s) => s.broken)) {
    if (!dryRun) {
      try {
        rmSync(link.fullPath);
      } catch (err) {
        /* v8 ignore next 4 */
        if (!opts.json)
          console.log(
            `  ${ui.warn("  Could not remove:")} ${link.name} ${ui.dim(`(${err instanceof Error ? err.message : "unknown"})`)}`,
          );
        failedSymlinks.push(link.name);
        continue;
      }
    }
    /* v8 ignore next */
    if (!opts.json) console.log(`  ${ui.dim("  Remove broken:")} ${link.name}`);
    result.removedSymlinks.push(link.name);
    result.actions++;
  }
  /* v8 ignore next */
  if (result.removedSymlinks.length === 0 && !opts.json) console.log(ui.dim("    No broken symlinks"));

  // 2-4. Claude Code's own data, only when asked by name
  if (opts.claudeData) cleanClaudeData(result, { dryRun, agentKeepDays, mainKeepDays, aggressive, json: opts.json });

  // 5. Arcana disk cache
  /* v8 ignore next */
  if (!opts.json) console.log(ui.bold("\n  Arcana Cache"));
  const cacheDir = arcanaPath("cache");
  if (existsSync(cacheDir)) {
    for (const file of readdirSync(cacheDir)) {
      const full = join(cacheDir, file);
      let size: number;
      try {
        size = statSync(full).size;
        if (!dryRun) rmSync(full, { force: true });
      } catch {
        continue;
      }
      result.reclaimedBytes += size;
      /* v8 ignore next */
      if (!opts.json) console.log(`    ${ui.dim("Remove:")} ${file}`);
      result.removedCacheFiles.push(file);
      result.actions++;
    }
  }
  /* v8 ignore next */
  if (result.removedCacheFiles.length === 0 && !opts.json) console.log(ui.dim("    Empty"));

  if (failedSymlinks.length > 0) result.failedSymlinks = failedSymlinks;

  if (opts.json) {
    console.log(
      JSON.stringify(
        {
          ...result,
          reclaimedMB: Number((result.reclaimedBytes / (1024 * 1024)).toFixed(1)),
        },
        null,
        2,
      ),
    );
    return;
  }

  console.log();
  const mb = (result.reclaimedBytes / (1024 * 1024)).toFixed(1);
  if (result.actions === 0) {
    console.log(ui.success("  Nothing to clean."));
  } else if (dryRun) {
    console.log(`  ${result.actions} items, ${mb} MB. Run again with --yes to delete them.`);
  } else {
    console.log(ui.success(`  Removed ${result.actions} items, reclaimed ${mb} MB.`));
  }
  if (!opts.claudeData) {
    console.log(ui.dim("  Claude Code transcripts and logs were not checked; add --claude-data to include them."));
  }
  console.log();
}

function cleanClaudeData(
  result: CleanResult,
  opts: { dryRun: boolean; agentKeepDays: number; mainKeepDays: number; aggressive: boolean; json?: boolean },
): void {
  const { dryRun, agentKeepDays, mainKeepDays, aggressive } = opts;
  /* v8 ignore next */
  if (!opts.json) console.log(ui.bold("\n  Claude Code Project Data"));
  const projectsDir = claudePath("projects");
  if (existsSync(projectsDir)) {
    for (const entry of readdirSync(projectsDir)) {
      const projDir = join(projectsDir, entry);
      if (!statSync(projDir).isDirectory()) continue;
      if (entry === "memory" || entry.startsWith(".")) continue;

      const orphaned = isOrphanedProject(entry);

      let newest = 0;
      try {
        for (const file of readdirSync(projDir)) {
          const stat = statSync(join(projDir, file));
          if (stat.mtimeMs > newest) newest = stat.mtimeMs;
        }
      } catch {
        continue;
      }

      const daysOld = (Date.now() - newest) / (1000 * 60 * 60 * 24);
      const shouldRemove = orphaned || daysOld > STALE_PROJECT_DAYS;

      if (shouldRemove) {
        const size = getDirSize(projDir);
        result.reclaimedBytes += size;
        const mb = (size / (1024 * 1024)).toFixed(1);
        const reason = orphaned ? "orphaned (source deleted)" : `stale (${Math.floor(daysOld)}d old)`;
        if (!dryRun) rmSync(projDir, { recursive: true, force: true });
        /* v8 ignore next */
        if (!opts.json) console.log(`    ${ui.dim("Remove:")} ${entry} ${ui.dim(`(${mb} MB, ${reason})`)}`);
        result.removedProjects.push({ name: entry, sizeMB: mb, reason });
        result.actions++;
      }
    }
  }
  /* v8 ignore next */
  if (result.removedProjects.length === 0 && !opts.json) console.log(ui.dim("    No orphaned or stale projects"));

  // 3. Tiered session log cleanup
  // - Agent logs (agent-*.jsonl): delete after 7 days (never resumed, bulk of bloat)
  // - Main sessions (UUID.jsonl): delete after 30 days (configurable with --keep-days)
  // - Aggressive mode: delete everything regardless of age
  /* v8 ignore start */
  if (!opts.json) {
    console.log(ui.bold("\n  Session Logs"));
    if (!aggressive) {
      console.log(ui.dim(`    Agent logs: remove >${agentKeepDays}d | Main sessions: remove >${mainKeepDays}d`));
    }
  }
  /* v8 ignore stop */

  let logCount = 0;
  // A project folder already planned for removal is counted once, as a whole, never again per log.
  const removedProjects = new Set(result.removedProjects.map((proj) => proj.name));
  if (existsSync(projectsDir)) {
    const now = Date.now();
    for (const entry of readdirSync(projectsDir)) {
      const projDir = join(projectsDir, entry);
      if (removedProjects.has(entry) || !existsSync(projDir)) continue;
      if (!statSync(projDir).isDirectory()) continue;
      if (entry === "memory" || entry.startsWith(".")) continue;

      // Scan all files in project dir (not recursive, JSONL files are at top level)
      for (const file of readdirSync(projDir)) {
        if (!file.endsWith(".jsonl")) continue;
        const fullPath = join(projDir, file);
        let stat;
        try {
          stat = statSync(fullPath);
        } catch {
          continue;
        }

        const daysOld = (now - stat.mtimeMs) / (1000 * 60 * 60 * 24);
        const isAgent = isAgentLog(file);
        const maxAge = isAgent ? agentKeepDays : mainKeepDays;

        if (daysOld > maxAge) {
          const sizeMB = stat.size / (1024 * 1024);
          result.reclaimedBytes += stat.size;
          if (!dryRun) {
            try {
              rmSync(fullPath, { force: true });
            } catch {
              continue;
            }
          }
          const reason = isAgent ? "agent log" : "main session";
          /* v8 ignore next 4 */
          if (!opts.json)
            console.log(
              `    ${ui.dim("Remove:")} ${entry}/${file} ${ui.dim(`(${sizeMB.toFixed(1)} MB, ${Math.floor(daysOld)}d, ${reason})`)}`,
            );
          result.removedSessionLogs.push({
            project: entry,
            file,
            sizeMB: sizeMB.toFixed(1),
            daysOld: Math.floor(daysOld),
            reason,
          });
          logCount++;
          result.actions++;
        }
      }

      // Also clean agent subdirectories (UUID dirs containing agent subfiles)
      for (const sub of readdirSync(projDir)) {
        const subPath = join(projDir, sub);
        try {
          if (!statSync(subPath).isDirectory()) continue;
          if (sub === "memory") continue;
          // Check if directory is old enough
          const stat = statSync(subPath);
          const daysOld = (now - stat.mtimeMs) / (1000 * 60 * 60 * 24);
          if (daysOld > agentKeepDays) {
            const size = getDirSize(subPath);
            if (size === 0) continue;
            result.reclaimedBytes += size;
            if (!dryRun) rmSync(subPath, { recursive: true, force: true });
            const mb = (size / (1024 * 1024)).toFixed(1);
            /* v8 ignore next 4 */
            if (!opts.json)
              console.log(
                `    ${ui.dim("Remove:")} ${entry}/${sub}/ ${ui.dim(`(${mb} MB, ${Math.floor(daysOld)}d, session dir)`)}`,
              );
            result.removedSessionLogs.push({
              project: entry,
              file: sub + "/",
              sizeMB: mb,
              daysOld: Math.floor(daysOld),
              reason: "session dir",
            });
            logCount++;
            result.actions++;
          }
        } catch {
          continue;
        }
      }
    }
  }
  /* v8 ignore next */
  if (logCount === 0 && !opts.json) console.log(ui.dim("    No session logs to trim"));

  // 4. Purge auxiliary directories
  /* v8 ignore next */
  if (!opts.json) console.log(ui.bold("\n  Auxiliary Data"));
  const claudeDir = claudePath();
  for (const dirName of CLAUDE_AUXILIARY_DIRS) {
    const dir = join(claudeDir, dirName);
    if (!existsSync(dir)) continue;
    const size = getDirSize(dir);
    if (size === 0) continue;
    const mb = (size / (1024 * 1024)).toFixed(1);
    const reclaimed = dryRun ? size : purgeDir(dir, false);
    result.reclaimedBytes += reclaimed;
    /* v8 ignore next */
    if (!opts.json) console.log(`    ${ui.dim("Purge:")} ${dirName}/ ${ui.dim(`(${mb} MB)`)}`);
    result.purgedDirs.push({ name: dirName, sizeMB: mb });
    result.actions++;
  }
  /* v8 ignore next */
  if (result.purgedDirs.length === 0 && !opts.json) console.log(ui.dim("    All clean"));
}
