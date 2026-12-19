import { existsSync, readdirSync, rmSync, statSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { ui, printJson } from "../utils/ui.js";
import { listSymlinks, removableSymlinks } from "../utils/fs.js";
import { arcanaPath } from "../utils/paths.js";

interface CleanResult {
  dryRun: boolean;
  actions: number;
  reclaimedBytes: number;
  removedSymlinks: string[];
  removedCacheFiles: string[];
  failedSymlinks?: string[];
}

/**
 * Plan, and with --yes run, a cleanup of Arcana's own data: broken links in ~/.claude/skills that point
 * into Arcana's install dir, and ~/.arcana/cache. Other links are reported, never deleted. Nothing is
 * deleted without --yes. A removal that fails sets exit code 1.
 */
export function cleanCommand(opts: { yes?: boolean; dryRun?: boolean; json?: boolean }): void {
  const dryRun = opts.dryRun === true || opts.yes !== true;

  if (dryRun && !opts.json) console.log(ui.warn("  Preview only: nothing is deleted without --yes\n"));

  const result: CleanResult = {
    dryRun,
    actions: 0,
    reclaimedBytes: 0,
    removedSymlinks: [],
    removedCacheFiles: [],
  };

  // 1. Clean broken symlinks
  const failedSymlinks: string[] = [];
  /* v8 ignore next */
  if (!opts.json) console.log(ui.bold("  Symlinks"));
  for (const link of removableSymlinks()) {
    if (!dryRun) {
      try {
        unlinkSync(link.fullPath);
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
  for (const link of listSymlinks().filter((s) => s.broken && !s.intoInstallDir)) {
    /* v8 ignore next */
    if (!opts.json) console.log(`  ${ui.dim("  Left alone (not made by Arcana):")} ${link.name}`);
  }

  // 2. Arcana disk cache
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

  if (failedSymlinks.length > 0) {
    result.failedSymlinks = failedSymlinks;
    process.exitCode = 1;
  }

  if (opts.json) {
    printJson({ ...result, reclaimedMB: Number((result.reclaimedBytes / (1024 * 1024)).toFixed(1)) }, { indent: true });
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
  console.log();
}
