import * as p from "@clack/prompts";
import { isSkillInstalled } from "../utils/fs.js";
import { getProvider } from "../registry.js";
import { ui } from "../utils/ui.js";
import { spinner } from "../utils/prompt.js";
import type { SkillInfo } from "../types.js";
import { handleCancel, pause, screen, truncate } from "./helpers.js";
import { skillDetailFlow } from "./skill-detail.js";

export async function searchFlow(allSkills: SkillInfo[], providerName: string): Promise<void> {
  while (true) {
    screen(["Search"]);
    const query = await p.text({
      message: "Search for:",
      placeholder: "e.g. testing, review, golang",
      validate: (v) => (!v || v.trim().length === 0 ? "Enter a search term" : undefined),
    });
    handleCancel(query);

    const provider = getProvider(providerName);
    const s = spinner();
    s.start(`Searching "${query}"...`);
    let results: SkillInfo[];
    try {
      results = await provider.search(query);
    } catch (err) {
      s.fail("Search failed");
      if (err instanceof Error) p.log.error(ui.dim(err.message));
      await pause();
      return;
    }
    s.stop(`${results.length} result${results.length !== 1 ? "s" : ""}`);

    if (results.length === 0) {
      p.log.info("No skills matched. Try a different query.");
      const again = await p.confirm({ message: "Search again?" });
      handleCancel(again);
      if (!again) return;
      continue;
    }

    const nav = await searchResultsPicker(query, results, allSkills, providerName);
    if (nav === "done") return;
    // "search" continues the loop
  }
}

async function searchResultsPicker(
  query: string,
  results: SkillInfo[],
  allSkills: SkillInfo[],
  providerName: string,
): Promise<"done" | "search"> {
  const crumbs = ["Search", `"${query}"`];
  while (true) {
    screen(crumbs);
    const options = results.map((skill) => ({
      value: skill.name,
      label: `${skill.name}${isSkillInstalled(skill.name) ? ui.success(" \u2713") : ""}`,
      hint: truncate(skill.description, 50),
    }));

    const picked = await p.select({
      message: `${results.length} result${results.length !== 1 ? "s" : ""}`,
      options: [...options, { value: "__search", label: "Search again" }, { value: "__back", label: "Back" }],
    });
    handleCancel(picked);

    if (picked === "__search") return "search";
    if (picked === "__back") return "done";

    await skillDetailFlow(picked, allSkills, providerName, crumbs);
  }
}
