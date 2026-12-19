# Releasing

## Version types

- **patch** (6.0.x): bug fixes, skill content updates, typo fixes
- **minor** (6.x.0): new skills, MCP tools, commands, flags or features
- **major** (x.0.0): removed or renamed skills, MCP tools, commands or flags, a higher Node floor, and other breaking
  changes

## Gates

Run the full gate set from `cli/`; it is the set CI and the publish workflow run. The skill script tests need the
Python packages in `skills/*/scripts/requirements.txt` (Pillow for design-doc) in a project-local `.venv`
(git-ignored), never in the system Python. CI uses Python 3.13:

```bash
python3.13 -m venv ../.venv   # or: uv venv --seed --python 3.13 ../.venv
for req in ../skills/*/scripts/requirements.txt; do ../.venv/bin/python -m pip install -r "$req"; done
source ../.venv/bin/activate  # check-skills.sh runs the python3 on PATH
pnpm install --frozen-lockfile
pnpm run ci
npm pack --dry-run            # the tarball lists dist, skills, README.md, LICENSE and NOTICE
```

The tests already fail when the README skill count, command names or MCP tool table, or any version or pin in step 1,
disagree with the code.

## Steps

1. Bump `cli/package.json` `version` and, to the same value: `.claude-plugin/marketplace.json` `metadata.version`
   and every entry `version`; `.claude-plugin/plugin.json` `version` and the `@sporesec/arcana@X.Y.Z` pin in its
   `mcpServers`; `gemini-extension.json` `version` and its pin; `server.json` `version` and `packages[].version`;
   `mcpb/manifest.json` `version`; `CITATION.cff` `version`; every `@sporesec/arcana@X.Y.Z` and the
   `--ref vX.Y.Z` in `README.md`, and the Cursor deeplink's `config`, which is
   `node -e 'console.log(Buffer.from(JSON.stringify({command:"npx",args:["-y","@sporesec/arcana@X.Y.Z","mcp"]})).toString("base64"))'`.
   Claude Code uses the plugin version as its update signal. `cli/src/release.test.ts` fails on any drift, and on an
   `mcpb/manifest.json` Node range or author that differs from `cli/package.json`.
2. Add the `CHANGELOG.md` entry and set `CITATION.cff` `date-released`. The release date is the day the tag is
   pushed.
3. `pnpm run ci` in `cli/`.
4. Commit `chore: release vX.Y.Z`, push it to `master` and wait until every CI job on that commit is green. Never tag
   a commit that is red or not on `master`.
5. Tag `vX.Y.Z` on that commit and push the tag. `.github/workflows/publish.yml` checks that the tag is on `master`
   and matches the package version, runs `pnpm audit --prod` and the gates again and packs the tarball (job
   `gates`, no OIDC). Job `publish`, the only one with `id-token: write`, checks that tarball's sha256 and runs
   `npm publish <tarball> --provenance --ignore-scripts`, with no checkout or install. Then the GitHub Release is
   created from the CHANGELOG section. That section must start with `## X.Y.Z (YYYY-MM-DD)`; the job fails when it
   finds none. The same job runs `scripts/build-mcpb.sh` on the
   tarball npm now serves and attaches `arcana-X.Y.Z.mcpb`, the Claude Desktop bundle the README links, to the
   release.

The skills ship inside the npm package, and the Claude Code plugin and the Gemini extension read the repository at
the tag, so never delete or move a release tag.

## Publishing

npm releases come only from the publish workflow, authenticated by npm trusted publishing (OIDC): the package
trusts `mahdy-gribkov/arcana`, workflow `publish.yml`, and no npm token exists in the repository. A local
`npm publish` skips the gates and the provenance attestation.

`prepack` builds, then `cli/scripts/prepack.mjs` copies `README.md`, `LICENSE` and `NOTICE` from the repository root
into `cli/`, and `skills/` into `cli/skills/`, which `arcana mcp` serves. It leaves out what `isBundled`
(`cli/src/utils/bundle.ts`) leaves out: `evals/`, dot files, `__pycache__` and `.pyc`. The copies are git-ignored, and
`postpack` removes them so a checkout serves the repository's `skills/`.

## After a release

```bash
npm view @sporesec/arcana version                 # the new version
npm view @sporesec/arcana dist.attestations       # a provenance predicate (slsa.dev/provenance/v1)
npm install -g @sporesec/arcana && arcana --version
npm audit signatures                              # run in a project that depends on the package
```

Then check that the GitHub Release is marked Latest and the README renders on npmjs.com. The workflow does not publish
`server.json` to the MCP Registry; that is a separate step. The `.mcpb` is unsigned. After a major release, mark the
previous major deprecated so installs warn, for example
`npm deprecate @sporesec/arcana@"<6.0.0" "Unsupported. Use @sporesec/arcana@6"`.
