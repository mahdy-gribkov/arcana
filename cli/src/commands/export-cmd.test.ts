import { readFileSync } from "node:fs";
import { Ajv } from "ajv";
import { describe, it, expect, vi, beforeEach, afterEach, type MockInstance } from "vitest";
import { parseJson } from "../testing/json.js";
import pkg from "../../package.json" with { type: "json" };

// The official SPDX 2.3 JSON schema, vendored unmodified from
// https://raw.githubusercontent.com/spdx/spdx-spec/v2.3/schemas/spdx-schema.json
// (SHA-256 239208b7ac287b3cf5d9a9af23f9d69863971102a5e1587a27a398b43490b89b; spdx-spec is CC-BY-3.0, see NOTICE).
// Read before any test mocks node:fs.
const spdxSchema = parseJson(readFileSync(new URL("../../test/spdx-2.3.schema.json", import.meta.url), "utf-8"));
const validateSpdx = new Ajv({ allErrors: true }).compile(spdxSchema);

const SPDX_ID = /^SPDXRef-[A-Za-z0-9.-]+$/;
const SHA256 = "a".repeat(64);

describe("exportCommand", () => {
  let consoleLogSpy: MockInstance;

  beforeEach(() => {
    vi.resetModules();
    vi.restoreAllMocks();

    consoleLogSpy = vi.spyOn(console, "log").mockImplementation(() => {});
  });

  afterEach(() => {
    consoleLogSpy.mockRestore();
    vi.resetModules();
    vi.restoreAllMocks();
  });

  it("exports manifest JSON for installed skills", async () => {
    vi.doMock("../utils/fs.js", () => ({
      getInstallDir: vi.fn(() => "/fake/skills"),
      readSkillMeta: vi.fn((name: string) => {
        if (name === "skill-a") return { version: "1.0.0", source: "arcana", description: "A skill" };
        if (name === "skill-b") return { version: "2.0.0", source: "custom", description: "B skill" };
        return null;
      }),
    }));
    vi.doMock("../utils/integrity.js", () => ({
      readLockfile: vi.fn(() => []),
    }));
    vi.doMock("node:fs", () => ({
      readdirSync: vi.fn(() => ["skill-a", "skill-b"]),
      statSync: vi.fn(() => ({ isDirectory: () => true })),
    }));

    const { exportCommand } = await import("./export-cmd.js");
    exportCommand({});

    const output = consoleLogSpy.mock.calls[0]?.[0] as string;
    const parsed = parseJson(output);
    expect(parsed).toHaveProperty("exportedAt");
    expect(parsed).toHaveProperty("skillCount", 2);
    expect(parsed.skills).toHaveLength(2);
    expect(parsed.skills[0].name).toBe("skill-a");
    expect(parsed.skills[0].version).toBe("1.0.0");
    expect(parsed.skills[1].name).toBe("skill-b");
    expect(parsed.skills[1].source).toBe("custom");
  });

  it("outputs empty message when no skills installed", async () => {
    vi.doMock("../utils/fs.js", () => ({
      getInstallDir: vi.fn(() => "/fake/skills"),
      readSkillMeta: vi.fn(() => null),
    }));
    vi.doMock("../utils/integrity.js", () => ({
      readLockfile: vi.fn(() => []),
    }));
    vi.doMock("node:fs", () => ({
      readdirSync: vi.fn(() => {
        throw new Error("ENOENT");
      }),
      statSync: vi.fn(),
    }));

    const { exportCommand } = await import("./export-cmd.js");
    exportCommand({});

    const output = consoleLogSpy.mock.calls[0]?.[0] as string;
    const parsed = parseJson(output);
    expect(parsed).toHaveProperty("skills");
    expect(parsed.skills).toHaveLength(0);
    expect(parsed).toHaveProperty("message", "No skills installed");
  });

  async function runSbom(
    skills: Record<string, { version: string; source: string } | null>,
    lock: Array<{ skill: string; version: string; hash: string; source: string }>,
  ) {
    vi.doMock("../utils/fs.js", () => ({
      getInstallDir: vi.fn(() => "/fake/skills"),
      readSkillMeta: vi.fn((name: string) => (skills[name] ? { ...skills[name], description: "" } : null)),
    }));
    vi.doMock("../utils/integrity.js", () => ({
      readLockfile: vi.fn(() => lock.map((e) => ({ ...e, installedAt: "2026-01-01T00:00:00Z" }))),
    }));
    vi.doMock("node:fs", () => ({
      readdirSync: vi.fn(() => Object.keys(skills)),
      statSync: vi.fn(() => ({ isDirectory: () => true })),
    }));

    const { exportCommand } = await import("./export-cmd.js");
    exportCommand({ sbom: true });
    return parseJson(consoleLogSpy.mock.calls[0]?.[0]);
  }

  it("--sbom output validates against the SPDX 2.3 JSON schema", async () => {
    const doc = await runSbom(
      {
        "my-skill": { version: "1.0.0", source: "arcana" },
        "third-party": { version: "0.2.0", source: "someone/their-skills" },
        "old-skill": null,
        "Bad;Name": null,
        "local-only": { version: "1.0.0", source: "local" },
      },
      [
        { skill: "my-skill", version: "1.0.0", hash: SHA256, source: "arcana" },
        { skill: "old-skill", version: "3.0.0", hash: "unknown", source: "anthropics" },
      ],
    );

    expect(validateSpdx(doc), JSON.stringify(validateSpdx.errors, null, 2)).toBe(true);

    // Mandatory in the specification although the schema leaves them optional.
    expect(doc.spdxVersion).toBe("SPDX-2.3");
    expect(doc.dataLicense).toBe("CC0-1.0");
    expect(doc.SPDXID).toBe("SPDXRef-DOCUMENT");
    expect(doc.documentNamespace).toMatch(
      /^https:\/\/github\.com\/mahdy-gribkov\/arcana\/sbom\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
    expect(doc.creationInfo.created).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
    expect(doc.creationInfo.creators).toEqual([`Tool: arcana-${pkg.version}`]);

    // Element ids: SPDX syntax, unique, and the document describes every package.
    const ids: string[] = doc.packages.map((p: { SPDXID: string }) => p.SPDXID);
    for (const id of ids) expect(id).toMatch(SPDX_ID);
    expect(new Set([doc.SPDXID, ...ids]).size).toBe(ids.length + 1);
    expect(doc.relationships).toEqual(
      ids.map((id) => ({ spdxElementId: "SPDXRef-DOCUMENT", relationshipType: "DESCRIBES", relatedSpdxElement: id })),
    );

    // A folder whose name is not a valid skill name is not listed.
    expect(doc.packages.map((p: { name: string }) => p.name)).toEqual([
      "local-only",
      "my-skill",
      "old-skill",
      "third-party",
    ]);
    const [local, official, renamed, slug] = doc.packages;
    expect(official).toMatchObject({
      name: "my-skill",
      versionInfo: "1.0.0",
      supplier: "Organization: SporeSec",
      downloadLocation: "git+https://github.com/mahdy-gribkov/arcana.git#skills/my-skill",
      licenseDeclared: "Apache-2.0",
      checksums: [{ algorithm: "SHA256", checksumValue: SHA256 }],
    });
    expect(slug).toMatchObject({
      downloadLocation: "git+https://github.com/someone/their-skills.git#skills/third-party",
      licenseDeclared: "NOASSERTION",
    });
    // No meta: the lockfile supplies version and source; a non-SHA-256 hash is left out.
    expect(renamed).toMatchObject({
      SPDXID: "SPDXRef-Package-old-skill",
      versionInfo: "3.0.0",
      downloadLocation: "git+https://github.com/anthropics/skills.git#skills/old-skill",
    });
    expect(renamed).not.toHaveProperty("checksums");
    expect(local).toMatchObject({ downloadLocation: "NOASSERTION" });
  });

  it("the vendored schema rejects the pre-5.1.0 SPDX-lite shape", () => {
    const old = {
      spdxVersion: "SPDX-2.3",
      dataLicense: "CC0-1.0",
      name: "arcana-skills-sbom",
      documentNamespace: "https://github.com/mahdy-gribkov/arcana/sbom/x",
      createdAt: "2026-01-01T00:00:00.000Z",
      packages: [{ name: "my-skill", version: "1.0.0", source: "arcana", hash: SHA256 }],
    };
    expect(validateSpdx(old)).toBe(false);
  });

  it("defaults to JSON manifest format", async () => {
    vi.doMock("../utils/fs.js", () => ({
      getInstallDir: vi.fn(() => "/fake/skills"),
      readSkillMeta: vi.fn(() => ({
        version: "1.0.0",
        source: "arcana",
        description: "Test",
      })),
    }));
    vi.doMock("../utils/integrity.js", () => ({
      readLockfile: vi.fn(() => []),
    }));
    vi.doMock("node:fs", () => ({
      readdirSync: vi.fn(() => ["test-skill"]),
      statSync: vi.fn(() => ({ isDirectory: () => true })),
    }));

    const { exportCommand } = await import("./export-cmd.js");
    exportCommand({ json: true });

    const output = consoleLogSpy.mock.calls[0]?.[0] as string;
    const parsed = parseJson(output);
    // Default is manifest format with exportedAt, skillCount, skills
    expect(parsed).toHaveProperty("exportedAt");
    expect(parsed).toHaveProperty("skillCount", 1);
    expect(parsed).toHaveProperty("skills");
    expect(Array.isArray(parsed.skills)).toBe(true);
  });
});
