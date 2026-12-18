import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { CLI_VERSION } from "../constants.js";
import { loadCatalog, type Catalog } from "./catalog.js";
import { bundledSkillsDir } from "../utils/bundle.js";
import { registerTools, type McpLog } from "./tools.js";

const INSTRUCTIONS = [
  "Arcana serves tested agent skills: instructions for TypeScript, Go, Python, testing, security, web and delivery work.",
  "Before a task in one of those areas, call search_skills or recommend_skills, then get_skill and follow its instructions.",
  "get_skill_file returns a reference or script that a skill's body names. Every tool is read-only and offline.",
].join(" ");

/** One server instance over a loaded catalog: the five tools plus the Skills extension (skills/list, skills/get). */
export function buildServer(catalog: Catalog, log: McpLog): McpServer {
  const server = new McpServer(
    { name: "arcana", title: "Arcana", version: CLI_VERSION },
    { extensions: [catalog.extension], instructions: INSTRUCTIONS },
  );
  registerTools(server, catalog, log);
  return server;
}

/** One JSON line per event on stderr, so stdout carries only the protocol. */
export const stderrLog: McpLog = (event, fields) => {
  process.stderr.write(`${JSON.stringify({ event, ...fields })}\n`);
};

/**
 * Serve the bundled skills (or `skillsDir`) over stdio until the client closes stdin. serveStdio answers
 * both protocol eras: a 2025 `initialize` opening and a 2026-07-28 `server/discover` with per-request
 * protocol versions, each connection pinned to one instance from `buildServer`.
 */
export async function startStdioServer(opts: { skillsDir?: string; log?: McpLog } = {}): Promise<void> {
  const log = opts.log ?? stderrLog;
  const root = opts.skillsDir ?? bundledSkillsDir();
  let catalog: Catalog;
  try {
    catalog = await loadCatalog(root);
  } catch (err) {
    log("mcp.start.failed", { root, message: err instanceof Error ? err.message : String(err) });
    throw err;
  }
  log("mcp.catalog.loaded", { root: catalog.root, skills: catalog.skills.size });
  serveStdio(() => buildServer(catalog, log), {
    onerror: (error) => log("mcp.transport.error", { message: error.message }),
  });
  log("mcp.start", { version: CLI_VERSION, transport: "stdio" });
}
