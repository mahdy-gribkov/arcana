import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import * as p from "@clack/prompts";
import { getInstallDir, readSkillMeta } from "../utils/fs.js";
import { listInstalledSkills } from "../utils/installed.js";
import { readLockfile, writeLockfile, hashSkillFiles, readSkillFiles, type LockEntry } from "../utils/integrity.js";
import { ui, printErrorWithHint, printJson } from "../utils/ui.js";
import { CLI_VERSION, OFFICIAL_REPO_SLUG } from "../constants.js";

export function lockCommand(opts: { ci?: boolean; sbom?: boolean; json?: boolean }): void {
  if (opts.sbom) {
    return sbomMode();
  }
  if (opts.ci) {
    return ciMode(opts.json);
  }
  return generateMode(opts.json);
}

function generateMode(json?: boolean): void {
  /* v8 ignore start */
  if (!json) {
    console.log();
    p.intro(ui.bold("Generate lockfile"));
  }
  /* v8 ignore stop */

  const installDir = getInstallDir();
  if (!existsSync(installDir)) {
    if (json) {
      printJson({ action: "generate", entries: 0, path: "~/.arcana/arcana-lock.json" });
      writeLockfile([]);
      return;
    }
    /* v8 ignore start */
    p.log.info("No skills installed. Lockfile written with 0 entries.");
    writeLockfile([]);
    return;
    /* v8 ignore stop */
  }

  const dirs = listInstalledSkills();

  const entries: LockEntry[] = [];

  for (const name of dirs) {
    const skillDir = join(installDir, name);
    const hash = hashSkillFiles(readSkillFiles(skillDir));

    const meta = readSkillMeta(name);
    entries.push({
      skill: name,
      version: meta?.version ?? "0.0.0",
      hash,
      source: meta?.source ?? "unknown",
      installedAt: meta?.installedAt ?? new Date().toISOString(),
    });
  }

  writeLockfile(entries);

  if (json) {
    printJson({ action: "generate", entries: entries.length, path: "~/.arcana/arcana-lock.json" });
    return;
  }
  /* v8 ignore start */
  p.log.success(`Lockfile written with ${entries.length} entries.`);
  p.outro(ui.dim("~/.arcana/arcana-lock.json"));
  /* v8 ignore stop */
}

function ciMode(json?: boolean): void {
  /* v8 ignore start */
  if (!json) {
    console.log();
    p.intro(ui.bold("Validate lockfile"));
  }
  /* v8 ignore stop */

  const existing = readLockfile();
  if (existing.length === 0) {
    const lockPath = join(getInstallDir(), "..", "arcana-lock.json");
    if (!existsSync(lockPath)) {
      if (json) {
        console.log(
          JSON.stringify({
            action: "ci",
            valid: false,
            mismatches: [],
            missing: [],
            extra: [],
            error: "No lockfile found",
          }),
        );
        process.exit(1);
      }
      /* v8 ignore start */
      printErrorWithHint(new Error("No lockfile found. Run `arcana lock` first to generate one."), true);
      process.exit(1);
      /* v8 ignore stop */
    }
  }

  const installDir = getInstallDir();
  const installedDirs = listInstalledSkills();

  const lockedNames = new Set(existing.map((e) => e.skill));
  const installedNames = new Set(installedDirs);

  const mismatches: string[] = [];
  const missing: string[] = [];
  const extra: string[] = [];

  // Check each lockfile entry against installed state
  for (const entry of existing) {
    if (!installedNames.has(entry.skill)) {
      missing.push(entry.skill);
      continue;
    }

    const skillDir = join(installDir, entry.skill);
    const hash = hashSkillFiles(readSkillFiles(skillDir));

    if (hash !== entry.hash) {
      mismatches.push(entry.skill);
    }
  }

  // Check for extra skills not in lockfile
  for (const name of installedDirs) {
    if (!lockedNames.has(name)) {
      extra.push(name);
    }
  }

  const valid = mismatches.length === 0 && missing.length === 0 && extra.length === 0;

  if (json) {
    printJson({ action: "ci", valid, mismatches, missing, extra });
    if (!valid) process.exit(1);
    return;
  }

  /* v8 ignore start */
  if (valid) {
    p.log.success("Lockfile matches installed state.");
    p.outro(ui.dim("All entries verified."));
  } else {
    if (mismatches.length > 0) {
      p.log.error(`Hash mismatch: ${mismatches.join(", ")}`);
    }
    if (missing.length > 0) {
      p.log.error(`Missing from disk: ${missing.join(", ")}`);
    }
    if (extra.length > 0) {
      p.log.warn(`Extra (not in lockfile): ${extra.join(", ")}`);
    }
    p.outro(ui.dim("Lockfile validation failed."));
  }

  if (!valid) {
    process.exit(1);
  }
  /* v8 ignore stop */
}

// SPDX 2.3 (https://spdx.github.io/spdx-spec/v2.3/), validated against the official JSON schema in the tests.
const SPDX_DOCUMENT_ID = "SPDXRef-DOCUMENT";
const SPDX_NOASSERTION = "NOASSERTION";
const SHA256_HEX = /^[0-9a-f]{64}$/;
/** GitHub repo of each named provider; a provider without a name is stored as its "owner/repo" slug. */
const PROVIDER_REPOS: Record<string, string> = { arcana: OFFICIAL_REPO_SLUG, anthropics: "anthropics/skills" };
const REPO_SLUG = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

interface SpdxPackage {
  SPDXID: string;
  name: string;
  versionInfo?: string;
  supplier: string;
  downloadLocation: string;
  filesAnalyzed: false;
  checksums?: Array<{ algorithm: "SHA256"; checksumValue: string }>;
  licenseConcluded: string;
  licenseDeclared: string;
  copyrightText: string;
  comment?: string;
}

/** An SPDX element id holds letters, digits, "." and "-" only, and is unique in the document. */
function packageId(name: string, used: Set<string>): string {
  const base = `SPDXRef-Package-${name.replace(/[^A-Za-z0-9.-]/g, "-")}`;
  let id = base;
  for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
  used.add(id);
  return id;
}

/** VCS location in SPDX form: git+https://github.com/<owner>/<repo>.git#skills/<name>. */
function downloadLocation(source: string, name: string): string {
  const repo = PROVIDER_REPOS[source] ?? (REPO_SLUG.test(source) ? source : undefined);
  return repo ? `git+https://github.com/${repo}.git#skills/${name}` : SPDX_NOASSERTION;
}

function sbomMode(): void {
  const dirs = listInstalledSkills();
  const lockEntries = readLockfile();
  const lockMap = new Map(lockEntries.map((e) => [e.skill, e]));
  const usedIds = new Set<string>([SPDX_DOCUMENT_ID]);

  const packages: SpdxPackage[] = dirs.map((name) => {
    const meta = readSkillMeta(name);
    const lock = lockMap.get(name);
    const source = meta?.source ?? lock?.source ?? "local";
    const version = meta?.version ?? lock?.version;
    const official = source === "arcana";

    const pkg: SpdxPackage = {
      SPDXID: packageId(name, usedIds),
      name,
      ...(version ? { versionInfo: version } : {}),
      supplier: official ? "Organization: SporeSec" : SPDX_NOASSERTION,
      downloadLocation: downloadLocation(source, name),
      filesAnalyzed: false,
      licenseConcluded: SPDX_NOASSERTION,
      // Every official skill is Apache-2.0 (validate --cross enforces it); other sources are not asserted.
      licenseDeclared: official ? "Apache-2.0" : SPDX_NOASSERTION,
      copyrightText: SPDX_NOASSERTION,
    };
    if (lock?.hash && SHA256_HEX.test(lock.hash)) {
      pkg.checksums = [{ algorithm: "SHA256", checksumValue: lock.hash }];
      pkg.comment = "SHA256 is the arcana lockfile hash: the skill's files concatenated in path order.";
    }
    return pkg;
  });

  const sbom = {
    spdxVersion: "SPDX-2.3",
    dataLicense: "CC0-1.0",
    SPDXID: SPDX_DOCUMENT_ID,
    name: "arcana-skills-sbom",
    // A unique URI under the project's own GitHub home.
    documentNamespace: `https://github.com/${OFFICIAL_REPO_SLUG}/sbom/${randomUUID()}`,
    creationInfo: {
      // SPDX dates are UTC to the second: YYYY-MM-DDThh:mm:ssZ.
      created: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
      creators: [`Tool: arcana-${CLI_VERSION}`],
    },
    packages,
    relationships: packages.map((pkg) => ({
      spdxElementId: SPDX_DOCUMENT_ID,
      relationshipType: "DESCRIBES",
      relatedSpdxElement: pkg.SPDXID,
    })),
  };

  printJson(sbom, { indent: true });
}
