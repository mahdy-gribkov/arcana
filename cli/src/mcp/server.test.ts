import { describe, it, expect, beforeAll, afterEach, vi } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { SkillsClient } from "@modelcontextprotocol/client/ext/skills";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { CLI_VERSION } from "../constants.js";
import { loadCatalog, type Catalog } from "./catalog.js";
import { buildServer, startStdioServer, stderrLog } from "./server.js";
import type { McpLog } from "./tools.js";

const REPO_SKILLS = fileURLToPath(new URL("../../../skills", import.meta.url));
const TOOLS = ["get_skill", "get_skill_file", "list_skills", "recommend_skills", "search_skills"];

let catalog: Catalog;
beforeAll(async () => {
  catalog = await loadCatalog(REPO_SKILLS);
});

const closers: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of closers.splice(0)) await close();
});

/** A client and a server joined in memory through serveStdio, which picks the protocol era per connection. */
async function connect(era: "legacy" | "2026-07-28", log: McpLog = () => undefined): Promise<Client> {
  const [clientEnd, serverEnd] = InMemoryTransport.createLinkedPair();
  const handle = serveStdio(() => buildServer(catalog, log), { transport: serverEnd });
  const client = new Client(
    { name: "arcana-test", version: "1.0.0" },
    era === "legacy" ? {} : { versionNegotiation: { mode: { pin: era } } },
  );
  await client.connect(clientEnd);
  closers.push(async () => {
    await client.close();
    await handle.close();
  });
  return client;
}

describe("arcana MCP server", () => {
  it.each(["legacy", "2026-07-28"] as const)("serves five read-only tools in the %s era", async (era) => {
    const client = await connect(era);
    expect(client.getServerVersion()).toMatchObject({ name: "arcana", version: CLI_VERSION });
    expect(client.getInstructions()).toMatch(/search_skills or recommend_skills/);
    if (era !== "legacy") expect(client.getNegotiatedProtocolVersion()).toBe(era);

    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(TOOLS);
    for (const tool of tools) {
      expect(tool.annotations).toMatchObject({ readOnlyHint: true, idempotentHint: true, openWorldHint: false });
      expect(tool.outputSchema?.type).toBe("object");
    }
  });

  it("answers every tool with structuredContent the client validates against its outputSchema", async () => {
    const client = await connect("legacy");
    await client.listTools();

    const list = await client.callTool({ name: "list_skills", arguments: { tag: "go" } });
    expect((list.structuredContent as { skills: { name: string }[] }).skills.map((s) => s.name)).toEqual(["go-dev"]);

    const search = await client.callTool({ name: "search_skills", arguments: { query: "go error handling" } });
    expect((search.structuredContent as { results: { name: string }[] }).results[0]!.name).toBe("go-dev");

    const skill = await client.callTool({ name: "get_skill", arguments: { name: "ts-dev" } });
    const structured = skill.structuredContent as { body: string; uri: string; files: { path: string }[] };
    expect(structured.uri).toBe("skill://ts-dev/SKILL.md");
    expect(structured.body).toMatch(/^# TypeScript development and review/);
    expect(structured.files.map((f) => f.path)).toContain("SKILL.md");
    expect((skill.content as { text: string }[])[0]!.text).toMatch(
      /\n## Files\n(- .+\n)*- references\/idioms\.md \(\d+ bytes\)/,
    );

    const ref = structured.files.find((f) => f.path.startsWith("references/"))!.path;
    const file = await client.callTool({ name: "get_skill_file", arguments: { name: "ts-dev", path: ref } });
    expect((file.structuredContent as { text: string }).text).toBe(
      readFileSync(join(REPO_SKILLS, "ts-dev", ref), "utf-8"),
    );

    const rec = await client.callTool({
      name: "recommend_skills",
      arguments: { task: "add a Next.js page", files: ["package.json", "next.config.ts"], budgetTokens: 20000 },
    });
    const picked = rec.structuredContent as { selected: { name: string }[]; totalTokens: number; budgetTokens: number };
    // next.config.ts: a TypeScript Next.js project, so the Next.js skill and the language skill lead.
    expect(
      picked.selected
        .slice(0, 2)
        .map((s) => s.name)
        .sort(),
    ).toEqual(["nextjs-16", "ts-dev"]);
    expect(picked.totalTokens).toBeLessThanOrEqual(20000);
  });

  it("returns isError for an unknown skill or a refused path, and -32602 class errors for bad input", async () => {
    const client = await connect("legacy");
    const unknown = await client.callTool({ name: "get_skill", arguments: { name: "no-such-skill" } });
    expect(unknown.isError).toBe(true);
    expect((unknown.content as { text: string }[])[0]!.text).toMatch(/Unknown skill "no-such-skill"/);

    const traversal = await client.callTool({
      name: "get_skill_file",
      arguments: { name: "ts-dev", path: "../go-dev/SKILL.md" },
    });
    expect(traversal.isError).toBe(true);

    const badName = await client.callTool({ name: "get_skill", arguments: { name: "../etc" } });
    expect(badName.isError).toBe(true);
    expect((badName.content as { text: string }[])[0]!.text).toMatch(/skill name/);
  });

  it("serves the Skills extension: 22 entries whose digests match the files, readable as skill:// resources", async () => {
    const client = await connect("legacy");
    const skills = new SkillsClient(client);
    expect(skills.supported).toBe(true);
    const listing = await skills.list();
    expect(listing.skills).toHaveLength(22);
    for (const entry of listing.skills) {
      const name = entry.frontmatter.name;
      for (const res of entry.resources === "dynamic" ? [] : entry.resources) {
        const bytes = readFileSync(join(REPO_SKILLS, name, res.uri.slice(`skill://${name}/`.length)));
        expect(res.digest).toBe(`sha256:${createHash("sha256").update(bytes).digest("hex")}`);
      }
    }
    const read = await client.readResource({ uri: "skill://ts-dev/SKILL.md" });
    expect((read.contents[0] as { text: string }).text).toBe(
      readFileSync(join(REPO_SKILLS, "ts-dev", "SKILL.md"), "utf-8"),
    );
  });

  it("logs each call and each refusal as named events with the request id", async () => {
    const log = vi.fn<McpLog>();
    const client = await connect("legacy", log);
    await client.callTool({ name: "get_skill_file", arguments: { name: "ts-dev", path: "nope.md" } });
    const events = new Map(log.mock.calls);
    expect(events.get("mcp.tool.call")).toMatchObject({ tool: "get_skill_file", skill: "ts-dev" });
    expect(events.get("mcp.tool.call")?.requestId).toBeDefined();
    expect(String(events.get("mcp.tool.error")?.message)).toMatch(/not a file of ts-dev/);
  });
});

describe("startStdioServer", () => {
  it("logs the failure and throws when the bundle does not load", async () => {
    const log = vi.fn<McpLog>();
    await expect(startStdioServer({ skillsDir: join(REPO_SKILLS, "ts-dev", "references"), log })).rejects.toThrow();
    expect(log.mock.calls.map(([event]) => event)).toEqual(["mcp.start.failed"]);
  });

  it("writes events to stderr as one JSON line each", () => {
    const write = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    stderrLog("mcp.start", { version: "1.0.0" });
    expect(write).toHaveBeenCalledWith('{"event":"mcp.start","version":"1.0.0"}\n');
    write.mockRestore();
  });
});
