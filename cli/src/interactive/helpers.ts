import * as p from "@clack/prompts";
import { listInstalledSkills } from "../utils/installed.js";
import { clearProviderCache } from "../registry.js";
import { ui } from "../utils/ui.js";
import { skillTokenEstimate } from "../utils/tokens.js";

function cancelAndExit(): never {
  clearProviderCache();
  p.cancel("Goodbye.");
  process.exit(0);
}

/** Exits on a clack cancel; afterwards the value is narrowed to the answer type. */
export function handleCancel<T>(value: T): asserts value is Exclude<T, symbol> {
  if (p.isCancel(value)) cancelAndExit();
}

export function truncate(str: string, max: number): string {
  return str.length > max ? str.slice(0, max) + "..." : str;
}

export function getTotalTokenBudget(): {
  totalKB: number;
  totalTokens: number;
  count: number;
  skills: { name: string; tokens: number; kb: number }[];
} {
  const names = listInstalledSkills();
  const skills = names.map((name) => {
    const est = skillTokenEstimate(name);
    return { name, tokens: est.tokens, kb: est.kb };
  });
  skills.sort((a, b) => b.tokens - a.tokens);
  const totalKB = skills.reduce((sum, s) => sum + s.kb, 0);
  const totalTokens = skills.reduce((sum, s) => sum + s.tokens, 0);
  return { totalKB, totalTokens, count: names.length, skills };
}

export function buildMenuOptions(installedCount: number) {
  const isNew = installedCount === 0;
  const options: { value: string; label: string; hint?: string }[] = [];

  if (isNew) {
    options.push({
      value: "setup",
      label: ui.accent("Get Started"),
      hint: "detect project, install recommended skills",
    });
  } else {
    options.push({
      value: "installed",
      label: "Your skills",
      hint: `${installedCount} installed, manage & update`,
    });
  }

  options.push({ value: "browse", label: "Browse marketplace" });
  options.push({ value: "search", label: "Search skills" });

  if (!isNew) {
    options.push({ value: "setup", label: "Get Started", hint: "detect project, add more skills" });
  }

  options.push({ value: "curate", label: "Curate context", hint: "auto-select skills for token budget" });
  options.push({ value: "health", label: "Health check" });
  options.push({ value: "optimize", label: "Token budget" });
  options.push({ value: "ref", label: "CLI reference" });
  options.push({ value: "exit", label: "Exit" });

  return options;
}
