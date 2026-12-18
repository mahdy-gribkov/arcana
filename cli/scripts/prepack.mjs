// Copies what the npm tarball ships from the repository root into cli/: README.md, LICENSE, NOTICE and
// the skills the MCP server serves. The root files are the source; the copies are git-ignored.
// Evals are authoring tests, not agent content, so they stay out of the tarball.
import { copyFileSync, cpSync, rmSync } from "node:fs";
import { basename } from "node:path";

const SKIPPED = new Set(["evals", "__pycache__", ".DS_Store"]);

for (const file of ["README.md", "LICENSE", "NOTICE"]) copyFileSync(`../${file}`, file);
rmSync("skills", { recursive: true, force: true });
cpSync("../skills", "skills", {
  recursive: true,
  verbatimSymlinks: true,
  filter: (src) => !SKIPPED.has(basename(src)) && !src.endsWith(".pyc"),
});
