import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

const text = (path: string): string => readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf-8");
const read = (path: string): unknown => JSON.parse(text(path));

// The marketplace version is the update signal for Claude Code users and the CLI version is the
// npm release; marketplace.json once sat at 3.0.0 while the CLI shipped 4.0.0.
describe("release versions", () => {
  it("marketplace metadata.version equals the CLI package version", () => {
    const manifest = read("../../.claude-plugin/marketplace.json") as { metadata: { version: string } };
    const cli = read("../package.json") as { version: string };

    expect(manifest.metadata.version).toBe(cli.version);
  });

  // Commit 22c4f2e swapped these two fields: cff-version is the schema version, version is the release.
  it("CITATION.cff names the CFF schema 1.2.0 and the CLI package version", () => {
    const citation = parse(text("../../CITATION.cff")) as { "cff-version": string; version: string };
    const cli = read("../package.json") as { version: string };

    expect(citation["cff-version"]).toBe("1.2.0");
    expect(citation.version).toBe(cli.version);
  });
});
