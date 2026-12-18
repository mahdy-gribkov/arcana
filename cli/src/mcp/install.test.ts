import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { parseJson } from "../testing/json.js";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const state = vi.hoisted(() => ({ home: "" }));
vi.mock("node:os", async (orig) => ({ ...(await orig<typeof import("node:os")>()), homedir: () => state.home }));

const { installMcpServer, listConfiguredServers, removeMcpServer } = await import("./install.js");

let root: string;
let project: string;
const claudeJson = () => join(state.home, ".claude.json");
const cursorJson = () => join(project, ".cursor", "mcp.json");
const read = (p: string) => parseJson(readFileSync(p, "utf-8"));
const mode = (p: string) => statSync(p).mode & 0o777;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "arcana-mcp-"));
  state.home = join(root, "home");
  project = join(root, "project");
  mkdirSync(state.home);
  mkdirSync(project);
});

afterEach(() => {
  delete process.env.CONTEXT7_API_KEY;
  rmSync(root, { recursive: true, force: true });
});

describe("installMcpServer", () => {
  it("returns error for unknown server", () => {
    const result = installMcpServer("nonexistent", "claude", project);
    expect(result.installed).toBe(false);
    expect(result.error).toContain("Unknown MCP server");
  });

  it("installs context7 into a new owner-only ~/.claude.json", () => {
    const result = installMcpServer("context7", "claude", project);
    expect(result).toMatchObject({ installed: true, path: claudeJson(), envKeys: ["CONTEXT7_API_KEY"] });
    const server = read(claudeJson()).mcpServers?.context7;
    expect(server?.command).toBe("npx");
    expect(server?.args).toContain("@upstash/context7-mcp@4.9.14");
    expect(mode(claudeJson())).toBe(0o600);
  });

  it("installs to the project cursor config", () => {
    const result = installMcpServer("filesystem", "cursor", project);
    expect(result).toMatchObject({ installed: true, path: cursorJson() });
    expect(read(cursorJson()).mcpServers?.filesystem?.args).toContain("@modelcontextprotocol/server-filesystem@2.4.3");
  });

  it("reports already installed without writing", () => {
    writeFileSync(claudeJson(), JSON.stringify({ mcpServers: { context7: { command: "npx", args: [] } } }));
    const result = installMcpServer("context7", "claude", project);
    expect(result.installed).toBe(true);
    expect(result.error).toContain("already configured");
    expect(read(claudeJson()).mcpServers?.context7?.args).toEqual([]);
  });

  it("writes an env reference, never the secret value, for each tool", () => {
    process.env.CONTEXT7_API_KEY = "fake-secret-123";
    installMcpServer("context7", "claude", project);
    installMcpServer("context7", "cursor", project);
    expect(readFileSync(claudeJson(), "utf-8")).not.toContain("fake-secret-123");
    expect(readFileSync(cursorJson(), "utf-8")).not.toContain("fake-secret-123");
    expect(read(claudeJson()).mcpServers?.context7?.env).toEqual({ CONTEXT7_API_KEY: "${CONTEXT7_API_KEY}" });
    expect(read(cursorJson()).mcpServers?.context7?.env).toEqual({ CONTEXT7_API_KEY: "${env:CONTEXT7_API_KEY}" });
  });

  it("preserves other keys and the existing 0600 mode", () => {
    writeFileSync(claudeJson(), JSON.stringify({ oauthAccount: { id: "x" }, mcpServers: {} }), { mode: 0o600 });
    installMcpServer("filesystem", "claude", project);
    const parsed = read(claudeJson());
    expect(parsed.oauthAccount).toEqual({ id: "x" });
    expect(parsed.mcpServers?.filesystem).toBeDefined();
    expect(mode(claudeJson())).toBe(0o600);
  });

  it("refuses to rewrite a config file that does not parse", () => {
    writeFileSync(claudeJson(), "{broken");
    const result = installMcpServer("filesystem", "claude", project);
    expect(result.installed).toBe(false);
    expect(result.error).toContain("not valid JSON");
    expect(readFileSync(claudeJson(), "utf-8")).toBe("{broken");
  });

  it("refuses a config whose mcpServers is not an object", () => {
    writeFileSync(claudeJson(), JSON.stringify({ mcpServers: [] }));
    expect(installMcpServer("memory", "claude", project).installed).toBe(false);
    expect(read(claudeJson())).toEqual({ mcpServers: [] });
  });
});

describe("listConfiguredServers", () => {
  it("returns empty array when no config file", () => {
    expect(listConfiguredServers("claude", project)).toEqual([]);
  });

  it("lists configured servers", () => {
    writeFileSync(claudeJson(), JSON.stringify({ mcpServers: { context7: {}, filesystem: {} } }));
    expect(listConfiguredServers("claude", project).sort()).toEqual(["context7", "filesystem"]);
  });

  it("throws on malformed JSON instead of reporting no servers", () => {
    writeFileSync(claudeJson(), "not json{{{");
    expect(() => listConfiguredServers("claude", project)).toThrow("not valid JSON");
  });
});

describe("removeMcpServer", () => {
  it("returns false when config file missing", () => {
    expect(removeMcpServer("context7", "claude", project)).toBe(false);
  });

  it("returns false when server not configured", () => {
    writeFileSync(claudeJson(), JSON.stringify({ mcpServers: { filesystem: {} } }));
    expect(removeMcpServer("context7", "claude", project)).toBe(false);
  });

  it("removes the server and keeps the file mode", () => {
    writeFileSync(claudeJson(), JSON.stringify({ a: 1, mcpServers: { context7: {}, filesystem: {} } }), {
      mode: 0o600,
    });
    expect(removeMcpServer("context7", "claude", project)).toBe(true);
    const parsed = read(claudeJson());
    expect(parsed.mcpServers?.context7).toBeUndefined();
    expect(parsed.mcpServers?.filesystem).toBeDefined();
    expect(parsed.a).toBe(1);
    expect(mode(claudeJson())).toBe(0o600);
  });

  it("throws on malformed JSON and leaves the file", () => {
    writeFileSync(claudeJson(), "broken json");
    expect(() => removeMcpServer("context7", "claude", project)).toThrow("not valid JSON");
    expect(readFileSync(claudeJson(), "utf-8")).toBe("broken json");
  });
});
