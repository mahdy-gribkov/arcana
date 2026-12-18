import { spinner } from "../utils/prompt.js";
import { existsSync } from "node:fs";
import semver from "semver";
import type { Provider } from "../providers/base.js";
import type { SkillInfo } from "../types.js";
import { getInstallDir, getSkillDir, readSkillMeta } from "../utils/fs.js";
import { listInstalledSkills } from "../utils/installed.js";
import { getProvider } from "../registry.js";
import { ui, printError, printJson } from "../utils/ui.js";
import { loadConfig } from "../utils/config.js";
import { validateSlug } from "../utils/validate.js";
import { installOneCore } from "../utils/install-core.js";

function isNewer(remoteVersion: string, localVersion: string | undefined): boolean {
  const local = semver.valid(semver.coerce(localVersion)) ?? "0.0.0";
  const remote = semver.valid(semver.coerce(remoteVersion)) ?? "0.0.0";
  return semver.gt(remote, local);
}

interface PlannedUpdate {
  name: string;
  from: string;
  to: string;
  provider: Provider;
  remote: SkillInfo;
}

export interface UpdatePlan {
  updates: PlannedUpdate[];
  upToDate: string[];
  /** Not updated, and not an error for --all: the reason per skill. */
  skipped: Record<string, string>;
  /** A named skill that cannot be updated, or a provider that failed: the reason per skill. */
  failed: Record<string, string>;
}

/**
 * The provider a skill was installed from, by the name in its meta. A configured provider, or the
 * `owner/repo` the user passed to `install --provider`. Returns null instead of exiting for any other name.
 */
function providerFor(source: string): Provider | null {
  const configured = loadConfig().providers.some((p) => p.name === source);
  return configured || source.includes("/") ? getProvider(source) : null;
}

/**
 * Decide what to update. A skill is updated only from the provider that installed it (its meta's `source`),
 * and only when Arcana installed it: a folder without Arcana's meta belongs to the user or another tool.
 * `explicit` (names given on the command line) turns every skip into a failure. `onlyProvider` limits the
 * plan to skills installed from that provider. Each provider's list is read once.
 */
export async function planUpdates(
  names: string[],
  opts: { explicit: boolean; onlyProvider?: string },
): Promise<UpdatePlan> {
  const plan: UpdatePlan = { updates: [], upToDate: [], skipped: {}, failed: {} };
  const skip = (name: string, reason: string): void => {
    if (opts.explicit) plan.failed[name] = reason;
    else plan.skipped[name] = reason;
  };
  const lists = new Map<string, Promise<Map<string, SkillInfo>>>();

  for (const name of names) {
    if (!existsSync(getSkillDir(name))) {
      plan.failed[name] = "Not installed";
      continue;
    }
    const meta = readSkillMeta(name);
    if (!meta) {
      skip(name, "not installed by Arcana (no .arcana-meta.json); arcana install --force replaces it");
      continue;
    }
    if (opts.onlyProvider && meta.source !== opts.onlyProvider) {
      skip(name, `installed from ${meta.source}, not ${opts.onlyProvider}`);
      continue;
    }
    const provider = providerFor(meta.source);
    if (!provider) {
      skip(name, `provider ${meta.source} is not configured (arcana providers)`);
      continue;
    }
    let list = lists.get(provider.name);
    if (!list) {
      list = provider.list().then((skills) => new Map(skills.map((s) => [s.name, s])));
      lists.set(provider.name, list);
    }
    let remote: SkillInfo | undefined;
    try {
      remote = (await list).get(name);
    } catch (err) {
      plan.failed[name] = `Failed to list ${provider.name}: ${err instanceof Error ? err.message : "unknown error"}`;
      continue;
    }
    if (!remote) {
      skip(name, `not on ${provider.name}`);
      continue;
    }
    if (isNewer(remote.version, meta.version)) {
      plan.updates.push({ name, from: meta.version, to: remote.version, provider, remote });
    } else {
      plan.upToDate.push(name);
    }
  }
  return plan;
}

export async function updateCommand(
  skills: string[],
  opts: { all?: boolean; provider?: string; dryRun?: boolean; json?: boolean },
): Promise<void> {
  if (skills.length === 0 && !opts.all) {
    if (opts.json) {
      printJson({ error: "Specify a skill name or use --all" });
    } else {
      /* v8 ignore start */
      printError("specify a skill name or use --all", "arcana update --help");
      console.log(ui.dim("  Usage: arcana update <skill> [skill2 ...]"));
      console.log(ui.dim("         arcana update --all"));
      console.log();
      /* v8 ignore stop */
    }
    process.exit(1);
  }

  for (const name of skills) {
    try {
      validateSlug(name, "skill name");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Invalid skill name";
      if (opts.json) printJson({ updated: [], upToDate: [], skipped: [], failed: skills, error: msg });
      else printError(msg);
      process.exit(1);
    }
  }

  const explicit = !opts.all;
  // Nothing installed is success for --all; a named skill still fails below as "not installed" (exit 1).
  const names = opts.all ? (existsSync(getInstallDir()) ? listInstalledSkills() : []) : skills;

  const s = spinner({ quiet: opts.json });
  s.start(`Checking ${names.length} skill${names.length === 1 ? "" : "s"} for updates...`);
  const plan = await planUpdates(names, { explicit, onlyProvider: opts.provider });

  const failed: Record<string, string> = { ...plan.failed };
  const updated: string[] = [];
  if (!opts.dryRun) {
    for (const [i, u] of plan.updates.entries()) {
      s.message(`Updating ${ui.bold(u.name)} (${i + 1}/${plan.updates.length})...`);
      try {
        const result = await installOneCore(u.name, u.provider, { remote: u.remote });
        if (result.success) updated.push(u.name);
        else failed[u.name] = result.error ?? "Update failed";
      } catch (err) {
        failed[u.name] = err instanceof Error ? err.message : "Update failed";
      }
    }
  }

  const skippedNames = Object.keys(plan.skipped);
  const failedNames = Object.keys(failed);
  const reasons = {
    ...(skippedNames.length > 0 ? { skippedReasons: plan.skipped } : {}),
    ...(failedNames.length > 0 ? { errors: failed } : {}),
  };

  if (opts.json) {
    if (opts.dryRun) {
      printJson({
        dryRun: true,
        wouldUpdate: plan.updates.map(({ name, from, to }) => ({ name, from, to })),
        upToDate: plan.upToDate,
        skipped: skippedNames,
        failed: failedNames,
        ...reasons,
      });
    } else {
      printJson({ updated, upToDate: plan.upToDate, skipped: skippedNames, failed: failedNames, ...reasons });
    }
  } else {
    /* v8 ignore start */
    s.stop(opts.dryRun ? "Checked" : "Update complete");
    if (opts.dryRun) {
      if (plan.updates.length === 0) console.log(ui.dim("  Nothing to update."));
      for (const u of plan.updates) console.log(`  ${ui.bold(u.name)}: v${u.from} -> v${u.to}`);
    } else {
      const parts = [`${updated.length} updated`, `${plan.upToDate.length} up to date`];
      if (skippedNames.length > 0) parts.push(`${skippedNames.length} skipped`);
      if (failedNames.length > 0) parts.push(`${failedNames.length} failed`);
      console.log(ui.dim(`  ${parts.join(", ")}`));
    }
    for (const [name, reason] of Object.entries(plan.skipped)) console.log(ui.dim(`  skipped ${name}: ${reason}`));
    for (const [name, reason] of Object.entries(failed)) console.error(ui.dim(`  failed ${name}: ${reason}`));
    console.log();
    /* v8 ignore stop */
  }
  if (failedNames.length > 0) process.exit(1);
}
