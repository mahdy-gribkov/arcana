import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

/**
 * The official skills that ship inside this package: <pkg>/skills, which prepack fills from the repo's
 * skills/ folder. A repo checkout has no <pkg>/skills, so the repo's own skills/ folder is used.
 * This file sits at <pkg>/src/utils or <pkg>/dist/utils, so both are fixed depths from here.
 * The official provider (install, list) and `arcana mcp` both serve this folder.
 */
export function bundledSkillsDir(): string {
  const packaged = fileURLToPath(new URL("../../skills", import.meta.url));
  return existsSync(packaged) ? packaged : fileURLToPath(new URL("../../../skills", import.meta.url));
}
