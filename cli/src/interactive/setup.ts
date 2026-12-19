import { existsSync } from "node:fs";
import { join } from "node:path";
import * as p from "@clack/prompts";
import { isSkillInstalled } from "../utils/fs.js";
import type { SkillInfo } from "../types.js";
import { handleCancel, pause, screen } from "./helpers.js";
import { doBatchInstall } from "./browse.js";
import { ui } from "../utils/ui.js";
import { detectProjectContext } from "../utils/project-context.js";

export async function quickSetup(allSkills: SkillInfo[], providerName: string): Promise<void> {
  const { SKILL_SUGGESTIONS, SKILL_SUGGESTIONS_DEFAULT } = await import("../commands/init.js");
  screen(["Get started"]);
  const proj = detectProjectContext(process.cwd());
  p.log.step(`Detected: ${ui.accent(proj.name)} (${proj.type})`);

  const suggestions: string[] = SKILL_SUGGESTIONS[proj.type] ?? SKILL_SUGGESTIONS_DEFAULT;
  const availableNames = new Set(allSkills.map((s) => s.name));
  const validSuggestions = suggestions.filter((s: string) => availableNames.has(s));

  if (validSuggestions.length === 0) {
    p.log.info("No specific recommendations for this project type.");
    await pause();
    return;
  }

  const notInstalled = validSuggestions.filter((s: string) => !isSkillInstalled(s));
  if (notInstalled.length === 0) {
    p.log.success("All recommended skills are already installed.");
    await pause();
    return;
  }

  const options = validSuggestions.map((name: string) => {
    const installed = isSkillInstalled(name);
    return {
      value: name,
      label: `${name}${installed ? ui.success(" \u2713 installed") : ""}`,
      hint: installed ? "already installed" : "not installed",
    };
  });

  const selected = await p.multiselect({
    message: `Recommended skills for ${proj.type}`,
    options,
    required: false,
  });
  handleCancel(selected);
  if (selected.length === 0) return;

  const toInstall = selected.filter((s: string) => !isSkillInstalled(s));
  if (toInstall.length > 0) {
    await doBatchInstall(toInstall, providerName);
  } else if (selected.length > 0) {
    p.log.info("All selected skills are already installed.");
  }

  if (!existsSync(join(process.cwd(), "CLAUDE.md"))) {
    p.log.info(`Tip: Run ${ui.accent("arcana init")} to create project config files.`);
  }
  await pause();
}
