import { existsSync } from "node:fs";
import { isAbsolute } from "node:path";
import { configPath, loadConfig, resetConfigToDefaults, saveConfig } from "../utils/config.js";
import { ui, table, printWarning, printError, printJson, printSuccess } from "../utils/ui.js";
import { clearProviderCache } from "../registry.js";
import type { ArcanaConfig } from "../types.js";

/** The keys `arcana config <key> [value]` reads and writes; providers has its own command. */
const VALID_KEYS = ["defaultProvider", "installDir"] as const satisfies readonly (keyof ArcanaConfig)[];
type ConfigKey = (typeof VALID_KEYS)[number];

function isConfigKey(key: string): key is ConfigKey {
  return VALID_KEYS.some((k) => k === key);
}

type ParsedValue = { ok: true; value: string } | { ok: false; error: string; hint?: string };

/** Parse boundary for a value typed on the command line, one parser per key. */
const PARSE_VALUE: Record<ConfigKey, (value: string, config: ArcanaConfig) => ParsedValue> = {
  installDir: (value) => {
    if (value === "") return { ok: false, error: "installDir cannot be empty" };
    if (!isAbsolute(value)) return { ok: false, error: `installDir must be an absolute path, got "${value}"` };
    return { ok: true, value };
  },
  defaultProvider: (value, config) =>
    config.providers.some((p) => p.name === value)
      ? { ok: true, value }
      : { ok: false, error: `provider '${value}' is not configured`, hint: "arcana providers --add owner/repo" },
};

export function configCommand(action: string | undefined, value: string | undefined, opts?: { json?: boolean }): void {
  // arcana config list (or no args)
  if (!action || action === "list") {
    const config = loadConfig();

    if (opts?.json) {
      printJson({ config });
      return;
    }

    /* v8 ignore start */
    console.log(ui.bold("  Configuration\n"));
    const envInstallDir = process.env.ARCANA_INSTALL_DIR;
    const envProvider = process.env.ARCANA_DEFAULT_PROVIDER;
    const rows: string[][] = [
      [
        ui.dim("defaultProvider"),
        config.defaultProvider + (envProvider ? ` ${ui.warn("(overridden by ARCANA_DEFAULT_PROVIDER)")}` : ""),
      ],
      [
        ui.dim("installDir"),
        config.installDir + (envInstallDir ? ` ${ui.warn("(overridden by ARCANA_INSTALL_DIR)")}` : ""),
      ],
      [ui.dim("providers"), config.providers.map((p) => p.name).join(", ")],
    ];
    table(rows);
    console.log();
    const configFile = configPath();
    console.log(ui.dim(`  Config file: ${configFile}`));
    console.log(ui.dim(`  ${existsSync(configFile) ? "Custom config" : "Using defaults"}`));
    console.log();
    return;
    /* v8 ignore stop */
  }

  // arcana config path
  if (action === "path") {
    /* v8 ignore start */
    if (value && !opts?.json) {
      printWarning(`'path' does not take a value (ignoring "${value}")`);
    }
    /* v8 ignore stop */
    const configFile = configPath();
    if (opts?.json) {
      printJson({ path: configFile, exists: existsSync(configFile) });
      return;
    }
    /* v8 ignore start */
    console.log(`  ${configFile}`);
    console.log(ui.dim(`  ${existsSync(configFile) ? "Custom config" : "Using defaults (file does not exist)"}`));
    console.log();
    return;
    /* v8 ignore stop */
  }

  // arcana config reset: the same reset as doctor --fix (old file kept as config.json.bak, defaults written atomically)
  if (action === "reset") {
    const existed = existsSync(configPath());
    let backup: string | null = null;
    if (existed) {
      try {
        backup = resetConfigToDefaults();
      } catch (err) {
        const message = err instanceof Error ? err.message : "unknown error";
        if (opts?.json) printJson({ action: "reset", success: false, error: message });
        else printError(`Failed to reset config: ${message}`);
        process.exit(1);
      }
      clearProviderCache();
    }
    if (opts?.json) {
      printJson({ action: "reset", success: true, existed, backup });
      return;
    }
    /* v8 ignore start */
    if (existed) printSuccess(`Config reset to defaults${backup ? ui.dim(` (previous file: ${backup})`) : ""}`);
    else console.log(ui.dim("  Already using defaults"));
    console.log();
    return;
    /* v8 ignore stop */
  }

  // arcana config <key> [value]
  if (!isConfigKey(action)) {
    if (opts?.json) {
      printJson({ error: `Unknown config key: ${action}`, validKeys: [...VALID_KEYS] });
      process.exit(1);
    }
    /* v8 ignore start */
    printError(`Unknown config key: ${action}`);
    console.log(ui.dim(`  Valid keys: ${VALID_KEYS.join(", ")}`));
    console.log();
    process.exit(1);
    /* v8 ignore stop */
  }

  const config = loadConfig();
  const key = action;

  if (value === undefined) {
    // Get value
    if (opts?.json) {
      printJson({ action: "get", key, value: config[key] });
      return;
    }
    /* v8 ignore start */
    console.log(`  ${key} = ${config[key]}`);
    console.log();
    return;
    /* v8 ignore stop */
  }

  // Set value
  const parsed = PARSE_VALUE[key](value, config);
  if (!parsed.ok) {
    if (opts?.json) printJson({ action: "set", key, error: parsed.error });
    else printError(parsed.error, parsed.hint);
    process.exit(1);
  }
  config[key] = parsed.value;
  saveConfig(config);
  if (opts?.json) {
    printJson({ action: "set", key, value: parsed.value });
    return;
  }
  /* v8 ignore start */
  console.log(ui.success(`  Set ${key} = ${parsed.value}`));
  console.log();
  /* v8 ignore stop */
}
