import { ui, glyph } from "../utils/ui.js";

export async function mcpCommand(
  action: string,
  name: string | undefined,
  opts: { tool?: string; json?: boolean },
): Promise<void> {
  if (action === "list") {
    const { listRegistry } = await import("../mcp/registry.js");
    const servers = listRegistry();
    if (opts.json) {
      console.log(JSON.stringify(servers));
      return;
    }
    /* v8 ignore start */
    console.log(ui.bold("  Available MCP Servers\n"));
    for (const s of servers) {
      console.log(`  ${ui.accent(s.name)} ${s.description}`);
      console.log(ui.dim(`       ${s.command} ${s.args.join(" ")}`));
    }
    console.log();
    return;
    /* v8 ignore stop */
  }

  if (action === "install") {
    if (!name) {
      console.error("Usage: arcana mcp install <name>");
      process.exit(1);
    }
    const { installMcpServer } = await import("../mcp/install.js");
    const tool = (opts.tool ?? "claude") as "claude" | "cursor";
    const result = installMcpServer(name, tool, process.cwd());
    if (!result.installed) process.exitCode = 1;
    if (opts.json) {
      console.log(JSON.stringify(result));
      return;
    }
    if (!result.installed) {
      console.error(`${glyph.fail} ${result.error}`);
      return;
    }
    console.log(`${glyph.ok} ${name} configured in ${result.path}`);
    if (result.error) console.log(ui.dim(`  Note: ${result.error}`));
    for (const key of result.envKeys ?? []) {
      console.log(ui.dim(`  Set ${key} in the environment that starts ${tool}; the config only references it.`));
    }
    return;
  }

  if (action === "remove") {
    if (!name) {
      console.error("Usage: arcana mcp remove <name>");
      process.exit(1);
    }
    const { removeMcpServer } = await import("../mcp/install.js");
    const tool = (opts.tool ?? "claude") as "claude" | "cursor";
    let ok: boolean;
    try {
      ok = removeMcpServer(name, tool, process.cwd());
    } catch (err) {
      process.exitCode = 1;
      const error = err instanceof Error ? err.message : String(err);
      if (opts.json) console.log(JSON.stringify({ removed: false, name, error }));
      else console.error(`${glyph.fail} ${error}`);
      return;
    }
    if (opts.json) {
      console.log(JSON.stringify({ removed: ok, name }));
      return;
    }
    /* v8 ignore start */
    console.log(ok ? `${glyph.ok} Removed ${name}` : `${glyph.warn} ${name} not found`);
    return;
    /* v8 ignore stop */
  }

  if (action === "status") {
    const { listConfiguredServers } = await import("../mcp/install.js");
    const tool = (opts.tool ?? "claude") as "claude" | "cursor";
    let servers: string[];
    try {
      servers = listConfiguredServers(tool, process.cwd());
    } catch (err) {
      process.exitCode = 1;
      const error = err instanceof Error ? err.message : String(err);
      if (opts.json) console.log(JSON.stringify({ tool, servers: [], error }));
      else console.error(`${glyph.fail} ${error}`);
      return;
    }
    if (opts.json) {
      console.log(JSON.stringify({ tool, servers }));
      return;
    }
    /* v8 ignore start */
    console.log(ui.bold(`  MCP Status (${tool})\n`));
    if (servers.length === 0) {
      console.log(ui.dim("  No MCP servers configured."));
    } else {
      for (const s of servers) {
        console.log(`  ${glyph.ok} ${s}`);
      }
    }
    console.log();
    return;
    /* v8 ignore stop */
  }

  console.error("Usage: arcana mcp <list|install|remove|status> [name]");
  process.exit(1);
}
