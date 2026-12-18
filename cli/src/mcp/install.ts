import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { atomicWriteSync } from "../utils/atomic.js";
import { getServerDef, type McpServerDef } from "./registry.js";
import { claudeJsonPath } from "../utils/paths.js";

export type McpTool = "claude" | "cursor";

type JsonObject = Record<string, unknown>;

/**
 * Claude Code's user file (~/.claude.json) holds the account and every project's state, so a new one is
 * owner-only. Cursor's file lives in the project and is often committed; it never holds a secret value
 * (see envReference), so a new one is created readable like any project file.
 */
const NEW_FILE_MODE: Record<McpTool, number> = { claude: 0o600, cursor: 0o644 };

function configPath(tool: McpTool, cwd: string): string {
  return tool === "claude" ? claudeJsonPath() : join(cwd, ".cursor", "mcp.json");
}

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Read a tool's config file. Missing file: null. A file that does not parse as a JSON object, or whose
 * mcpServers is not an object, throws: Arcana never rewrites a file it could not read, because that file
 * (for Claude Code, ~/.claude.json) also holds data Arcana does not own.
 */
function readConfigFile(filePath: string): JsonObject | null {
  if (!existsSync(filePath)) return null;
  let data: unknown;
  try {
    data = JSON.parse(readFileSync(filePath, "utf-8"));
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    throw new Error(`${filePath} is not valid JSON (${reason}). Arcana left it unchanged; fix the file and retry.`, {
      cause: err,
    });
  }
  if (!isObject(data) || (data.mcpServers !== undefined && !isObject(data.mcpServers))) {
    throw new Error(`${filePath} does not hold a JSON object with an "mcpServers" object. Arcana left it unchanged.`);
  }
  return data;
}

/** Write the config back, keeping the existing file's permission bits (a new file gets NEW_FILE_MODE). */
function writeConfigFile(filePath: string, config: JsonObject, tool: McpTool): void {
  const mode = existsSync(filePath) ? statSync(filePath).mode & 0o777 : NEW_FILE_MODE[tool];
  atomicWriteSync(filePath, JSON.stringify(config, null, 2) + "\n", mode);
}

/**
 * The value written for a secret env key: a reference the tool expands at launch, never the secret itself.
 * Claude Code expands ${VAR}; Cursor expands ${env:VAR}.
 */
function envReference(tool: McpTool, key: string): string {
  return tool === "claude" ? `\${${key}}` : `\${env:${key}}`;
}

function serverEntry(def: McpServerDef, tool: McpTool): JsonObject {
  const entry: JsonObject = { command: def.command, args: def.args };
  if (def.envKeys && def.envKeys.length > 0) {
    entry.env = Object.fromEntries(def.envKeys.map((key) => [key, envReference(tool, key)]));
  }
  return entry;
}

export interface McpInstallResult {
  installed: boolean;
  path: string;
  error?: string;
  /** Env vars the server reads; the user exports them in the shell that starts the tool. */
  envKeys?: string[];
}

/** Install an MCP server into the tool's config file. */
export function installMcpServer(name: string, tool: McpTool, cwd: string): McpInstallResult {
  const def = getServerDef(name);
  if (!def) {
    return {
      installed: false,
      path: "",
      error: `Unknown MCP server: ${name}. Use 'arcana mcp list' to see available servers.`,
    };
  }

  const filePath = configPath(tool, cwd);
  try {
    const config = readConfigFile(filePath) ?? {};
    const servers = (config.mcpServers as JsonObject | undefined) ?? {};
    if (servers[name]) {
      return { installed: true, path: filePath, error: `${name} already configured in ${filePath}` };
    }
    servers[name] = serverEntry(def, tool);
    config.mcpServers = servers;
    writeConfigFile(filePath, config, tool);
    return { installed: true, path: filePath, envKeys: def.envKeys };
  } catch (err) {
    return { installed: false, path: filePath, error: err instanceof Error ? err.message : String(err) };
  }
}

/** List MCP servers configured in a tool's config. Throws when the file exists but does not parse. */
export function listConfiguredServers(tool: McpTool, cwd: string): string[] {
  const config = readConfigFile(configPath(tool, cwd));
  return Object.keys((config?.mcpServers as JsonObject | undefined) ?? {});
}

/** Remove an MCP server from a tool's config. Throws when the file exists but does not parse. */
export function removeMcpServer(name: string, tool: McpTool, cwd: string): boolean {
  const filePath = configPath(tool, cwd);
  const config = readConfigFile(filePath);
  const servers = config?.mcpServers as JsonObject | undefined;
  if (!config || !servers || !servers[name]) return false;
  delete servers[name];
  writeConfigFile(filePath, config, tool);
  return true;
}
