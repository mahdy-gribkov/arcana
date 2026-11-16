# Everyday git recipes

## Contents
- Resolving conflicts
- Undoing things
- Recovering lost commits with the reflog
- Committed to the wrong branch
- Removing a leaked secret or a large file from history
- Worktrees
- SSH commit signing
- Large repositories: partial clone and sparse checkout

## Resolving conflicts

```bash
git status                                   # lists the conflicted files
git diff --name-only --diff-filter=U         # the same, as a plain list
# edit each file, remove the markers, keep the intended result of both sides
git add path/to/resolved-file
git rebase --continue                        # or: git merge --continue
```

- In a rebase, "ours" is the branch you are rebasing onto and "theirs" is your commit being replayed; in a merge it is the other way
  round. Check before using `git checkout --ours` or `--theirs`.
- Do not hand-merge lockfiles: take one side, then regenerate (`npm install`, `pnpm install`, `uv lock`, `go mod tidy`) and commit the
  result.
- `git rerere` (`git config --global rerere.enabled true`) remembers resolutions for conflicts that repeat during long rebases.
- `git rebase --abort` or `git merge --abort` returns to the state before you started.

## Undoing things

| Goal | Command |
| --- | --- |
| Unstage a file, keep the change | `git restore --staged path` |
| Discard uncommitted changes in a file | `git restore path` (gone for good) |
| Undo the last commit, keep its changes staged | `git reset --soft HEAD~1` |
| Undo the last commit, keep its changes unstaged | `git reset HEAD~1` |
| Change the last commit's message or add a forgotten file (not pushed) | `git commit --amend` |
| Undo a pushed commit | `git revert <sha>` (a new commit; history stays intact) |

`git reset --hard` discards work; prefer the reflog-safe options above, and never run it on a branch with uncommitted changes you need.

## Recovering lost commits with the reflog

```bash
git reflog                       # every position HEAD has had, newest first
# a1b2c3d HEAD@{0}: rebase (finish): returning to refs/heads/feat/x
# 9f8e7d6 HEAD@{5}: commit: add avatar upload
git branch rescue 9f8e7d6        # put a branch on the lost commit, then inspect it
```

The reflog is local and expires (90 days by default for reachable entries), so recover soon.

## Committed to the wrong branch

```bash
# The commit is on main but belongs on a new branch (not pushed yet)
git switch -c feat/the-right-branch      # the new branch keeps the commit
git switch main
git reset --hard origin/main             # main back to the remote state
```

If the right branch already exists: `git switch right-branch && git cherry-pick <sha>`, then remove the commit from the wrong branch
with `git reset` (not pushed) or `git revert` (pushed).

## Removing a leaked secret or a large file from history

1. **Rotate or revoke the secret first.** Anyone who fetched the history has it; rewriting does not un-leak it.
2. Rewrite with git-filter-repo: `git filter-repo --path config/secrets.env --invert-paths` (or `--replace-text` for a value).
3. Coordinate a force push with everyone who has clones, and ask the host to purge cached views if needed.

## Worktrees

```bash
git worktree add ../repo-hotfix -b hotfix/login origin/release-2.4    # a second checkout on its own branch
cd ../repo-hotfix && npm install && npm test
git worktree list
git worktree remove ../repo-hotfix                                     # after the branch is merged or pushed
```

Each worktree has its own working directory and index but shares the object store, so it is cheap. A branch can be checked out in one
worktree at a time. To review a pull request without touching your work: `git fetch origin pull/123/head:pr-123` (GitHub), then
`git worktree add ../repo-pr-123 pr-123`.

## SSH commit signing

```bash
ssh-keygen -t ed25519 -C "you@example.com" -f ~/.ssh/git_signing
git config --global gpg.format ssh
git config --global user.signingkey ~/.ssh/git_signing.pub
git config --global commit.gpgsign true
git config --global tag.gpgsign true

# Let git verify signatures locally: one line per signer, "email key-type key"
echo "you@example.com $(cat ~/.ssh/git_signing.pub)" >> ~/.ssh/allowed_signers
git config --global gpg.ssh.allowedSignersFile ~/.ssh/allowed_signers

git commit --allow-empty -m "chore: test commit signing"
git log --show-signature -1
```

Upload the public key to the hosting service as a signing key (on GitHub: Settings, SSH and GPG keys, key type "Signing Key"). Use a
per-repository `user.signingkey` for a different identity.

## Large repositories: partial clone and sparse checkout

```bash
git clone --filter=blob:none --sparse https://github.com/example/monorepo.git
cd monorepo
git sparse-checkout set packages/web packages/api       # cone mode is the default; root files are always included
git sparse-checkout add packages/shared-ui              # widen later
git sparse-checkout list
```

`--filter=blob:none` downloads file contents on demand; `--sparse` starts with only the root files checked out. The old
`git sparse-checkout init` subcommand is deprecated; `set` does the initialization. For a one-off look at history, `--depth=1` makes a
shallow clone, but shallow clones break some workflows (blame, merge-base); prefer the blobless partial clone for daily work.
