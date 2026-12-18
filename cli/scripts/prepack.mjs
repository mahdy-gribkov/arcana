// Copies what the npm tarball ships from the repository root into cli/: README.md, LICENSE, NOTICE and
// the skills the MCP server serves. The root files are the source; the copies are git-ignored and
// `postpack` (this script with --clean) removes them, so a checkout keeps serving the repo's skills/.
// Runs after the build, so it filters with the same isBundled the MCP catalog uses.
import { copyFileSync, cpSync, rmSync } from "node:fs";
import { basename } from "node:path";
import { isBundled } from "../dist/utils/bundle.js";

const COPIES = ["README.md", "LICENSE", "NOTICE"];

for (const path of [...COPIES, "skills"]) rmSync(path, { recursive: true, force: true });
if (!process.argv.includes("--clean")) {
  for (const file of COPIES) copyFileSync(`../${file}`, file);
  cpSync("../skills", "skills", { recursive: true, verbatimSymlinks: true, filter: (src) => isBundled(basename(src)) });
}
