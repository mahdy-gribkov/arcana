import { describe, it, expect, beforeAll } from "vitest";
import { fileURLToPath } from "node:url";
import { loadCatalog, type Catalog } from "./catalog.js";
import { contextFromInputs, recommendSkills } from "./recommend.js";
import { searchCatalog } from "./tools.js";

const REPO_SKILLS = fileURLToPath(new URL("../../../skills", import.meta.url));

let catalog: Catalog;
beforeAll(async () => {
  catalog = await loadCatalog(REPO_SKILLS);
});

describe("contextFromInputs", () => {
  const known = new Set(["go", "docker", "security"]);

  it("reads markers from basenames and folder prefixes, never from disk", () => {
    const ctx = contextFromInputs(
      {
        files: ["./apps/web/next.config.mjs", "tsconfig.json", "pnpm-lock.yaml", "package.json", "Dockerfile"],
        budgetTokens: 1000,
      },
      known,
    );
    expect(ctx.tags).toEqual(expect.arrayContaining(["typescript", "pnpm", "docker"]));
    expect(ctx.type).toBe("Next.js");
    expect(ctx.claudeMdContent).toBeNull();
  });

  it("keeps only task words that some skill carries as a tag, and uses the task as the preference", () => {
    const ctx = contextFromInputs({ task: "Harden the Go service security; ship it", budgetTokens: 1000 }, known);
    expect(ctx.tags).toEqual(expect.arrayContaining(["go", "security"]));
    expect(ctx.tags).not.toContain("ship");
    expect(ctx.preferences).toEqual(["Harden the Go service security; ship it"]);
  });

  it("calls a project TypeScript only on evidence: a tsconfig.json or a .ts file, never package.json alone", () => {
    const js = contextFromInputs(
      { files: ["package.json", "next.config.mjs", "src/app.js"], budgetTokens: 1000 },
      known,
    );
    expect([js.type, js.lang]).toEqual(["Next.js", "javascript"]);
    expect(js.tags).toEqual(expect.arrayContaining(["next", "nextjs", "react"]));
    expect(js.tags).not.toContain("typescript");
    const ts = contextFromInputs({ files: ["package.json", "src/app.tsx"], budgetTokens: 1000 }, known);
    expect([ts.lang, ts.tags.includes("typescript")]).toEqual(["typescript", true]);
  });

  it("maps stack package names to tags", () => {
    const ctx = contextFromInputs({ stack: ["fastapi==0.115", "github.com/gin-gonic/gin"], budgetTokens: 1000 }, known);
    expect(ctx.tags).toEqual(expect.arrayContaining(["fastapi", "gin"]));
  });
});

describe("recommendSkills", () => {
  const input = { task: "fix a Go race", files: ["go.mod", "Dockerfile"], budgetTokens: 15000 };

  it("stays inside the budget and is deterministic", () => {
    const first = recommendSkills(catalog, input);
    expect(first.totalTokens).toBeLessThanOrEqual(15000);
    expect(first.selected.map((s) => s.name)).toEqual(["go-dev", "docker-kubernetes"]);
    const tight = recommendSkills(catalog, { ...input, budgetTokens: 6000 });
    expect(tight.totalTokens).toBeLessThanOrEqual(6000);
    expect(tight.skipped.find((s) => s.name === "go-dev")?.reason).toMatch(/^Over budget/);
    expect(recommendSkills(catalog, input)).toEqual(first);
  });

  it("does not pick TypeScript skills for a JavaScript project", () => {
    const rec = recommendSkills(catalog, {
      files: ["package.json", "index.js"],
      stack: ["express"],
      budgetTokens: 30000,
    });
    expect(rec.selected.map((s) => s.name)).not.toContain("ts-dev");
    expect(rec.selected.map((s) => s.name)).not.toContain("llm-integration");
  });

  // PACKAGE_TAG_MAP turns tailwindcss into the tag "tailwind", which no skill carried, so a Tailwind project,
  // stack or task never reached tailwind-css by tag.
  it("reaches tailwind-css by tag from the tailwindcss package, the bare word and the task", () => {
    for (const ask of [
      { stack: ["tailwindcss@4.1"] },
      { stack: ["tailwind"] },
      { task: "restyle the tailwind theme" },
    ]) {
      const rec = recommendSkills(catalog, { ...ask, budgetTokens: 30000 });
      const pick = rec.selected.find((s) => s.name === "tailwind-css");
      expect(pick?.reasons, JSON.stringify(ask)).toContain("Tags: tailwind");
    }
  });

  it("never selects an excluded skill and names unknown exclusions", () => {
    const rec = recommendSkills(catalog, { ...input, exclude: ["go-dev", "no-such"] });
    expect(rec.selected.map((s) => s.name)).not.toContain("go-dev");
    expect(rec.skipped).toEqual(
      expect.arrayContaining([
        { name: "go-dev", reason: "Excluded by request" },
        { name: "no-such", reason: "Unknown skill" },
      ]),
    );
  });
});

describe("searchCatalog", () => {
  it("ranks an exact name first and weights name over tag over description", () => {
    const results = searchCatalog(catalog, "go-dev", 5);
    expect(results[0]).toMatchObject({ name: "go-dev", matched: ["go-dev"] });
    expect(results[0]!.score).toBeGreaterThanOrEqual(13);
  });

  it("drops one-letter words, honours the limit and breaks ties by name", () => {
    expect(searchCatalog(catalog, "a", 5)).toEqual([]);
    const results = searchCatalog(catalog, "review", 3);
    expect(results).toHaveLength(3);
    const sorted = [...results].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
    expect(results).toEqual(sorted);
  });
});
