import * as p from "@clack/prompts";
import { isSkillInstalled, readSkillMeta, getSkillDir, getDirSize } from "../utils/fs.js";
import { installOneCore } from "../utils/install-core.js";
import type { SkillInfo } from "../types.js";
import { uninstallSkill } from "../commands/uninstall.js";
import { ui } from "../utils/ui.js";
import { spinner } from "../utils/prompt.js";
import { getProvider } from "../registry.js";
import { handleCancel, notArcanaWarning, pause, screen } from "./helpers.js";
import { getCategoryFor, getRelatedSkills } from "./categories.js";
import { skillTokenEstimate } from "../utils/installed.js";

async function doInstall(skillName: string, providerName: string): Promise<boolean> {
  const provider = getProvider(providerName);
  const s = spinner();
  s.start(`Installing ${ui.bold(skillName)}...`);
  try {
    const result = await installOneCore(skillName, provider, {});
    if (!result.success) {
      s.fail(`Failed to install ${skillName}`);
      if (result.error) p.log.error(ui.dim(result.error));
      return false;
    }
    s.stop(`Installed ${ui.bold(skillName)} (${result.files?.length ?? 0} files)`);
    return true;
  } catch (err) {
    s.fail(`Failed to install ${skillName}`);
    if (err instanceof Error) p.log.error(ui.dim(err.message));
    return false;
  }
}

/** One skill's screen: details, then install, update or uninstall; the result stays until Enter. */
export async function skillDetailFlow(
  skillName: string,
  allSkills: SkillInfo[],
  providerName: string,
  crumbs: string[],
): Promise<void> {
  screen([...crumbs, skillName]);
  const installed = isSkillInstalled(skillName);
  const meta = installed ? readSkillMeta(skillName) : null;
  // An installed skill is described by the provider it came from; otherwise by the provider the menu installs from.
  const source = meta?.source ?? providerName;
  const info =
    allSkills.find((s) => s.name === skillName && s.source === source) ?? allSkills.find((s) => s.name === skillName);

  // Build info block with visual hierarchy
  const lines: string[] = [];

  // Header
  lines.push(`${ui.bold(skillName)} ${info ? ui.dim(`v${info.version}`) : ""}`);
  if (info?.description) lines.push(ui.dim(info.description));
  lines.push("");

  // Status (most important, shown first)
  if (installed && meta) {
    const date = meta.installedAt ? new Date(meta.installedAt).toLocaleDateString() : "";
    const est = skillTokenEstimate(skillName);
    const tokenStr = est.tokens > 0 ? `  ~${(est.tokens / 1000).toFixed(1)}K tokens` : "";
    lines.push(
      `${ui.success("Installed")}  v${meta.version}${date ? `  ${date}` : ""}${tokenStr}  from ${meta.source}`,
    );
  } else if (installed) {
    lines.push(ui.warn("Installed by another tool (no Arcana metadata)"));
  } else {
    lines.push(ui.dim("Not installed"));
  }

  // Aligned metadata
  const metadata: [string, string][] = [];
  // Trust describes a provider's listing; a folder no provider lists has none to show.
  if (info?.verified) metadata.push(["Trust", ui.success("Official repo")]);
  else if (info) metadata.push(["Trust", "Community"]);
  if (info?.author) metadata.push(["Author", info.author]);
  if (info?.tags && info.tags.length > 0) metadata.push(["Tags", info.tags.join(", ")]);
  const category = getCategoryFor(skillName);
  if (category) metadata.push(["Category", category]);

  if (metadata.length > 0) lines.push("");
  const maxLabel = Math.max(0, ...metadata.map(([k]) => k.length));
  for (const [key, val] of metadata) {
    lines.push(`${ui.dim(key.padEnd(maxLabel + 1))} ${val}`);
  }

  // Relations
  const related = getRelatedSkills(skillName);
  const hasRelations =
    (info?.companions && info.companions.length > 0) ||
    (info?.conflicts && info.conflicts.length > 0) ||
    related.length > 0;

  if (hasRelations) {
    lines.push("");
    if (info?.companions && info.companions.length > 0) {
      lines.push(`${ui.dim("Works with:")} ${info.companions.join(", ")}`);
    }
    if (info?.conflicts && info.conflicts.length > 0) {
      lines.push(`${ui.error("Conflicts:")}  ${info.conflicts.join(", ")}`);
    }
    if (related.length > 0) {
      lines.push(`${ui.dim("Related:")}    ${related.join(", ")}`);
    }
  }

  p.note(lines.join("\n"), skillName);

  // Action menu
  const actions: { value: string; label: string; hint?: string }[] = [];
  if (installed && meta) {
    actions.push({ value: "reinstall", label: "Update to latest" });
    actions.push({ value: "uninstall", label: "Uninstall" });
  } else if (installed) {
    actions.push({ value: "uninstall", label: "Uninstall", hint: "not installed by Arcana" });
  } else {
    actions.push({ value: "install", label: "Install this skill" });
  }
  actions.push({ value: "__back", label: "Back" });

  const action = await p.select({ message: "Action", options: actions });
  handleCancel(action);

  switch (action) {
    case "install":
    case "reinstall": {
      await doInstall(skillName, source);
      await pause();
      return;
    }
    case "uninstall": {
      // Dry-run preview
      const skillDir = getSkillDir(skillName);
      const size = getDirSize(skillDir);
      p.log.info(ui.dim(`  Will remove: ${skillDir}`));
      const files = meta?.fileCount === undefined ? "" : ` (${meta.fileCount} files)`;
      p.log.info(ui.dim(`  Size: ${(size / 1024).toFixed(1)} KB${files}`));
      p.log.info(ui.dim(`  A backup will be created before removal.`));
      if (!meta) p.log.warn(notArcanaWarning([skillName]));

      const ok = await p.confirm({ message: `Uninstall ${ui.bold(skillName)}?`, initialValue: meta !== null });
      handleCancel(ok);
      if (ok) {
        const result = uninstallSkill(skillName);
        if (result.success) {
          p.log.success(`Removed ${ui.bold(skillName)}`);
          if (result.backupPath) {
            p.log.info(ui.dim(`  Backup: ${result.backupPath}`));
          }
        } else {
          p.log.error(`Failed to remove ${skillName}: ${result.error ?? "unknown error"}`);
        }
        await pause();
      }
      return;
    }
  }
}
