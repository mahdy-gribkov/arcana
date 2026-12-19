import * as p from "@clack/prompts";
import { ui } from "../utils/ui.js";
import { loadConfig } from "../utils/config.js";
import { getProvider, getProviders, clearProviderCache } from "../registry.js";
import { getCliReference } from "../command-defs.js";
import type { SkillInfo } from "../types.js";
import {
  buildMenuOptions,
  enterScreen,
  leaveScreen,
  pause,
  screen,
  statusLine,
  summarizeInstalled,
} from "./helpers.js";
import { listInstalledSkills } from "../utils/installed.js";
import { readSkillMeta } from "../utils/fs.js";
import { showWelcome } from "../utils/help.js";
import { spinner } from "../utils/prompt.js";
import { browseByCategory } from "./browse.js";
import { searchFlow } from "./search.js";
import { quickSetup } from "./setup.js";
import { manageInstalled } from "./manage.js";

/** Every enabled provider's list, plus the default provider's when it is an ad-hoc slug. One failing provider is skipped. */
async function loadSkills(providerName: string): Promise<SkillInfo[]> {
  const providers = getProviders();
  if (!providers.some((pr) => pr.name === providerName)) providers.push(getProvider(providerName));
  const all: SkillInfo[] = [];
  for (const provider of providers) {
    try {
      all.push(...(await provider.list()));
    } catch {
      /* offline or rate-limited provider: its skills are left out and the status line shows an empty catalog */
    }
  }
  return all;
}

export async function showInteractiveMenu(opts: { welcome?: boolean } = {}): Promise<void> {
  const providerName = loadConfig().defaultProvider;
  enterScreen();
  try {
    screen([]);
    const s = spinner();
    s.start("Loading skill catalog...");
    const allSkills = await loadSkills(providerName);
    s.stop();
    // The menu installs from the default provider, so that list is the catalog the counts are measured against.
    const catalog = new Set(allSkills.filter((sk) => sk.source === providerName).map((sk) => sk.name));

    let first = true;
    while (true) {
      screen([]);
      if (first && opts.welcome) {
        showWelcome();
        console.log();
      }
      const summary = summarizeInstalled(listInstalledSkills(), (n) => readSkillMeta(n) !== null, catalog);
      console.log(`  ${ui.dim(statusLine(summary, catalog.size, providerName))}`);
      console.log();

      if (first && opts.welcome && summary.managed === 0 && catalog.size > 0) {
        first = false;
        const wantsSetup = await p.confirm({
          message: "First time? Let's find the right skills for your project.",
          initialValue: true,
        });
        if (!p.isCancel(wantsSetup) && wantsSetup) {
          await quickSetup(allSkills, providerName);
          continue;
        }
      }
      first = false;

      const selected = await p.select({ message: "What would you like to do?", options: buildMenuOptions(summary) });
      if (p.isCancel(selected) || selected === "exit") break;

      try {
        switch (selected) {
          case "browse":
            await browseByCategory(allSkills, providerName);
            break;
          case "search":
            await searchFlow(allSkills, providerName);
            break;
          case "setup":
            await quickSetup(allSkills, providerName);
            break;
          case "installed":
            await manageInstalled(allSkills, providerName);
            break;
          case "doctor": {
            screen(["Health check"]);
            const { doctorCommand } = await import("../commands/doctor.js");
            doctorCommand();
            await pause();
            break;
          }
          case "curate": {
            screen(["Curate context"]);
            const { curateCommand } = await import("../commands/curate.js");
            curateCommand({});
            await pause();
            break;
          }
          case "ref":
            screen(["CLI reference"]);
            p.note(getCliReference(), "CLI Reference");
            await pause();
            break;
        }
      } catch (err) {
        if (err instanceof Error) p.log.error(err.message);
        await pause();
      }
    }
  } finally {
    leaveScreen();
  }
  clearProviderCache();
  p.outro(ui.dim("Until next time."));
}
