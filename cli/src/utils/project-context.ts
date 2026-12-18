import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, basename } from "node:path";
import { listInstalledSkills } from "./installed.js";
import {
  GO_MODULE_TAG_MAP,
  PACKAGE_TAG_MAP,
  PYTHON_PACKAGE_TAG_MAP,
  infraTags,
  typeAndLang,
  type ProjectContext,
} from "./stack-tags.js";

function readJsonSafe<T>(filePath: string): T | null {
  try {
    return JSON.parse(readFileSync(filePath, "utf-8")) as T;
  } catch {
    return null;
  }
}

function readTextSafe(filePath: string): string | null {
  try {
    return readFileSync(filePath, "utf-8");
  } catch {
    return null;
  }
}

function detectTypeAndLang(cwd: string): { type: string; lang: string; name: string } {
  const pkg = existsSync(join(cwd, "package.json"))
    ? readJsonSafe<Record<string, Record<string, string> | undefined>>(join(cwd, "package.json"))
    : null;
  const deps = new Set([...Object.keys(pkg?.dependencies ?? {}), ...Object.keys(pkg?.devDependencies ?? {})]);
  return { name: basename(cwd), ...typeAndLang((path) => existsSync(join(cwd, path)), deps) };
}

function extractNpmTags(cwd: string): string[] {
  const pkgPath = join(cwd, "package.json");
  const pkg = readJsonSafe<Record<string, Record<string, string> | undefined>>(pkgPath);
  if (!pkg) return [];

  const tags = new Set<string>();
  const allDeps = { ...pkg.dependencies, ...pkg.devDependencies };

  for (const dep of Object.keys(allDeps)) {
    const mapped = PACKAGE_TAG_MAP[dep];
    if (mapped) mapped.forEach((t) => tags.add(t));
  }

  // Check for TypeScript
  if (existsSync(join(cwd, "tsconfig.json")) || allDeps.typescript) {
    tags.add("typescript");
  }

  // Detect package manager
  if (existsSync(join(cwd, "pnpm-lock.yaml")) || existsSync(join(cwd, "pnpm-workspace.yaml"))) {
    tags.add("pnpm");
  }

  return [...tags];
}

function extractGoTags(cwd: string): string[] {
  const goModPath = join(cwd, "go.mod");
  const content = readTextSafe(goModPath);
  if (!content) return ["go"];

  const tags = new Set<string>(["go"]);

  for (const [modulePath, moduleTags] of Object.entries(GO_MODULE_TAG_MAP)) {
    if (content.includes(modulePath)) {
      moduleTags.forEach((t) => tags.add(t));
    }
  }

  return [...tags];
}

function extractPythonTags(cwd: string): string[] {
  const tags = new Set<string>(["python"]);

  // Read requirements.txt
  const reqContent = readTextSafe(join(cwd, "requirements.txt"));
  if (reqContent) {
    for (const line of reqContent.split("\n")) {
      const pkg = line
        .trim()
        .split(/[=<>!~[]/)[0]
        ?.toLowerCase();
      if (pkg) {
        const mapped = PYTHON_PACKAGE_TAG_MAP[pkg];
        if (mapped) mapped.forEach((t) => tags.add(t));
      }
    }
  }

  // Read pyproject.toml (simple scan, not full TOML parse)
  const pyprojectContent = readTextSafe(join(cwd, "pyproject.toml"));
  if (pyprojectContent) {
    for (const [pkgName, pkgTags] of Object.entries(PYTHON_PACKAGE_TAG_MAP)) {
      if (pyprojectContent.includes(`"${pkgName}"`) || pyprojectContent.includes(`'${pkgName}'`)) {
        pkgTags.forEach((t) => tags.add(t));
      }
    }
  }

  return [...tags];
}

function extractPreferences(claudeMdContent: string): string[] {
  const prefs: string[] = [];
  const lines = claudeMdContent.split("\n");

  let inPrefsSection = false;
  for (const line of lines) {
    const lower = line.toLowerCase();
    if (lower.includes("## coding") || lower.includes("## preferences") || lower.includes("## style")) {
      inPrefsSection = true;
      continue;
    }
    if (inPrefsSection && line.startsWith("## ")) {
      inPrefsSection = false;
      continue;
    }
    if (inPrefsSection && line.trim().startsWith("-")) {
      prefs.push(line.trim().replace(/^-\s*/, ""));
    }
  }

  return prefs;
}

function readRuleFiles(cwd: string): string[] {
  const rulesDir = join(cwd, ".claude", "rules");
  if (!existsSync(rulesDir)) return [];

  try {
    return readdirSync(rulesDir)
      .filter((f) => f.endsWith(".md"))
      .sort();
  } catch {
    return [];
  }
}

export function detectProjectContext(cwd: string): ProjectContext {
  const { name, type, lang } = detectTypeAndLang(cwd);

  // Collect tags based on language
  const tagSet = new Set<string>();
  if (lang !== "general" && lang !== "unknown") tagSet.add(lang);

  if (lang === "typescript" || lang === "javascript") {
    extractNpmTags(cwd).forEach((t) => tagSet.add(t));
  }
  if (lang === "go" || type === "Go") {
    extractGoTags(cwd).forEach((t) => tagSet.add(t));
  }
  if (lang === "python" || type === "Python") {
    extractPythonTags(cwd).forEach((t) => tagSet.add(t));
  }
  infraTags((path) => existsSync(join(cwd, path))).forEach((t) => tagSet.add(t));

  // Read CLAUDE.md
  const claudeMdPath = join(cwd, "CLAUDE.md");
  const claudeMdContent = readTextSafe(claudeMdPath);
  const preferences = claudeMdContent ? extractPreferences(claudeMdContent) : [];

  // Read rule files
  const ruleFiles = readRuleFiles(cwd);

  // Get installed skills
  const installedSkills = listInstalledSkills();

  return {
    name,
    type,
    lang,
    tags: [...tagSet],
    preferences,
    ruleFiles,
    claudeMdContent,
    installedSkills,
  };
}
