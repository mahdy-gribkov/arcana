import type { McpServer, ServerContext } from "@modelcontextprotocol/server";
import * as z from "zod";
import { SKILL_NAME_REGEX } from "../constants.js";
import { extractFrontmatter } from "../utils/frontmatter.js";
import { readSkillFile, type Catalog, type CatalogSkill } from "./catalog.js";
import { recommendSkills } from "./recommend.js";

/** Every log line the server writes, to stderr only: stdout carries the protocol. */
export type McpEvent =
  | "mcp.start"
  | "mcp.start.failed"
  | "mcp.catalog.loaded"
  | "mcp.tool.call"
  | "mcp.tool.error"
  | "mcp.transport.error";
export type McpLog = (event: McpEvent, fields: Record<string, unknown>) => void;

/** Every tool only reads the bundled skills: same answer for the same input, nothing outside the server. */
const READ_ONLY = { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false } as const;

const skillName = z.string().regex(SKILL_NAME_REGEX, "a skill name: lowercase letters, digits and single hyphens");

const listOutput = z.object({
  skills: z.array(
    z.object({ name: z.string(), description: z.string(), tags: z.array(z.string()), tokens: z.number().int() }),
  ),
});
const searchOutput = z.object({
  results: z.array(
    z.object({ name: z.string(), description: z.string(), score: z.number().int(), matched: z.array(z.string()) }),
  ),
});
const skillOutput = z.object({
  name: z.string(),
  description: z.string(),
  frontmatter: z.record(z.string(), z.unknown()),
  body: z.string(),
  files: z.array(z.object({ path: z.string(), bytes: z.number().int() })),
  tokens: z.number().int(),
  uri: z.string(),
});
const fileOutput = z.object({
  name: z.string(),
  path: z.string(),
  mimeType: z.string(),
  text: z.string(),
  bytes: z.number().int(),
  sha256: z.string(),
});
const recommendOutput = z.object({
  selected: z.array(
    z.object({ name: z.string(), score: z.number().int(), tokens: z.number().int(), reasons: z.array(z.string()) }),
  ),
  skipped: z.array(z.object({ name: z.string(), reason: z.string() })),
  totalTokens: z.number().int(),
  budgetTokens: z.number().int(),
});

type ToolResult<T> = { content: { type: "text"; text: string }[]; structuredContent?: T; isError?: true };

const ok = <T>(structured: T, text: string = JSON.stringify(structured)): ToolResult<T> => ({
  content: [{ type: "text", text }],
  structuredContent: structured,
});
const fail = <T>(message: string): ToolResult<T> => ({ content: [{ type: "text", text: message }], isError: true });

/** Words of a search query: lowercase, two characters or more, each once. */
function terms(query: string): string[] {
  return [...new Set(query.toLowerCase().split(/[^a-z0-9.+#-]+/))].filter((t) => t.length >= 2);
}

/** Token match with name > tag > description weights; the whole query equal to a name ranks first. */
export function searchCatalog(
  catalog: Catalog,
  query: string,
  limit: number,
): { name: string; description: string; score: number; matched: string[] }[] {
  const words = terms(query);
  const whole = query.trim().toLowerCase();
  const results = [];
  for (const skill of catalog.skills.values()) {
    const nameParts = new Set(skill.name.split("-"));
    const descWords = new Set(skill.description.toLowerCase().split(/[^a-z0-9.+#-]+/));
    let score = skill.name === whole ? 10 : 0;
    const matched: string[] = [];
    for (const word of words) {
      const weight =
        skill.name === word || nameParts.has(word) ? 3 : skill.tags.includes(word) ? 2 : descWords.has(word) ? 1 : 0;
      if (weight > 0) matched.push(word);
      score += weight;
    }
    if (score > 0) results.push({ name: skill.name, description: skill.description, score, matched });
  }
  return results.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)).slice(0, limit);
}

function summary(skill: CatalogSkill): { name: string; description: string; tags: string[]; tokens: number } {
  return { name: skill.name, description: skill.description, tags: skill.tags, tokens: skill.tokens };
}

/** Register the five read-only tools. Each call logs `mcp.tool.call`, and a refused one `mcp.tool.error`. */
export function registerTools(server: McpServer, catalog: Catalog, log: McpLog): void {
  const traced =
    <A, T>(tool: string, handler: (args: A) => ToolResult<T>) =>
    (args: A, ctx: ServerContext): ToolResult<T> => {
      const started = performance.now();
      const result = handler(args);
      const fields = {
        tool,
        skill: (args as { name?: unknown }).name,
        ms: Math.round(performance.now() - started),
        requestId: ctx.mcpReq.id,
      };
      log("mcp.tool.call", fields);
      if (result.isError) log("mcp.tool.error", { ...fields, message: result.content[0]?.text });
      return result;
    };

  server.registerTool(
    "list_skills",
    {
      title: "List Arcana skills",
      description:
        "List every bundled Arcana skill with its description, tags and estimated token cost. Pass a tag (go, react, security, testing) to filter.",
      inputSchema: z.object({ tag: z.string().min(1).max(64).optional().describe("Only skills carrying this tag") }),
      outputSchema: listOutput,
      annotations: READ_ONLY,
    },
    traced("list_skills", ({ tag }: { tag?: string }) => {
      const wanted = tag?.toLowerCase();
      const skills = [...catalog.skills.values()].filter((s) => !wanted || s.tags.includes(wanted)).map(summary);
      return ok({ skills });
    }),
  );

  server.registerTool(
    "search_skills",
    {
      title: "Search Arcana skills",
      description:
        "Find skills by words in their name, tags and description, best match first. Use it to pick a skill for a task, then call get_skill.",
      inputSchema: z.object({
        query: z.string().min(1).max(200).describe("Words to look for, e.g. 'go error handling'"),
        limit: z.number().int().min(1).max(50).default(5).describe("Most results to return"),
      }),
      outputSchema: searchOutput,
      annotations: READ_ONLY,
    },
    traced("search_skills", ({ query, limit }: { query: string; limit: number }) =>
      ok({ results: searchCatalog(catalog, query, limit) }),
    ),
  );

  server.registerTool(
    "get_skill",
    {
      title: "Get an Arcana skill",
      description:
        "Return a skill's SKILL.md instructions (frontmatter and body) and the list of its other files. Follow the instructions; fetch a listed file with get_skill_file when the body points to it.",
      inputSchema: z.object({ name: skillName.describe("Skill name, e.g. ts-dev") }),
      outputSchema: skillOutput,
      annotations: READ_ONLY,
    },
    traced("get_skill", ({ name }: { name: string }) => {
      const skill = catalog.skills.get(name);
      if (!skill) return fail(`Unknown skill "${name}". list_skills shows the names.`);
      const file = readSkillFile(catalog, name, "SKILL.md");
      if (!file.ok) return fail(`Cannot read ${name}/SKILL.md: ${file.error}`);
      const body = extractFrontmatter(file.text)?.body.trim() ?? file.text;
      const files = skill.files.map((f) => ({ path: f.path, bytes: f.bytes }));
      const others = files.filter((f) => f.path !== "SKILL.md").map((f) => `- ${f.path} (${f.bytes} bytes)`);
      const text = [`# ${name}`, "", body, ...(others.length > 0 ? ["", "## Files", ...others] : [])].join("\n");
      return ok(
        {
          name,
          description: skill.description,
          frontmatter: { ...skill.frontmatter },
          body,
          files,
          tokens: skill.tokens,
          uri: skill.uri,
        },
        text,
      );
    }),
  );

  server.registerTool(
    "get_skill_file",
    {
      title: "Get a file of an Arcana skill",
      description:
        "Return one file of a skill as text: a reference, rule, script or asset that get_skill listed. Paths are relative to the skill folder, e.g. references/errors.md.",
      inputSchema: z.object({
        name: skillName.describe("Skill name, e.g. go-dev"),
        path: z.string().min(1).max(256).describe("A path from get_skill's file list"),
      }),
      outputSchema: fileOutput,
      annotations: READ_ONLY,
    },
    traced("get_skill_file", ({ name, path }: { name: string; path: string }) => {
      const file = readSkillFile(catalog, name, path);
      if (!file.ok) return fail(`Refused: ${file.error}`);
      const { name: skill, path: file_path, mimeType, text, bytes, sha256 } = file;
      return ok({ name: skill, path: file_path, mimeType, text, bytes, sha256 }, text);
    }),
  );

  server.registerTool(
    "recommend_skills",
    {
      title: "Recommend Arcana skills for a project",
      description:
        "Rank the skills for a project and fill a token budget with the best ones. The server never reads your disk: pass the task, the project paths you already listed (package.json, go.mod, Dockerfile) and stack words or package names.",
      inputSchema: z.object({
        task: z.string().max(2000).optional().describe("The task in your words"),
        files: z.array(z.string().max(512)).max(200).optional().describe("Project paths relative to the root"),
        stack: z
          .array(z.string().max(128))
          .max(50)
          .optional()
          .describe("Package names or stack words, e.g. next, fastapi"),
        budgetTokens: z.number().int().min(1000).max(200000).default(30000).describe("Most tokens of skills to load"),
        exclude: z.array(skillName).max(50).optional().describe("Skills you already have or do not want"),
      }),
      outputSchema: recommendOutput,
      annotations: READ_ONLY,
    },
    traced(
      "recommend_skills",
      (input: { task?: string; files?: string[]; stack?: string[]; budgetTokens: number; exclude?: string[] }) =>
        ok(recommendSkills(catalog, input)),
    ),
  );
}
