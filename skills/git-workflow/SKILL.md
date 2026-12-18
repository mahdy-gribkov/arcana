---
name: git-workflow
description: "Git practice for day-to-day work: Conventional Commits and commit message linting, small focused commits, merge versus rebase, resolving conflicts, recovering lost work with the reflog, worktrees for parallel branches, SSH commit signing, sparse checkout and partial clone for large monorepos, git hooks with Husky or Lefthook, and branching models. Use when writing a commit message, choosing between merge and rebase, fixing a bad rebase or a commit on the wrong branch, setting up hooks or signing, working on two branches at once, or cloning a huge repository. Not for CI workflow files (ci-cd-pipelines), pull request review content (ts-dev, go-dev) or GitHub repository settings beyond branch protection."
metadata:
  tags: git
---

# Git workflow

Follow the repository's conventions first: read `CONTRIBUTING.md`, the commit history (`git log --oneline -20`) and any hook or
commitlint config. The defaults below apply where the project says nothing.

## Rules

1. **One logical change per commit**, with the tests and docs it needs, so it can be reviewed, reverted and bisected alone.
2. **Conventional Commits**: `type(scope): imperative summary`, at most about 72 characters, with a body that says why.
3. **Never rewrite shared history.** Rebase only commits nobody else has pulled; after a rebase, push with
   `--force-with-lease --force-if-includes` (the second flag refuses when a background fetch moved the remote ref past what you have
   integrated), never `--force`, and never to `main`.
4. **Stage explicit paths** (`git add src/auth.ts`) and read `git diff --cached` before committing; avoid `git add -A` in a dirty tree.
5. **Secrets never enter history.** A secret scan runs before commit; a leaked secret is rotated first, then removed.
6. **Use worktrees, not stash juggling,** to work on two branches at once.

## Commit messages

BAD: no type, no reason, several changes in one commit.

```bash
git commit -am "fixes"
```

GOOD: one change, typed and scoped, with the reason in the body.

```bash
git add src/api/users.ts src/api/users.test.ts
git commit -m "fix(api): return 404 for users outside the caller's tenant" \
  -m "The lookup used only the id, so any signed-in user could read another tenant's profile."
```

Types: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`. A breaking change adds `!`
(`feat(api)!: remove v1 endpoints`) or a `BREAKING CHANGE:` footer.

## Merge or rebase

| Situation | Do |
| --- | --- |
| Your own branch, not pulled by anyone, behind `main` | `git fetch origin && git rebase origin/main`, then `git push --force-with-lease --force-if-includes` |
| A branch others also push to | `git merge origin/main` (or agree on a rebase first) |
| Landing a pull request | the repository's chosen method (squash, rebase or merge commit), the same every time |
| Cleaning up your commits before review | `git rebase -i origin/main` (in a terminal; squash fixups, reword messages) |

After resolving conflicts in a rebase, run the tests before `git rebase --continue`; a clean merge is not a working one.

## Workflow

1. Start from an up-to-date base: `git fetch origin && git switch -c feat/short-name origin/main`.
2. Commit in small steps with Conventional Commit messages; let the hooks run.
3. Before opening the pull request, rebase on `origin/main` (if the branch is yours alone), run the tests, and push.
4. Keep the branch short-lived; merge or close it within days, and delete it after merge.
5. When something goes wrong, stop and read `git status` and `git reflog` before running another command.

## Which reference

| Task | Read |
| --- | --- |
| Commit conventions, commitlint, Husky v9 and Lefthook hooks, secret scanning before commit | `references/commits-and-hooks.md` |
| Conflicts, reflog recovery, wrong-branch commits, undoing, removing a leaked file, worktrees, signing, sparse checkout | `references/everyday-recipes.md` |
| Trunk-based development, GitHub Flow and Git Flow, and when each fits | `references/branching-models.md` |
