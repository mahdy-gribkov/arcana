# Releasing

## Version types

- **patch** (5.2.x): bug fixes, skill content updates, typo fixes
- **minor** (5.x.0): new skills, new commands, new flags or features
- **major** (x.0.0): removed or renamed skills, commands or flags, and other breaking changes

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

The tests already fail when the README skill count or command names, or any version in step 1, disagree with the
code.

## Steps

1. Bump `cli/package.json` `version` and, to the same value: `.claude-plugin/marketplace.json` `metadata.version`
   and every entry `version`; `.claude-plugin/plugin.json` `version` and the `@sporesec/arcana@X.Y.Z` pin in its
   `mcpServers`; `gemini-extension.json` `version` and its pin; `server.json` `version` and `packages[].version`;
   `mcpb/manifest.json` `version`; `CITATION.cff` `version`. Claude Code uses the entry version as its update signal.
   `cli/src/release.test.ts` fails on any drift.
2. Add the `CHANGELOG.md` entry and set `CITATION.cff` `date-released`. The release date is the day the tag is
   pushed.
3. `pnpm run ci` in `cli/`.
4. Commit `chore: release vX.Y.Z`, push it to `master` and wait until every CI job on that commit is green. Never tag
   a commit that is red or not on `master`.
5. Tag `vX.Y.Z` on that commit and push the tag. `.github/workflows/publish.yml` checks that the tag is on `master`
   and matches the package version, runs `pnpm audit --prod` and the gates again, publishes with
   `npm publish --provenance`, then creates the GitHub Release from the CHANGELOG section. That section must start
   with `## X.Y.Z (YYYY-MM-DD)`; the job fails when it finds none.

The CLI installs official skills from the `vX.Y.Z` tag of its own version (`ARCANA_SKILLS_REF` overrides it), so the
tag must exist before the package does. Publishing from the tag keeps that order; never delete or move a release tag.

## Publishing

npm releases come only from the publish workflow, authenticated by npm trusted publishing (OIDC): the package
trusts `mahdy-gribkov/arcana`, workflow `publish.yml`, and no npm token exists in the repository. A local
`npm publish` skips the gates and the provenance attestation.

`prepack` (`cli/scripts/prepack.mjs`) copies `README.md`, `LICENSE` and `NOTICE` from the repository root into
`cli/`, and `skills/` without `evals/` into `cli/skills/`, which `arcana mcp` serves; the copies are git-ignored.

## After a release

```bash
npm view @sporesec/arcana version                 # the new version
npm view @sporesec/arcana dist.attestations       # a provenance predicate (slsa.dev/provenance/v1)
npm install -g @sporesec/arcana && arcana --version
npm audit signatures                              # run in a project that depends on the package
```

Then check that the GitHub Release is marked Latest and the README renders on npmjs.com.
