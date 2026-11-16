import { randomUUID } from "node:crypto";
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { getInstallDir, readSkillMeta } from "../utils/fs.js";
import { readLockfile } from "../utils/integrity.js";
import { OFFICIAL_REPO_SLUG } from "../constants.js";

interface SkillManifestEntry {
  name: string;
  version: string;
  source: string;
  description: string;
}

interface SbomEntry {
  name: string;
  version: string;
  source: string;
  hash: string;
}

function getInstalledSkillDirs(): string[] {
  const installDir = getInstallDir();
  try {
    return readdirSync(installDir).filter((d) => statSync(join(installDir, d)).isDirectory());
  } catch {
    return [];
  }
}

export async function exportCommand(opts: { json?: boolean; sbom?: boolean }): Promise<void> {
  const dirs = getInstalledSkillDirs();

  if (dirs.length === 0) {
    console.log(JSON.stringify({ skills: [], message: "No skills installed" }));
    return;
  }

  if (opts.sbom) {
    return exportSbom(dirs);
  }

  return exportManifest(dirs);
}

function exportManifest(dirs: string[]): void {
  const skills: SkillManifestEntry[] = [];

  for (const name of dirs) {
    const meta = readSkillMeta(name);
    skills.push({
      name,
      version: meta?.version ?? "unknown",
      source: meta?.source ?? "local",
      description: meta?.description ?? "",
    });
  }

  const manifest = {
    exportedAt: new Date().toISOString(),
    skillCount: skills.length,
    skills,
  };

  console.log(JSON.stringify(manifest, null, 2));
}

function exportSbom(dirs: string[]): void {
  const lockEntries = readLockfile();
  const lockMap = new Map(lockEntries.map((e) => [e.skill, e]));

  const packages: SbomEntry[] = [];

  for (const name of dirs) {
    const meta = readSkillMeta(name);
    const lock = lockMap.get(name);

    packages.push({
      name,
      version: meta?.version ?? lock?.version ?? "unknown",
      source: meta?.source ?? lock?.source ?? "local",
      hash: lock?.hash ?? "unknown",
    });
  }

  const sbom = {
    spdxVersion: "SPDX-2.3",
    dataLicense: "CC0-1.0",
    name: "arcana-skills-sbom",
    // A unique URI under the project's own GitHub home.
    documentNamespace: `https://github.com/${OFFICIAL_REPO_SLUG}/sbom/${randomUUID()}`,
    createdAt: new Date().toISOString(),
    packages,
  };

  console.log(JSON.stringify(sbom, null, 2));
}
