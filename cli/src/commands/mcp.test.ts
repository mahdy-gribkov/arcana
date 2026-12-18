import { describe, it, expect, vi, afterEach } from "vitest";
import { fileURLToPath } from "node:url";
import { CliError } from "../utils/errors.js";

const startStdioServer = vi.fn<(opts: { skillsDir?: string }) => Promise<void>>();
vi.mock("../mcp/server.js", () => ({ startStdioServer }));

const { mcpCommand } = await import("./mcp.js");

afterEach(() => startStdioServer.mockReset());

describe("mcpCommand", () => {
  it("starts the stdio server on the bundled skills, or on --skills-dir", async () => {
    startStdioServer.mockResolvedValue(undefined);
    await mcpCommand({});
    await mcpCommand({ skillsDir: "./skills" });
    expect(startStdioServer.mock.calls).toEqual([[{ skillsDir: undefined }], [{ skillsDir: "./skills" }]]);
  });

  it.each([
    [{}, "reinstall @sporesec/arcana"],
    [{ skillsDir: "/x" }, "check the folder passed to --skills-dir"],
  ])("turns a bundle that does not load into MCP_BUNDLE_INVALID (%o)", async (opts, hint) => {
    startStdioServer.mockRejectedValue(new Error("Invalid skill bundle: no skills found"));
    const err = await mcpCommand(opts).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CliError);
    expect(err).toMatchObject({
      message: "the skill bundle did not load: Invalid skill bundle: no skills found",
      code: "MCP_BUNDLE_INVALID",
      exitCode: 1,
      hint,
    });
  });
});

describe("the real bundle path", () => {
  it("fails on a folder with no skills", async () => {
    vi.doUnmock("../mcp/server.js");
    vi.resetModules();
    const real = await import("./mcp.js");
    const empty = fileURLToPath(new URL("../testing", import.meta.url));
    const write = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    await expect(real.mcpCommand({ skillsDir: empty })).rejects.toMatchObject({ code: "MCP_BUNDLE_INVALID" });
    write.mockRestore();
  });
});
