import { existsSync, rmSync } from "node:fs";
import { configPath, loadConfig, saveConfig } from "../utils/config.js";
import { ui, banner, table } from "../utils/ui.js";
import { clearProviderCache } from "../registry.js";

const VALID_KEYS = ["defaultProvider", "installDir"] as const;
type ConfigKey = (typeof VALID_KEYS)[number];

export async function configCommand(
  action: string | undefined,
  value: string | undefined,
  opts?: { json?: boolean },
): Promise<void> {
  /* v8 ignore start */
  if (!opts?.json) {
    banner();
  }
  /* v8 ignore stop */

  // arcana config list (or no args)
  if (!action || action === "list") {
    const config = loadConfig();

    if (opts?.json) {
      console.log(JSON.stringify({ config }));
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
      console.log(ui.warn(`  'path' does not take a value (ignoring "${value}")`));
    }
    /* v8 ignore stop */
    const configFile = configPath();
    if (opts?.json) {
      console.log(JSON.stringify({ path: configFile, exists: existsSync(configFile) }));
      return;
    }
    /* v8 ignore start */
    console.log(`  ${configFile}`);
    console.log(ui.dim(`  ${existsSync(configFile) ? "Custom config" : "Using defaults (file does not exist)"}`));
    console.log();
    return;
    /* v8 ignore stop */
  }

  // arcana config reset
  if (action === "reset") {
    const configFile = configPath();
    const existed = existsSync(configFile);
    if (existed) {
      try {
        rmSync(configFile, { force: true });
      } catch (err) {
        if (opts?.json) {
          console.log(
            JSON.stringify({
              action: "reset",
              success: false,
              error: err instanceof Error ? err.message : "Failed to remove config",
            }),
          );
          process.exit(1);
        }
        /* v8 ignore start */
        console.log(ui.error(`  Failed to reset config: ${err instanceof Error ? err.message : "unknown error"}`));
        console.log();
        process.exit(1);
        /* v8 ignore stop */
      }
      clearProviderCache();
    }
    if (opts?.json) {
      console.log(JSON.stringify({ action: "reset", success: true, existed }));
      return;
    }
    /* v8 ignore start */
    console.log(existed ? ui.success("  Config reset to defaults") : ui.dim("  Already using defaults"));
    console.log();
    return;
    /* v8 ignore stop */
  }

  // arcana config <key> [value]
  if (!VALID_KEYS.includes(action as ConfigKey)) {
    if (opts?.json) {
      console.log(JSON.stringify({ error: `Unknown config key: ${action}`, validKeys: [...VALID_KEYS] }));
      process.exit(1);
    }
    /* v8 ignore start */
    console.log(ui.error(`  Unknown config key: ${action}`));
    console.log(ui.dim(`  Valid keys: ${VALID_KEYS.join(", ")}`));
    console.log();
    process.exit(1);
    /* v8 ignore stop */
  }

  const config = loadConfig();
  const key = action as ConfigKey;

  if (value === undefined) {
    // Get value
    if (opts?.json) {
      console.log(JSON.stringify({ action: "get", key, value: config[key] }));
      return;
    }
    /* v8 ignore start */
    console.log(`  ${key} = ${config[key]}`);
    console.log();
    return;
    /* v8 ignore stop */
  }

  // Set value
  /* v8 ignore start */
  if (key === "installDir") {
    if (value === "") {
      console.log(ui.error("  installDir cannot be empty"));
      console.log();
      process.exit(1);
    }
    const { isAbsolute } = await import("node:path");
    if (!isAbsolute(value)) {
      console.log(ui.error(`  installDir must be an absolute path, got "${value}"`));
      console.log();
      process.exit(1);
    }
  }
  if (key === "defaultProvider") {
    const providerNames = config.providers.map((p) => p.name);
    if (!providerNames.includes(value)) {
      console.log(
        ui.error(`  Provider '${value}' not configured. Add it first with: arcana providers --add owner/repo`),
      );
      console.log();
      process.exit(1);
    }
  }
  /* v8 ignore stop */
  (config as unknown as Record<string, unknown>)[key] = value;
  saveConfig(config);
  if (opts?.json) {
    console.log(JSON.stringify({ action: "set", key, value }));
    return;
  }
  /* v8 ignore start */
  console.log(ui.success(`  Set ${key} = ${value}`));
  console.log();
  /* v8 ignore stop */
}
