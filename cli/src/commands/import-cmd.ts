import { readFileSync, existsSync } from "node:fs";
import { getProvider } from "../registry.js";
import { installSkill, writeSkillMeta } from "../utils/fs.js";
import { loadConfig } from "../utils/config.js";
import { updateLockEntry } from "../utils/integrity.js";
import { isRecord, validateSlug } from "../utils/validate.js";
import { printError, printJson } from "../utils/ui.js";

interface LockedSkill {
  name: string;
  version?: string;
  source?: string;
}

/**
 * Parse boundary for an Arcana lockfile (`arcana lock` writes ~/.arcana/arcana-lock.json): a JSON array of
 * `{skill, version, source, ...}`. The 5.x `export` manifest is named in the error, since `export` is gone.
 */
function parseLockfile(raw: string): LockedSkill[] {
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) {
    const legacy = isRecord(parsed) && Array.isArray(parsed.skills);
    throw new Error(
      legacy
        ? "This is a 5.x export manifest. Run `arcana lock` on that machine and import ~/.arcana/arcana-lock.json"
        : "Invalid lockfile: expected a JSON array of skill entries",
    );
  }
  return parsed.map((e: unknown, i) => {
    if (!isRecord(e) || typeof e.skill !== "string" || e.skill.length === 0) {
      throw new Error(`Invalid lockfile entry at index ${i}: missing skill`);
    }
    return {
      name: e.skill,
      version: typeof e.version === "string" ? e.version : undefined,
      source: typeof e.source === "string" ? e.source : undefined,
    } satisfies LockedSkill;
  });
}

export async function importCommand(file: string, opts: { json?: boolean; force?: boolean }): Promise<void> {
  if (!existsSync(file)) {
    if (opts.json) {
      printJson({ error: `File not found: ${file}` });
    } else {
      printError(`file not found: ${file}`, "arcana lock writes ~/.arcana/arcana-lock.json");
    }
    process.exit(1);
  }

  let entries: LockedSkill[];
  try {
    entries = parseLockfile(readFileSync(file, "utf-8"));
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to parse lockfile";
    if (opts.json) {
      printJson({ error: msg });
    } else {
      printError(msg);
    }
    process.exit(1);
  }

  if (entries.length === 0) {
    if (opts.json) {
      printJson({ installed: [], skipped: [], failed: [], message: "No skills in lockfile" });
    } else {
      console.log("No skills found in lockfile.");
    }
    return;
  }

  const config = loadConfig();
  const installed: string[] = [];
  const skipped: string[] = [];
  const failed: string[] = [];
  const errors: Record<string, string> = {};

  for (const entry of entries) {
    // Validate skill name
    try {
      validateSlug(entry.name, "skill name");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Invalid skill name";
      failed.push(entry.name);
      errors[entry.name] = msg;
      if (!opts.json) {
        /* v8 ignore next */
        console.error(`Skipping ${entry.name}: ${msg}`);
      }
      continue;
    }

    // Check if already installed (skip unless --force)
    const { isSkillInstalled } = await import("../utils/fs.js");
    if (isSkillInstalled(entry.name) && !opts.force) {
      skipped.push(entry.name);
      continue;
    }

    // Fetch and install
    try {
      const providerName = entry.source ?? config.defaultProvider;
      const provider = getProvider(providerName);
      const files = await provider.fetch(entry.name);

      installSkill(entry.name, files);

      const remote = await provider.info(entry.name);
      const version = remote?.version ?? entry.version ?? "0.0.0";
      writeSkillMeta(entry.name, {
        version,
        installedAt: new Date().toISOString(),
        source: provider.name,
        description: remote?.description,
        fileCount: files.length,
        sizeBytes: files.reduce((s, f) => s + f.content.length, 0),
      });
      updateLockEntry(entry.name, version, provider.name, files);
      installed.push(entry.name);

      if (!opts.json) {
        /* v8 ignore next */
        console.log(`Installed ${entry.name}`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "unknown error";
      failed.push(entry.name);
      errors[entry.name] = msg;
      if (!opts.json) {
        /* v8 ignore next */
        console.error(`Failed to install ${entry.name}: ${msg}`);
      }
    }
  }

  if (opts.json) {
    const result: Record<string, unknown> = { installed, skipped, failed };
    if (Object.keys(errors).length > 0) result.errors = errors;
    printJson(result);
  } else {
    /* v8 ignore next */
    console.log(`Import complete: ${installed.length} installed, ${skipped.length} skipped, ${failed.length} failed`);
  }

  if (failed.length > 0) process.exit(1);
}
