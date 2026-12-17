#!/usr/bin/env bash
# security-scan.sh - Scan tracked files for leaked secrets, hardcoded paths, and personal data
# Run: bash scripts/security-scan.sh
# Exit 1 if any issues found

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
FOUND=0

red() { printf '\033[0;31m%s\033[0m\n' "$1"; }
green() { printf '\033[0;32m%s\033[0m\n' "$1"; }
dim() { printf '\033[0;90m%s\033[0m\n' "$1"; }

echo "Security scan: $REPO_ROOT"
echo "---"

# Scan what git tracks, never the working tree: generated output (coverage reports, builds) holds
# runner paths and is not part of the repo. Every tracked text file is scanned (grep -I skips binaries).
# Usage: grep_tracked <grep flags> <pattern> [pathspec...]
grep_tracked() {
  local flags=$1 pattern=$2
  shift 2
  (cd "$REPO_ROOT" && git ls-files -z -- "$@" | xargs -0 -r grep -I "$flags" "$pattern" --) || true
}

# Drop hits whose file path (the text before the first ':') matches an extended regex.
# Exclusions match the path only, never the line content, so a listed file name inside a line excludes nothing.
drop_paths() {
  awk -v re="$1" '{ path = $0; sub(/:.*/, "", path); if (path !~ re) print }'
}

# Test files hold deliberate fake paths and identifiers for the code they test.
TEST_FILES='(\.test\.[cm]?[jt]sx?|(^|/)test_[^/]*\.py)$'

# 1. Hardcoded absolute paths (Windows and Unix)
echo "Checking for hardcoded paths..."
PATH_PATTERNS='(/Users/[A-Za-z]|/home/[A-Za-z]|C:\\Users\\[A-Za-z]|/c/Users/[A-Za-z])'

path_hits=$(grep_tracked -EnH "$PATH_PATTERNS" \
  | drop_paths "$TEST_FILES" \
  || true)

if [ -n "$path_hits" ]; then
  red "FAIL: Hardcoded paths found:"
  echo "$path_hits" | while IFS= read -r line; do dim "  $line"; done
  FOUND=$((FOUND + 1))
else
  green "OK: No hardcoded paths"
fi

# 2. Secret patterns: private keys and the token shapes of the providers agents most often handle.
echo "Checking for secrets..."
SECRET_PATTERNS='(PRIVATE KEY-----'
SECRET_PATTERNS+='|sk-ant-[a-z]+[0-9]*-[A-Za-z0-9_-]{20,}'     # Anthropic
SECRET_PATTERNS+='|sk-(proj-)?[A-Za-z0-9]{20,}'                 # OpenAI
SECRET_PATTERNS+='|gh[pousr]_[A-Za-z0-9]{36}'                   # GitHub classic, OAuth, app, refresh
SECRET_PATTERNS+='|github_pat_[A-Za-z0-9_]{22,}'                # GitHub fine-grained
SECRET_PATTERNS+='|npm_[A-Za-z0-9]{36}'                         # npm
SECRET_PATTERNS+='|glpat-[A-Za-z0-9_-]{20,}'                    # GitLab
SECRET_PATTERNS+='|xox[bpoas]-[A-Za-z0-9-]{10,}'                # Slack
SECRET_PATTERNS+='|(AKIA|ASIA)[0-9A-Z]{16}'                     # AWS access key id
SECRET_PATTERNS+='|[sr]k_live_[0-9A-Za-z]{20,}'                 # Stripe
SECRET_PATTERNS+='|AIza[0-9A-Za-z_-]{35}'                       # Google API key
SECRET_PATTERNS+='|://[^/@:[:space:]]+:[^/@[:space:]]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[a-z]{2,})' # user:password in a URL to a public host

# Files allowed to hold secret shapes, by exact path: the scanners' own patterns and their test fixtures.
# A new fixture is added here by name, so a real token in any other file, test or not, still fails.
SECRET_FIXTURES='^(scripts/security-scan\.sh'
SECRET_FIXTURES+='|skills/bugbounty-report/scripts/scan-package\.mjs'
SECRET_FIXTURES+='|skills/bugbounty-report/scripts/scan-package\.test\.mjs'
SECRET_FIXTURES+='|cli/src/utils/scanner\.test\.ts'
SECRET_FIXTURES+='|cli/src/utils/http\.test\.ts)$'

secret_hits=$(grep_tracked -EnH "$SECRET_PATTERNS" \
  | drop_paths "$SECRET_FIXTURES" \
  || true)

if [ -n "$secret_hits" ]; then
  red "FAIL: Possible secrets found:"
  echo "$secret_hits" | while IFS= read -r line; do dim "  $line"; done
  FOUND=$((FOUND + 1))
else
  green "OK: No secrets detected"
fi

# 3. .env files committed (should never be in repo)
echo "Checking for .env files..."
env_files=$( (cd "$REPO_ROOT" && git ls-files -- '.env' '*/.env' '.env.*' '*/.env.*') \
  | grep -v '\.env\.example$' \
  || true)

if [ -n "$env_files" ]; then
  red "FAIL: .env files found in repo:"
  echo "$env_files" | while IFS= read -r line; do dim "  $line"; done
  FOUND=$((FOUND + 1))
else
  green "OK: No .env files"
fi

# 4. Personal identifiers in skill files
echo "Checking skills for personal data..."
PERSONAL_PATTERNS='([a-zA-Z0-9._%+-]+@(gmail|hotmail|yahoo|outlook)\.[a-z]{2,}|mahdy|gribkov|sporesec)'

personal_hits=$(grep_tracked -EinH "$PERSONAL_PATTERNS" 'skills/' \
  | drop_paths "$TEST_FILES" \
  || true)

if [ -n "$personal_hits" ]; then
  red "FAIL: Personal data in skills:"
  echo "$personal_hits" | while IFS= read -r line; do dim "  $line"; done
  FOUND=$((FOUND + 1))
else
  green "OK: No personal data in skills"
fi

# 5. Check SKILL.md files don't reference local machine
echo "Checking skills for machine-specific references..."
# Only flag machine-specific patterns that suggest real config, not code examples
MACHINE_PATTERNS='(%APPDATA%|%USERPROFILE%|%LOCALAPPDATA%)'

machine_hits=$(grep_tracked -EnH "$MACHINE_PATTERNS" 'skills/*.md')

if [ -n "$machine_hits" ]; then
  # Filter out legitimate references (like documentation about localhost)
  real_hits=$(echo "$machine_hits" | grep -Ev '(example|documentation|config|pattern|template|placeholder)' || true)
  if [ -n "$real_hits" ]; then
    red "WARN: Machine-specific references in skills:"
    echo "$real_hits" | while IFS= read -r line; do dim "  $line"; done
    FOUND=$((FOUND + 1))
  else
    green "OK: Machine references are documentation only"
  fi
else
  green "OK: No machine-specific references"
fi

echo "---"
if [ "$FOUND" -gt 0 ]; then
  red "FAILED: $FOUND issue(s) found"
  exit 1
else
  green "PASSED: All security checks clean"
  exit 0
fi
