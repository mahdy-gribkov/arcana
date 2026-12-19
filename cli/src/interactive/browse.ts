import * as p from "@clack/prompts";
import { isSkillInstalled } from "../utils/fs.js";
import { getProvider } from "../registry.js";
import { installOneCore } from "../utils/install-core.js";
import { ui, countSkills } from "../utils/ui.js";
import { spinner } from "../utils/prompt.js";
import type { SkillInfo } from "../types.js";
import { handleCancel, pause, screen, truncate } from "./helpers.js";
import { SKILL_CATEGORIES } from "./categories.js";
import { skillDetailFlow } from "./skill-detail.js";

async function doBatchInstall(names: string[], providerName: string): Promise<number> {
  if (names.length === 0) return 0;
  const provider = getProvider(providerName);
  const s = spinner();
  s.start(`Installing ${countSkills(names.length)}...`);
  let installed = 0;
  const failures: string[] = [];
  for (const [i, name] of names.entries()) {
    s.message(`Installing ${ui.bold(name)} (${i + 1}/${names.length})...`);
    try {
      const result = await installOneCore(name, provider, {});
      if (result.success) installed++;
      else failures.push(`${name}: ${result.error ?? "not installed"}`);
    } catch (err) {
      failures.push(`${name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  s.stop(`Installed ${countSkills(installed)}`);
  for (const f of failures) p.log.error(ui.dim(f));
  return installed;
}

export async function browseByCategory(allSkills: SkillInfo[], providerName: string): Promise<void> {
  const availableNames = new Set(allSkills.map((s) => s.name));

  while (true) {
    screen(["Browse"]);
    const categoryOptions = Object.entries(SKILL_CATEGORIES).map(([name, skills]) => {
      const valid = skills.filter((s) => availableNames.has(s));
      const installedCount = valid.filter((s) => isSkillInstalled(s)).length;
      return {
        value: name,
        label: name,
        hint: `${countSkills(valid.length)}, ${installedCount} installed`,
      };
    });

    const category = await p.select({
      message: "Select a category",
      options: [...categoryOptions, { value: "__back", label: "Back" }],
    });
    handleCancel(category);
    if (category === "__back") return;

    await categorySkillList(category, SKILL_CATEGORIES[category] ?? [], allSkills, providerName);
  }
}

async function categorySkillList(
  categoryName: string,
  skillNames: string[],
  allSkills: SkillInfo[],
  providerName: string,
): Promise<void> {
  const availableNames = new Set(allSkills.map((s) => s.name));
  const validSkills = skillNames.filter((s) => availableNames.has(s));

  if (validSkills.length === 0) {
    screen(["Browse", categoryName]);
    p.log.warn("No skills found in this category.");
    await pause();
    return;
  }

  while (true) {
    screen(["Browse", categoryName]);
    const options = validSkills.map((name) => {
      const info = allSkills.find((s) => s.name === name);
      const installed = isSkillInstalled(name);
      return {
        value: name,
        label: `${name}${installed ? ui.success(" \u2713") : ""}`,
        hint: truncate(info?.description ?? "", 50),
      };
    });

    const notInstalled = validSkills.filter((s) => !isSkillInstalled(s));
    const extraOptions: { value: string; label: string; hint?: string }[] = [];
    if (notInstalled.length > 0) {
      extraOptions.push({
        value: "__install_all",
        label: `Install all uninstalled`,
        hint: `${countSkills(notInstalled.length)}`,
      });
    }
    extraOptions.push({ value: "__back", label: "Back to categories" });

    const picked = await p.select({
      message: "Pick a skill",
      options: [...options, ...extraOptions],
    });
    handleCancel(picked);

    if (picked === "__back") return;
    if (picked === "__install_all") {
      await doBatchInstall(notInstalled, providerName);
      await pause();
      continue;
    }

    await skillDetailFlow(picked, allSkills, providerName, ["Browse", categoryName]);
  }
}

export { doBatchInstall };
