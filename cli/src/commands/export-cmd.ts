import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { getInstallDir, readSkillMeta } from "../utils/fs.js";
import { readLockfile } from "../utils/integrity.js";
import { OFFICIAL_REPO_SLUG } from "../constants.js";

const cliVersion = (createRequire(import.meta.url)("../../package.json") as { version: string }).version;

interface SkillManifestEntry {
  name: string;
  version: string;
  source: string;
  description: string;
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

function exportSbom(dirs: string[]): void {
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
      creators: [`Tool: arcana-${cliVersion}`],
    },
    packages,
    relationships: packages.map((p) => ({
      spdxElementId: SPDX_DOCUMENT_ID,
      relationshipType: "DESCRIBES",
      relatedSpdxElement: p.SPDXID,
    })),
  };

  console.log(JSON.stringify(sbom, null, 2));
}
