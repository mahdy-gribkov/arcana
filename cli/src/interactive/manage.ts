import * as p from "@clack/prompts";
import { isSkillInstalled, readSkillMeta } from "../utils/fs.js";
import { listInstalledSkills } from "../utils/installed.js";
import { ui, countSkills } from "../utils/ui.js";
import { spinner } from "../utils/prompt.js";
import { installOneCore } from "../utils/install-core.js";
import { planUpdates } from "../commands/update.js";
import type { SkillInfo } from "../types.js";
import { handleCancel, notArcanaWarning, pause, screen } from "./helpers.js";
import { SKILL_CATEGORIES } from "./categories.js";
import { skillDetailFlow } from "./skill-detail.js";
import { uninstallSkill } from "../commands/uninstall.js";

const NOT_ARCANA = "Not installed by Arcana";

export async function manageInstalled(allSkills: SkillInfo[], providerName: string): Promise<void> {
  while (true) {
    screen(["Your skills"]);
    const names = listInstalledSkills();

    if (names.length === 0) {
      p.log.info("No skills installed.");
      await pause();
      return;
    }

    // Folders without Arcana's meta were put there by another tool: one group of their own, never mixed in.
    const managed = names.filter((n) => readSkillMeta(n) !== null);
    const unmanaged = names.filter((n) => !managed.includes(n));
    const groups: { cat: string; skills: string[] }[] = [];
    const categorized = new Set<string>();

    for (const [cat, catSkills] of Object.entries(SKILL_CATEGORIES)) {
      const installed = catSkills.filter((s) => managed.includes(s));
      if (installed.length > 0) {
        groups.push({ cat, skills: installed });
        installed.forEach((s) => categorized.add(s));
      }
    }

    const uncategorized = managed.filter((s) => !categorized.has(s));
    if (uncategorized.length > 0) {
      groups.push({ cat: "Other", skills: uncategorized });
    }
    if (unmanaged.length > 0) {
      groups.push({ cat: NOT_ARCANA, skills: unmanaged });
    }

    const options = groups.map((g) => ({
      value: g.cat,
      label: g.cat,
      hint: g.cat === NOT_ARCANA ? `${g.skills.length}, no Arcana metadata` : `${g.skills.length} installed`,
    }));

    const picked = await p.select({
      message: "Select a category",
      options: [
        ...options,
        { value: "__update", label: ui.accent("Check for updates") },
        { value: "__bulk_uninstall", label: "Uninstall multiple..." },
        { value: "__back", label: "Back" },
      ],
    });
    handleCancel(picked);

    if (picked === "__back") return;
    if (picked === "__update") {
      await updateAll();
      await pause();
      continue;
    }
    if (picked === "__bulk_uninstall") {
      await bulkUninstall(names, new Set(unmanaged));
      continue;
    }

    const group = groups.find((g) => g.cat === picked);
    if (group) {
      await installedCategoryList(group.cat, group.skills, allSkills, providerName);
    }
  }
}

async function installedCategoryList(
  categoryName: string,
  installedNames: string[],
  allSkills: SkillInfo[],
  providerName: string,
): Promise<void> {
  while (true) {
    const stillInstalled = installedNames.filter((s) => isSkillInstalled(s));
    // The last skill was just removed from the detail screen, whose result the user already confirmed.
    if (stillInstalled.length === 0) return;
    screen(["Your skills", categoryName]);

    const options = stillInstalled.map((name) => {
      const meta = readSkillMeta(name);
      const ver = meta ? `v${meta.version}` : "";
      const date = meta?.installedAt ? new Date(meta.installedAt).toLocaleDateString() : "";
      return {
        value: name,
        label: name,
        hint: meta ? `${ver}${date ? `  ${date}` : ""}` : "not installed by Arcana",
      };
    });

    const picked = await p.select({
      message: "Pick a skill",
      options: [...options, { value: "__back", label: "Back" }],
    });
    handleCancel(picked);

    if (picked === "__back") return;

    await skillDetailFlow(picked, allSkills, providerName, ["Your skills", categoryName]);
  }
}

async function bulkUninstall(installedNames: string[], unmanaged: ReadonlySet<string>): Promise<void> {
  screen(["Your skills", "Uninstall"]);
  const selected = await p.multiselect({
    message: "Select skills to uninstall",
    options: installedNames.map((name) => ({
      value: name,
      label: name,
      hint: unmanaged.has(name) ? "not installed by Arcana" : undefined,
    })),
    required: false,
    maxItems: 15,
  });
  handleCancel(selected);

  const names = selected;
  if (names.length === 0) return;

  const foreign = names.filter((n) => unmanaged.has(n));
  if (foreign.length > 0) p.log.warn(notArcanaWarning(foreign));
  const ok = await p.confirm({
    message: `Uninstall ${countSkills(names.length)}?`,
    initialValue: foreign.length === 0,
  });
  handleCancel(ok);
  if (!ok) return;

  let removed = 0;
  for (const name of names) {
    const result = uninstallSkill(name);
    if (result.success) removed++;
    else p.log.error(`Failed to remove ${name}: ${result.error ?? "unknown error"}`);
  }
  p.log.success(`Removed ${countSkills(removed)} (a backup of each is kept)`);
  await pause();
}

async function updateAll(): Promise<void> {
  screen(["Your skills", "Updates"]);
  const installed = listInstalledSkills();

  if (installed.length === 0) {
    p.log.info("No skills installed.");
    return;
  }

  const s = spinner();
  s.start(`Checking ${countSkills(installed.length)} for updates...`);
  const plan = await planUpdates(installed, { explicit: false });
  s.stop(`Checked ${countSkills(installed.length)}`);
  for (const [name, reason] of Object.entries(plan.failed)) p.log.warn(`${name}: ${reason}`);
  const skipped = Object.keys(plan.skipped).length;
  if (skipped > 0)
    p.log.info(
      ui.dim(`Skipped ${countSkills(skipped)} Arcana cannot update (not installed by Arcana or not in a provider)`),
    );

  if (plan.updates.length === 0) {
    p.log.success("All skills are up to date.");
    return;
  }

  p.log.step(`${plan.updates.length} update${plan.updates.length !== 1 ? "s" : ""} available:`);
  for (const u of plan.updates) {
    p.log.info(`  ${ui.bold(u.name)}: v${u.from} -> v${u.to}`);
  }

  const ok = await p.confirm({ message: "Apply updates?" });
  handleCancel(ok);
  if (!ok) return;

  const spin = spinner();
  spin.start("Updating...");
  let updated = 0;
  for (const u of plan.updates) {
    spin.message(`Updating ${ui.bold(u.name)}...`);
    try {
      const result = await installOneCore(u.name, u.provider, { remote: u.remote });
      if (result.success) updated++;
      else p.log.error(`Failed to update ${u.name}: ${result.error ?? "unknown error"}`);
    } catch (err) {
      if (err instanceof Error) p.log.error(`Failed to update ${u.name}: ${err.message}`);
    }
  }
  spin.stop(`Updated ${countSkills(updated)}`);
}
