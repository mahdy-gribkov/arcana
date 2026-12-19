import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

const text = (path: string): string => readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf-8");
const read = (path: string): unknown => JSON.parse(text(path));
const cli = read("../package.json") as {
  name: string;
  version: string;
  mcpName: string;
  engines: { node: string };
  author: { name: string; email: string; url: string };
};

/** The npx argument every client config pins: the exact package version, then the subcommand. */
const NPX_ARGS = ["-y", `${cli.name}@${cli.version}`, "mcp"];

// The marketplace version is the update signal for Claude Code users and the CLI version is the
// npm release; marketplace.json once sat at 3.0.0 while the CLI shipped 4.0.0. Every manifest below
// repeats the version, so each one is checked against cli/package.json.
describe("release versions", () => {
  it("marketplace metadata.version and every entry version equal the CLI package version", () => {
    const manifest = read("../../.claude-plugin/marketplace.json") as {
      metadata: { version: string };
      plugins: { version: string }[];
    };
    expect(manifest.metadata.version).toBe(cli.version);
    expect(manifest.plugins.map((p) => p.version)).toEqual(manifest.plugins.map(() => cli.version));
  });

  it("plugin.json and gemini-extension.json carry the version and pin npx to it", () => {
    for (const path of ["../../.claude-plugin/plugin.json", "../../gemini-extension.json"]) {
      const manifest = read(path) as { version: string; mcpServers: { arcana: { command: string; args: string[] } } };
      expect(manifest.version, path).toBe(cli.version);
      expect(manifest.mcpServers.arcana, path).toEqual({ command: "npx", args: NPX_ARGS });
    }
  });

  it("server.json names the npm package, its version and the mcpName", () => {
    const server = read("../../server.json") as {
      name: string;
      version: string;
      packages: { identifier: string; version: string }[];
    };
    expect(server.name).toBe(cli.mcpName);
    expect(server.version).toBe(cli.version);
    expect(server.packages).toEqual([expect.objectContaining({ identifier: cli.name, version: cli.version })]);
  });

  it("the MCP bundle manifest carries the version and the engines.node range", () => {
    const mcpb = read("../../mcpb/manifest.json") as { version: string; compatibility: { runtimes: { node: string } } };
    expect(mcpb.version).toBe(cli.version);
    expect(mcpb.compatibility.runtimes.node).toBe(cli.engines.node);
  });

  // scripts/build-mcpb.sh unpacks the npm tarball into server/, so the entry is server/ plus the bin path
  // (the manifest once named server/index.js, which nothing builds).
  it("the MCP bundle starts the packed bin and ships a 512x512 PNG icon", () => {
    const mcpb = read("../../mcpb/manifest.json") as {
      icon: string;
      server: { entry_point: string; mcp_config: { args: string[] } };
    };
    const bin = (read("../package.json") as { bin: { arcana: string } }).bin.arcana.replace(/^\.\//, "");
    expect(mcpb.server.entry_point).toBe(`server/${bin}`);
    expect(mcpb.server.mcp_config.args).toEqual([`\${__dirname}/server/${bin}`, "mcp"]);
    expect(text("../../scripts/build-mcpb.sh")).toContain('"$REPO_ROOT/mcpb/icon.png"');
    const png = readFileSync(fileURLToPath(new URL(`../../mcpb/${mcpb.icon}`, import.meta.url)));
    expect(png.subarray(1, 4).toString("ascii")).toBe("PNG");
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([512, 512]);
  });

  // Commit 22c4f2e swapped these two fields: cff-version is the schema version, version is the release.
  it("CITATION.cff names the CFF schema 1.2.0 and the CLI package version", () => {
    const citation = parse(text("../../CITATION.cff")) as { "cff-version": string; version: string };
    expect(citation["cff-version"]).toBe("1.2.0");
    expect(citation.version).toBe(cli.version);
  });

  // The README's per-client setup lines all pin the package; a release that bumps package.json but not
  // the README would install the previous server for every reader.
  it("README pins every client to this version, in the Cursor deeplink too, and states engines.node", () => {
    const readme = text("../../README.md");
    const pins = [...readme.matchAll(/@sporesec\/arcana@([^\s"'`]+)/g)].map((m) => m[1]);
    expect(pins.length).toBeGreaterThanOrEqual(8);
    expect(pins.filter((v) => v !== cli.version)).toEqual([]);
    const npxConfig = { command: "npx", args: NPX_ARGS };
    const config = /cursor-deeplink\/mcp\/install\?name=arcana&config=([A-Za-z0-9+/=]+)/.exec(readme)?.[1];
    expect(JSON.parse(Buffer.from(config ?? "", "base64").toString("utf-8"))).toEqual(npxConfig);
    expect(readme).toContain(`code --add-mcp '${JSON.stringify({ name: "arcana", type: "stdio", ...npxConfig })}'`);
    expect([...readme.matchAll(/--ref (v\S+)/g)].map((m) => m[1])).toEqual([`v${cli.version}`]);
    expect(readme).toContain(`\`${cli.engines.node}\``);
  });

  // Only the publish job may mint the npm OIDC token, and it runs no third-party code: it verifies the
  // gates job's tarball by sha256 and publishes that file.
  it("publish.yml holds id-token: write only in a job that installs and runs nothing", () => {
    type Step = { uses?: string; run?: string };
    type Job = { needs?: string; permissions?: Record<string, string>; steps: Step[] };
    const { jobs } = parse(text("../../.github/workflows/publish.yml")) as { jobs: Record<string, Job> };
    const minters = Object.entries(jobs).filter(([, j]) => j.permissions?.["id-token"] === "write");
    expect(minters.map(([name]) => name)).toEqual(["publish"]);
    const publish = jobs.publish!;
    expect(publish.needs).toBe("gates");
    expect(publish.permissions).toEqual({ "id-token": "write" });
    const uses = publish.steps.flatMap((s) => (s.uses ? [s.uses.split("@")[0]] : []));
    expect(uses).toEqual(["step-security/harden-runner", "actions/setup-node", "actions/download-artifact"]);
    const runs = publish.steps.flatMap((s) => (s.run ? [s.run] : []));
    expect(runs).toEqual([
      expect.stringContaining("sha256sum --check --strict"),
      "npm --version",
      'npm publish "$RUNNER_TEMP/pkg/$TARBALL" --provenance --access public --ignore-scripts',
    ]);
    const gates = jobs.gates!.steps.flatMap((s) => (s.run ? [s.run] : []));
    expect(gates).toContainEqual(expect.stringContaining("pip install --require-hashes"));
    expect(gates).toContainEqual(expect.stringContaining("pnpm pack"));
  });

  // publish.yml attaches scripts/build-mcpb.sh's arcana-<version>.mcpb to the release of tag v<version>.
  it("README links the Claude Desktop bundle of this release", () => {
    const readme = text("../../README.md");
    const links = [...readme.matchAll(/releases\/download\/(v[^/\s]+)\/(arcana-[^\s)]+\.mcpb)/g)].map(
      (m) => `${m[1]}/${m[2]}`,
    );
    expect(links).toEqual([`v${cli.version}/arcana-${cli.version}.mcpb`]);
    expect(readme).toContain(`[arcana-${cli.version}.mcpb]`);
  });

  // `arcana info` shows author.name for official skills, and the plugin directory and Claude Desktop show
  // the manifests' author: one name everywhere.
  it("every manifest names the package.json author", () => {
    const plugin = read("../../.claude-plugin/plugin.json") as { author: typeof cli.author };
    const market = read("../../.claude-plugin/marketplace.json") as {
      owner: { name: string; email: string };
      plugins: { author: { name: string; url: string } }[];
    };
    const mcpb = read("../../mcpb/manifest.json") as { author: typeof cli.author };
    expect(plugin.author).toEqual(cli.author);
    expect(mcpb.author).toEqual(cli.author);
    expect(market.owner).toMatchObject({ name: cli.author.name, email: cli.author.email });
    expect(market.plugins.map((p) => p.author)).toEqual([{ name: cli.author.name, url: cli.author.url }]);
  });
});
