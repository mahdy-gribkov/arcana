import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const DESCRIPTION = "Reviews widgets for correctness and style. Use when a widget changes or before a widget release.";

/** Write a skill under `root` that passes validateSkillDir, plus `extra` files by relative path. */
export function writeSkill(root: string, name: string, extra: Record<string, string | Buffer> = {}, meta = ""): void {
  const dir = join(root, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "SKILL.md"),
    `---\nname: ${name}\ndescription: ${DESCRIPTION}\n${meta}---\n\n## Steps\n\nBAD: guess. GOOD: read the file first, then change it.\n\n\`\`\`ts\nconst x = 1;\n\`\`\`\n`,
  );
  for (const [path, content] of Object.entries(extra)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
}
