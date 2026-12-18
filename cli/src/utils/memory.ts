import { existsSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import { atomicWriteSync } from "./atomic.js";
import { isRecord } from "./validate.js";
import { randomBytes } from "node:crypto";
import { arcanaPath, ensureArcanaDir } from "./paths.js";

interface Memory {
  id: string;
  content: string;
  tags: string[];
  project?: string;
  created: string;
}

/** Parse boundary for memories.json: a malformed entry is dropped, never trusted. */
function isMemory(value: unknown): value is Memory {
  if (!isRecord(value)) return false;
  const m = new Map<string, unknown>(Object.entries(value));
  const tags = m.get("tags");
  const project = m.get("project");
  return (
    typeof m.get("id") === "string" &&
    typeof m.get("content") === "string" &&
    typeof m.get("created") === "string" &&
    Array.isArray(tags) &&
    tags.every((t) => typeof t === "string") &&
    (project === undefined || typeof project === "string")
  );
}

const MAX_MEMORIES = 200;

function memoriesPath(): string {
  return arcanaPath("memories.json");
}

function readMemories(): Memory[] {
  const p = memoriesPath();
  if (!existsSync(p)) return [];
  try {
    const data: unknown = JSON.parse(readFileSync(p, "utf-8"));
    return Array.isArray(data) ? data.filter(isMemory) : [];
  } catch {
    return [];
  }
}

function writeMemories(memories: Memory[]): void {
  ensureArcanaDir();
  atomicWriteSync(memoriesPath(), JSON.stringify(memories, null, 2));
}

function generateId(): string {
  return randomBytes(4).toString("hex");
}

/** Add a memory. Extracts tags from content if not provided. */
export function addMemory(content: string, opts?: { tags?: string[]; project?: string }): Memory {
  const memories = readMemories();

  const tags = opts?.tags ?? [];
  // Auto-extract simple tags from content if none provided
  if (tags.length === 0) {
    const words = content.toLowerCase().split(/\s+/);
    const keywords = words.filter(
      (w) =>
        w.length > 3 &&
        !["always", "never", "should", "this", "that", "with", "from", "have", "will", "when", "then", "than"].includes(
          w,
        ),
    );
    tags.push(...keywords.slice(0, 3));
  }

  const project = opts?.project ?? basename(process.cwd());

  const memory: Memory = {
    id: generateId(),
    content,
    tags,
    project,
    created: new Date().toISOString(),
  };

  memories.push(memory);
  // Cap at max
  while (memories.length > MAX_MEMORIES) memories.shift();

  writeMemories(memories);
  return memory;
}

/** Search memories by query (substring + tag match). */
export function searchMemories(query: string, opts?: { project?: string }): Memory[] {
  const memories = readMemories();
  const q = query.toLowerCase();

  return memories
    .filter((m) => {
      // Project filter
      if (opts?.project && m.project !== opts.project) return false;
      // Content match
      if (m.content.toLowerCase().includes(q)) return true;
      // Tag match
      if (m.tags.some((t) => t.toLowerCase().includes(q))) return true;
      return false;
    })
    .sort((a, b) => new Date(b.created).getTime() - new Date(a.created).getTime());
}

/** List all memories, optionally filtered by project. */
export function listMemories(opts?: { project?: string; limit?: number }): Memory[] {
  const memories = readMemories();
  let filtered = memories;
  if (opts?.project) {
    filtered = filtered.filter((m) => m.project === opts.project);
  }
  filtered.sort((a, b) => new Date(b.created).getTime() - new Date(a.created).getTime());
  if (opts?.limit) {
    filtered = filtered.slice(0, opts.limit);
  }
  return filtered;
}

/** Remove a memory by ID. */
export function removeMemory(id: string): boolean {
  const memories = readMemories();
  const idx = memories.findIndex((m) => m.id === id);
  if (idx === -1) return false;
  memories.splice(idx, 1);
  writeMemories(memories);
  return true;
}
