import { CliError } from "../utils/errors.js";

/**
 * `arcana mcp`: serve the bundled skills to an agent over stdio. stdout carries only the protocol;
 * events go to stderr as JSON lines. A bundle that fails to load is a build bug and exits 1.
 */
export async function mcpCommand(opts: { skillsDir?: string }): Promise<void> {
  const { startStdioServer } = await import("../mcp/server.js");
  try {
    await startStdioServer({ skillsDir: opts.skillsDir });
  } catch (err) {
    throw new CliError(
      `the skill bundle did not load: ${err instanceof Error ? err.message : String(err)}`,
      "MCP_BUNDLE_INVALID",
      1,
      opts.skillsDir ? "check the folder passed to --skills-dir" : "reinstall @sporesec/arcana",
    );
  }
}
