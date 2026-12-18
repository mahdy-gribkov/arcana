import { createHash } from "node:crypto";
import { closeSync, constants, fstatSync, openSync, readSync, realpathSync } from "node:fs";
import { extname, isAbsolute, join, resolve, sep } from "node:path";
import { SkillsExtension, type SkillCatalog, type SkillFiles } from "@modelcontextprotocol/server/ext/skills";
import { nodeSkillFiles } from "@modelcontextprotocol/server/ext/skills/node";
import { isBundled } from "../utils/bundle.js";
import { relationsFromMetadata, validateSkillDir, type SkillRelations } from "../utils/frontmatter.js";
import { estimateTokens } from "../utils/tokens.js";

/** Largest skill file get_skill_file returns. Every bundled file is far below it; a bigger one is refused unread. */
export const SKILL_FILE_MAX_BYTES = 256 * 1024;

/** One file of a bundled skill, as published in the Skills extension manifest. */
interface CatalogFile {
  /** Path inside the skill folder, `/`-separated, e.g. `references/errors.md`. */
  path: string;
  bytes: number;
  /** Hex SHA-256 of the file's bytes at server start. */
  sha256: string;
}

export interface CatalogSkill extends SkillRelations {
  name: string;
  description: string;
  /** The SKILL.md frontmatter, verbatim. */
  frontmatter: Readonly<Record<string, unknown>>;
  /** `skill://<name>/SKILL.md`, the Skills extension URI. */
  uri: string;
  /** Every file of the skill, sorted by path: the allowlist get_skill_file serves from. */
  files: CatalogFile[];
  /** Estimated tokens of the text an agent loads: SKILL.md plus references/ and rules/ markdown. */
  tokens: number;
}

export interface Catalog {
  /** Absolute folder of skill folders. */
  root: string;
  /** The Skills extension (SEP-2640) serving the same folder: skills/list, skills/get, skill:// resources. */
  extension: SkillCatalog;
  skills: ReadonlyMap<string, CatalogSkill>;
}

/** Text that counts toward a skill's load cost, the same parts `readSkillContent` joins for an install. */
function isLoadedText(path: string): boolean {
  return path === "SKILL.md" || (/^(references|rules)\//.test(path) && path.endsWith(".md"));
}

/** The skills folder as the Skills extension sees it: without what the npm tarball leaves out (evals). */
function bundleFiles(root: string): SkillFiles {
  const files = nodeSkillFiles(root);
  return {
    list: async (dir) => (await files.list(dir)).filter((e) => isBundled(e.name)),
    read: (path) => files.read(path),
  };
}

/**
 * Read the skills under `root` once, as the tarball ships them, so a repo checkout serves the same files. The bundle is ours, so any problem is a build bug: a skill the
 * extension would skip (symlink, name and folder differ, over the size limits) or one that fails
 * `validateSkillDir` throws here and the server does not start.
 */
export async function loadCatalog(root: string): Promise<Catalog> {
  const absRoot = resolve(root);
  const problems: string[] = [];
  const extension = await SkillsExtension.load(bundleFiles(absRoot), {
    strict: true,
    onWarning: (w) => problems.push(`${w.path}: ${w.message}`),
  });
  const skills = new Map<string, CatalogSkill>();

  for (const entry of extension.entries) {
    const name = entry.frontmatter.name;
    const prefix = `skill://${name}/`;
    if (entry.uri !== `${prefix}SKILL.md` || entry.resources === "dynamic") {
      problems.push(`${entry.uri}: not a top-level skill folder`);
      continue;
    }
    const validation = validateSkillDir(join(absRoot, name), name);
    if (!validation.valid) problems.push(`${name}: ${validation.errors.join("; ")}`);

    const files = entry.resources
      .map((r) => ({ path: r.uri.slice(prefix.length), bytes: r.size, sha256: r.digest.replace(/^sha256:/, "") }))
      .sort((a, b) => a.path.localeCompare(b.path));
    const loadedBytes = files.filter((f) => isLoadedText(f.path)).reduce((sum, f) => sum + f.bytes, 0);
    skills.set(name, {
      name,
      description: entry.frontmatter.description.trim(),
      frontmatter: entry.frontmatter,
      uri: entry.uri,
      files,
      tokens: estimateTokens(loadedBytes),
      ...relationsFromMetadata(entry.frontmatter.metadata),
    });
  }

  if (skills.size === 0) problems.push(`no skills found in ${absRoot}`);
  if (problems.length > 0) throw new Error(`Invalid skill bundle: ${problems.join(" | ")}`);
  return { root: absRoot, extension, skills };
}

/** A file read from the catalog, or why it was refused. Refusals never touch the disk past the allowlist. */
export type SkillFileRead =
  | { ok: true; name: string; path: string; mimeType: string; text: string; bytes: number; sha256: string }
  | { ok: false; error: string };

const MIME_TYPES: Readonly<Record<string, string>> = {
  ".md": "text/markdown",
  ".json": "application/json",
  ".yml": "application/yaml",
  ".yaml": "application/yaml",
  ".py": "text/x-python",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".txt": "text/plain",
};

/** Reasons a requested path is refused before any lookup; the allowlist would refuse it too. */
function pathProblem(path: string): string | null {
  if (path.includes("\0")) return "path contains a NUL byte";
  if (path.includes("\\")) return "path uses a backslash; use / between folders";
  if (isAbsolute(path) || path.startsWith("/")) return "path must be relative to the skill folder";
  if (path.split("/").some((s) => s === ".." || s === "." || s === "")) return "path has an empty, . or .. segment";
  return null;
}

const decoder = new TextDecoder("utf-8", { fatal: true });

/**
 * Read one file of one skill. Order: path shape, skill name, allowlist (the manifest built at start),
 * size cap, containment of the real path, a no-follow open of a regular file, then the byte count and
 * SHA-256 against the manifest, so a file swapped or edited after start is refused.
 */
export function readSkillFile(catalog: Catalog, name: string, path: string): SkillFileRead {
  const problem = pathProblem(path);
  if (problem) return { ok: false, error: problem };
  const skill = catalog.skills.get(name);
  if (!skill) return { ok: false, error: `unknown skill "${name}"` };
  const entry = skill.files.find((f) => f.path === path);
  if (!entry) return { ok: false, error: `"${path}" is not a file of ${name}; get_skill lists its files` };
  if (entry.bytes > SKILL_FILE_MAX_BYTES) {
    return { ok: false, error: `"${path}" is ${entry.bytes} bytes, over the ${SKILL_FILE_MAX_BYTES}-byte limit` };
  }

  const full = resolve(catalog.root, name, path);
  let fd: number;
  try {
    const realRoot = realpathSync(catalog.root);
    if (!full.startsWith(catalog.root + sep) || !realpathSync(full).startsWith(realRoot + sep)) {
      return { ok: false, error: `"${path}" resolves outside the skill folder` };
    }
    // O_NOFOLLOW refuses a symlink in the last component where the platform has it (not Windows).
    fd = openSync(full, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  } catch {
    return { ok: false, error: `"${path}" cannot be opened as a regular file` };
  }
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size !== entry.bytes) {
      return { ok: false, error: `"${path}" changed since the server started` };
    }
    const buffer = Buffer.alloc(entry.bytes);
    const read = entry.bytes === 0 ? 0 : readSync(fd, buffer, 0, entry.bytes, 0);
    const sha256 = createHash("sha256").update(buffer).digest("hex");
    if (read !== entry.bytes || sha256 !== entry.sha256) {
      return { ok: false, error: `"${path}" changed since the server started` };
    }
    let text: string;
    try {
      text = decoder.decode(buffer);
    } catch {
      return { ok: false, error: `"${path}" is not UTF-8 text; read ${skill.uri.replace(/SKILL\.md$/, path)}` };
    }
    const mimeType = MIME_TYPES[extname(path).toLowerCase()] ?? "text/plain";
    return { ok: true, name, path, mimeType, text, bytes: entry.bytes, sha256 };
  } finally {
    closeSync(fd);
  }
}
