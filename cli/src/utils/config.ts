import { chmodSync, existsSync, readFileSync, renameSync } from "node:fs";
import { isAbsolute } from "node:path";
import type { ArcanaConfig, ProviderConfig } from "../types.js";
import { printWarning } from "./ui.js";
import { atomicWriteSync } from "./atomic.js";
import { OFFICIAL_REPO_SLUG, RETIRED_REPO_SLUGS } from "../constants.js";
import { arcanaPath, defaultInstallDir, ensureArcanaDir } from "./paths.js";

/** Resolved per call so ARCANA_HOME applies. */
export const configPath = (): string => arcanaPath("config.json");

/** Module-level config cache. Avoids repeated disk reads during a single CLI invocation. */
let _cache: ArcanaConfig | null = null;

/** Matches owner/repo slug format (e.g. "mahdy-gribkov/arcana") */
const SLUG_RE = /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/;

const DEFAULT_CONFIG: ArcanaConfig = {
  defaultProvider: "arcana",
  installDir: defaultInstallDir(),
  providers: [
    {
      name: "arcana",
      type: "github",
      url: OFFICIAL_REPO_SLUG,
      enabled: true,
    },
    {
      name: "anthropics",
      type: "github",
      url: "anthropics/skills",
      enabled: true,
    },
  ],
};

function cloneConfig(config: ArcanaConfig): ArcanaConfig {
  return { ...config, providers: config.providers.map((p) => ({ ...p })) };
}

/** Validate config and return warnings for invalid fields. */
export function validateConfig(config: ArcanaConfig): string[] {
  const warnings: string[] = [];

  // Validate providers have valid owner/repo slugs
  for (const p of config.providers) {
    if (p.type === "github" && !SLUG_RE.test(p.url)) {
      warnings.push(`Provider "${p.name}" has invalid URL "${p.url}". Expected owner/repo format.`);
    }
  }

  // Validate installDir is absolute
  if (!isAbsolute(config.installDir)) {
    warnings.push(`installDir "${config.installDir}" is not an absolute path.`);
  }

  // Validate defaultProvider matches a configured provider or valid slug
  const providerNames = config.providers.map((p) => p.name);
  if (!providerNames.includes(config.defaultProvider) && !SLUG_RE.test(config.defaultProvider)) {
    warnings.push(
      `defaultProvider "${config.defaultProvider}" doesn't match any configured provider and isn't a valid slug.`,
    );
  }

  return warnings;
}

export function loadConfig(): ArcanaConfig {
  if (_cache) return cloneConfig(_cache);

  let config: ArcanaConfig;
  if (!existsSync(configPath())) {
    config = applyEnvOverrides(cloneConfig(DEFAULT_CONFIG));
  } else {
    try {
      const raw = readFileSync(configPath(), "utf-8");
      const loaded = JSON.parse(raw) as Partial<ArcanaConfig>;
      config = applyEnvOverrides({
        ...DEFAULT_CONFIG,
        ...loaded,
        providers: (loaded.providers ?? DEFAULT_CONFIG.providers).map(withCurrentRepoSlug),
      });
    } catch {
      printWarning("config file is corrupted; using defaults", `arcana config reset`);
      config = applyEnvOverrides(cloneConfig(DEFAULT_CONFIG));
    }
  }
  _cache = config;
  return cloneConfig(config);
}

/** The official repo moved; a config saved before the move must keep resolving to it. */
function withCurrentRepoSlug(provider: ProviderConfig): ProviderConfig {
  if (provider.type !== "github" || !RETIRED_REPO_SLUGS.includes(provider.url)) return { ...provider };
  return { ...provider, url: OFFICIAL_REPO_SLUG };
}

function applyEnvOverrides(base: ArcanaConfig): ArcanaConfig {
  const config = { ...base, providers: base.providers };
  const envInstallDir = process.env.ARCANA_INSTALL_DIR;
  if (envInstallDir) {
    if (!isAbsolute(envInstallDir)) {
      printWarning("ARCANA_INSTALL_DIR is not an absolute path; ignored");
    } else {
      config.installDir = envInstallDir;
    }
  }
  const envProvider = process.env.ARCANA_DEFAULT_PROVIDER;
  if (envProvider) {
    const trimmed = envProvider.trim();
    if (trimmed.length === 0) {
      printWarning("ARCANA_DEFAULT_PROVIDER is empty; ignored");
    } else if (!SLUG_RE.test(trimmed) && !config.providers.some((p) => p.name === trimmed)) {
      printWarning(`ARCANA_DEFAULT_PROVIDER "${trimmed}" is not a valid slug; ignored`);
    } else {
      config.defaultProvider = trimmed;
    }
  }
  return config;
}

export function saveConfig(config: ArcanaConfig): void {
  ensureArcanaDir();
  atomicWriteSync(configPath(), JSON.stringify(config, null, 2) + "\n");
  _cache = null; // Invalidate cache on write
}

/**
 * Replace the config file with the defaults: the old file is kept beside it as config.json.bak (an atomic
 * rename, then owner-only like the config itself, whatever mode the old file had), then the defaults are written
 * atomically, owner-only. Returns the backup path, or null when there
 * was no file. Environment overrides are not written: they stay overrides.
 */
export function resetConfigToDefaults(): string | null {
  ensureArcanaDir();
  const file = configPath();
  let backup: string | null = null;
  if (existsSync(file)) {
    backup = `${file}.bak`;
    renameSync(file, backup);
    chmodSync(backup, 0o600);
  }
  atomicWriteSync(file, JSON.stringify(cloneConfig(DEFAULT_CONFIG), null, 2) + "\n");
  _cache = null;
  return backup;
}

/** Clear the config cache. Call from tests to ensure isolated state. */
export function clearConfigCache(): void {
  _cache = null;
}

export function addProvider(provider: ProviderConfig): void {
  const config = loadConfig();
  const existing = config.providers.findIndex((p) => p.name === provider.name);
  if (existing >= 0) {
    config.providers[existing] = provider;
  } else {
    config.providers.push(provider);
  }
  saveConfig(config);
}

export function removeProvider(name: string): boolean {
  const config = loadConfig();
  const idx = config.providers.findIndex((p) => p.name === name);
  if (idx < 0) return false;
  config.providers.splice(idx, 1);
  saveConfig(config);
  return true;
}
