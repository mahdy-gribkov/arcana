import { existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import * as p from "@clack/prompts";
import chalk from "chalk";
import { atomicWriteSync } from "../utils/atomic.js";
import { renderBanner } from "../utils/help.js";
import { SKILL_NAME_REGEX } from "../constants.js";
import { text } from "../utils/prompt.js";
import { MAX_DESC_LENGTH, MIN_DESC_LENGTH, renderFrontmatter } from "../utils/frontmatter.js";

/** Default parent folder for a new skill: ./skills in the author's working directory, as in this repo. */
export const DEFAULT_CREATE_DIR = "skills";

export function generateSkillMd(name: string, description: string): string {
  return `${renderFrontmatter(name, description)}
## Overview

${description}

## Workflow

<!-- Step-by-step instructions for the agent -->

1. Step one
2. Step two
3. Step three

## Examples

\`\`\`typescript
// BAD: Description of anti-pattern
const bad = "example";

// GOOD: Description of correct approach
const good = "example";
\`\`\`

## Anti-patterns

<!-- List common mistakes with BAD/GOOD pairs -->

## References

See \`references/\` for detailed documentation.
`;
}

/* v8 ignore start */
export async function createCommand(name: string, opts: { description?: string; dir?: string } = {}): Promise<void> {
  console.log(renderBanner());
  console.log();
  p.intro(chalk.bold("Create a new skill"));

  if (!SKILL_NAME_REGEX.test(name)) {
    p.cancel("Invalid skill name. Use lowercase letters and digits in hyphen-separated words, up to 64 characters.");
    process.exit(1);
  }

  const parentDir = resolve(opts.dir ?? DEFAULT_CREATE_DIR);
  const skillDir = join(parentDir, name);
  if (existsSync(skillDir)) {
    p.cancel(`Skill "${name}" already exists at ${skillDir}`);
    process.exit(1);
  }

  p.log.info(`Skill name: ${chalk.cyan(name)}`);

  const description = await text(`Description (${MIN_DESC_LENGTH}-${MAX_DESC_LENGTH} chars)`, {
    value: opts.description,
    placeholder: "A skill that helps with...",
    validate: (val) => {
      const length = val.trim().length;
      if (length === 0) return "Description is required";
      if (length < MIN_DESC_LENGTH) return `Too short (${length} chars, minimum ${MIN_DESC_LENGTH})`;
      if (length > MAX_DESC_LENGTH) return `Too long (${length} chars, maximum ${MAX_DESC_LENGTH})`;
      return undefined;
    },
    hint: 'Pass --description "<text>".',
  });

  if (description === null) {
    p.cancel("Cancelled.");
    process.exit(1);
  }

  const desc = description.trim();

  try {
    mkdirSync(skillDir, { recursive: true });
    atomicWriteSync(join(skillDir, "SKILL.md"), generateSkillMd(name, desc), 0o644);

    const scriptsDir = join(skillDir, "scripts");
    const referencesDir = join(skillDir, "references");
    mkdirSync(scriptsDir, { recursive: true });
    mkdirSync(referencesDir, { recursive: true });
    atomicWriteSync(join(scriptsDir, ".gitkeep"), "", 0o644);
    atomicWriteSync(join(referencesDir, ".gitkeep"), "", 0o644);
  } catch (err) {
    p.cancel(`Failed to create skill: ${err instanceof Error ? err.message : "unknown error"}`);
    process.exit(1);
  }

  p.log.success(`Created skill: ${chalk.bold(name)}`);
  p.log.info(`Location: ${skillDir}`);
  p.log.info("Edit SKILL.md to add your skill instructions.");
  p.outro(`Next: ${chalk.cyan(`arcana validate ${name} --source ${parentDir}`)}`);
}
/* v8 ignore stop */
