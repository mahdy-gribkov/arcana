import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

/**
 * Whether a file or folder name belongs in the skill bundle. evals/ holds a skill's test cases for
 * `claude plugin eval`, which agents never read; dot files (.DS_Store), __pycache__ and .pyc are local
 * leftovers of a script test run or Finder. The one filter for every copy an agent can get: prepack's
 * copy into the npm tarball, the MCP catalog and the official provider over a repo checkout's skills/.
 */
export function isBundled(name: string): boolean {
  return name !== "evals" && name !== "__pycache__" && !name.startsWith(".") && !name.endsWith(".pyc");
}

/**
 * The official skills that ship inside this package: <pkg>/skills, which prepack fills from the repo's
 * skills/ folder. A repo checkout has no <pkg>/skills, so the repo's own skills/ folder is used.
 * `moduleUrl` is this file's URL, at <pkg>/src/utils or <pkg>/dist/utils, so both are fixed depths from it.
 * The official provider (install, list) and `arcana mcp` both serve this folder.
 */
export function bundledSkillsDir(moduleUrl: string = import.meta.url): string {
  const packaged = fileURLToPath(new URL("../../skills", moduleUrl));
  return existsSync(packaged) ? packaged : fileURLToPath(new URL("../../../skills", moduleUrl));
}
