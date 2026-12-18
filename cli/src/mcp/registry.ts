/**
 * Built-in registry of recommended MCP servers.
 * Every npx package is pinned to an exact version checked with `npm view <pkg>@<ver> version`,
 * so `npx -y` never resolves a name or version nobody reviewed.
 */
export interface McpServerDef {
  name: string;
  description: string;
  command: string;
  args: string[];
  envKeys?: string[];
}

export const MCP_REGISTRY: McpServerDef[] = [
  {
    name: "context7",
    description: "Live version-specific documentation from source repos (Upstash)",
    command: "npx",
    args: ["-y", "@upstash/context7-mcp@4.9.14"],
    envKeys: ["CONTEXT7_API_KEY"],
  },
  {
    name: "filesystem",
    description: "File system operations for AI agents (Model Context Protocol reference server)",
    command: "npx",
    args: ["-y", "@modelcontextprotocol/server-filesystem@2.4.3"],
  },
  {
    name: "memory",
    description: "Persistent knowledge-graph memory for agents (Model Context Protocol reference server)",
    command: "npx",
    args: ["-y", "@modelcontextprotocol/server-memory@2.2.3"],
  },
];

export function getServerDef(name: string): McpServerDef | undefined {
  return MCP_REGISTRY.find((s) => s.name === name);
}

export function listRegistry(): McpServerDef[] {
  return [...MCP_REGISTRY];
}
