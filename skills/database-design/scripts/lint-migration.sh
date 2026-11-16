#!/usr/bin/env bash
# lint-migration.sh - Flag SQL migration statements that are unsafe while application code is running.
# Usage: bash lint-migration.sh <migration.sql | directory>
# Prints one line per hit as <file>:<line>: <rule>: <statement>. Exits 0 when clean, 1 when anything is flagged, 2 on bad input.
# Line based: a statement split across lines is checked line by line, so keep the key words of a statement on one line.

set -euo pipefail

if [ "$#" -ne 1 ]; then
  echo "usage: bash lint-migration.sh <migration.sql | directory>" >&2
  exit 2
fi

TARGET="$1"
if [ ! -e "$TARGET" ]; then
  echo "lint-migration: $TARGET does not exist" >&2
  exit 2
fi

FOUND=0

# report <file> <rule> <grep -n output lines>
report() {
  local file="$1" rule="$2" hits="$3"
  [ -z "$hits" ] && return 0
  while IFS= read -r hit; do
    printf '%s:%s: %s: %s\n' "$file" "${hit%%:*}" "$rule" "$(printf '%s' "${hit#*:}" | sed 's/^[[:space:]]*//')"
    FOUND=$((FOUND + 1))
  done <<< "$hits"
}

check_file() {
  local file="$1" hits
  # Strip -- comments before matching so commented-out statements are ignored.
  local body
  body=$(sed 's/--.*$//' "$file")

  hits=$(printf '%s\n' "$body" | grep -n -i -E 'CREATE[[:space:]]+(UNIQUE[[:space:]]+)?INDEX' | grep -v -i 'CONCURRENTLY' || true)
  report "$file" "index built without CONCURRENTLY (blocks writes on an existing table)" "$hits"

  hits=$(printf '%s\n' "$body" | grep -n -i -E 'SET[[:space:]]+NOT[[:space:]]+NULL' || true)
  report "$file" "SET NOT NULL scans under an exclusive lock (validate a CHECK ... NOT VALID first)" "$hits"

  hits=$(printf '%s\n' "$body" | grep -n -i -E 'ADD[[:space:]]+(COLUMN[[:space:]]+)?.*NOT[[:space:]]+NULL' | grep -v -i 'DEFAULT' | grep -v -i -E 'CONSTRAINT|CHECK' || true)
  report "$file" "NOT NULL column added without a DEFAULT (fails on existing rows)" "$hits"

  hits=$(printf '%s\n' "$body" | grep -n -i -E 'RENAME[[:space:]]+(COLUMN|TO)' || true)
  report "$file" "rename breaks code that still uses the old name (expand and contract instead)" "$hits"

  hits=$(printf '%s\n' "$body" | grep -n -i -E 'ALTER[[:space:]]+COLUMN[[:space:]]+[^[:space:]]+[[:space:]]+(SET[[:space:]]+DATA[[:space:]]+)?TYPE' || true)
  report "$file" "column type change can rewrite and lock the table" "$hits"

  hits=$(printf '%s\n' "$body" | grep -n -i -E 'DROP[[:space:]]+(TABLE|COLUMN)' | grep -v -i 'IF[[:space:]]\+EXISTS' || true)
  report "$file" "DROP without IF EXISTS (confirm nothing still reads it; re-runs fail)" "$hits"

  hits=$(printf '%s\n' "$body" | grep -n -i -E 'ADD[[:space:]]+CONSTRAINT.*FOREIGN[[:space:]]+KEY' | grep -v -i 'NOT[[:space:]]\+VALID' || true)
  report "$file" "foreign key added without NOT VALID (validates under a lock; VALIDATE CONSTRAINT separately)" "$hits"
}

if [ -d "$TARGET" ]; then
  while IFS= read -r -d '' file; do
    check_file "$file"
  done < <(find "$TARGET" -type f -name '*.sql' -print0 | sort -z)
else
  check_file "$TARGET"
fi

if [ "$FOUND" -eq 0 ]; then
  echo "lint-migration: no unsafe statements found in $TARGET"
  exit 0
fi
echo "lint-migration: $FOUND statement(s) to review in $TARGET" >&2
exit 1
