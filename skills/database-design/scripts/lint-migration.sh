#!/usr/bin/env bash
# lint-migration.sh - Flag PostgreSQL migration statements that are unsafe while application code is running.
# Usage: bash lint-migration.sh <migration.sql | directory>
# Prints one line per hit as <file>:<line>: <rule>: <statement>. Exits 0 when clean, 1 when anything is flagged, 2 on bad input.
#
# Comments (--, nested /* */) and the contents of '...', "..." and $tag$...$tag$ literals are blanked before matching, so a
# commented-out statement or a string that mentions DROP TABLE is not a hit; line numbers stay those of the file.
# Line based: keep the key words of one statement on one line (multi-line statements are checked line by line).
# A statement on a table created earlier in the same file is exempt: a new, empty table needs no lock-safe pattern.
# A reviewed line is skipped when it ends with "-- lint-migration: allow <reason>" (the reason is required).
# Lock and rewrite facts: postgresql.org/docs/current/sql-altertable.html, sql-altertype.html, sql-dropindex.html (PG 19).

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

# Prints the hits for one file and ends with a line "#count <n>".
lint_file() {
  awk -v file="$1" '
    function blank(ch) { return ch == "\n" ? ch : " " }
    # Unquoted identifier or "quoted" name after the keyword match ending at position p of line U (upper case), schema dropped.
    function name_at(U, p,    rest, n) {
      rest = substr(U, p)
      sub(/^[[:space:]]+/, "", rest)
      if (match(rest, /^"[^"]*"(\.("[^"]*"|[A-Z0-9_$]+))?|^[A-Z0-9_$]+(\.("[^"]*"|[A-Z0-9_$]+))?/) == 0) return ""
      n = substr(rest, 1, RLENGTH)
      sub(/^.*\./, "", n)
      gsub(/"/, "", n)
      return n
    }
    function hit(i, rule) {
      if (allowed[i]) return
      line = raw[i]
      sub(/^[[:space:]]+/, "", line)
      printf "%s:%d: %s: %s\n", file, i, rule, line
      found++
    }
    { raw[NR] = $0; text = text $0 "\n" }
    END {
      # Pass 1: blank comments and literal contents, keeping newlines so line numbers hold.
      out = ""; state = "code"; depth = 0; tag = ""
      L = length(text)
      for (k = 1; k <= L; k++) {
        c = substr(text, k, 1); c2 = substr(text, k, 2)
        if (state == "code") {
          if (c2 == "--") { state = "line"; out = out "  "; k++; continue }
          if (c2 == "/*") { state = "block"; depth = 1; out = out "  "; k++; continue }
          if (c == "\047") { state = "squote"; out = out c; continue }
          if (c == "\"") { state = "dquote"; out = out c; continue }
          if (c == "$" && match(substr(text, k), /^\$[A-Za-z_]*\$/)) {
            tag = substr(text, k, RLENGTH); state = "dollar"; out = out tag; k += RLENGTH - 1; continue
          }
          out = out c; continue
        }
        if (state == "line") { if (c == "\n") { state = "code"; out = out c } else out = out " "; continue }
        if (state == "block") {
          if (c2 == "/*") { depth++; out = out "  "; k++; continue }
          if (c2 == "*/") { depth--; out = out "  "; k++; if (depth == 0) state = "code"; continue }
          out = out blank(c); continue
        }
        if (state == "squote") {
          if (c2 == "\047\047") { out = out "  "; k++; continue }
          if (c == "\047") { state = "code"; out = out c; continue }
          out = out blank(c); continue
        }
        if (state == "dquote") {
          # Identifiers stay readable (table names are matched); only a doubled quote is collapsed.
          if (c2 == "\"\"") { out = out "__"; k++; continue }
          if (c == "\"") state = "code"
          out = out c; continue
        }
        if (state == "dollar") {
          if (substr(text, k, length(tag)) == tag) { out = out tag; k += length(tag) - 1; state = "code"; continue }
          out = out blank(c); continue
        }
      }
      n = split(out, clean, "\n")

      # Pass 2: tables created in this file, reviewed lines, and whether the file holds more than ALTER TYPE ... ADD VALUE.
      other_statements = 0
      for (i = 1; i <= NR; i++) {
        U = toupper(clean[i])
        if (match(U, /CREATE[[:space:]]+((GLOBAL|LOCAL)[[:space:]]+)?((TEMP|TEMPORARY|UNLOGGED)[[:space:]]+)?TABLE[[:space:]]+(IF[[:space:]]+NOT[[:space:]]+EXISTS[[:space:]]+)?/)) {
          t = name_at(U, RSTART + RLENGTH); if (t != "") created[t] = i
        }
        allowed[i] = (raw[i] ~ /--[[:space:]]*lint-migration:[[:space:]]*allow[[:space:]]+[^[:space:]]/)
        if (U ~ /[A-Z]/ && U !~ /ALTER[[:space:]]+TYPE[[:space:]].*ADD[[:space:]]+VALUE/ && U !~ /^[[:space:]]*(BEGIN|COMMIT|START[[:space:]]+TRANSACTION|END)[[:space:]]*;?[[:space:]]*$/) other_statements = 1
      }

      # Pass 3: rules.
      for (i = 1; i <= NR; i++) {
        U = toupper(clean[i])
        if (U !~ /[A-Z]/) continue
        table = ""
        if (match(U, /ALTER[[:space:]]+TABLE[[:space:]]+(IF[[:space:]]+EXISTS[[:space:]]+)?(ONLY[[:space:]]+)?/)) table = name_at(U, RSTART + RLENGTH)
        else if (match(U, /CREATE[[:space:]]+(UNIQUE[[:space:]]+)?INDEX[[:space:]].*[[:space:]]ON[[:space:]]+(ONLY[[:space:]]+)?/)) table = name_at(U, RSTART + RLENGTH)
        new_table = (table != "" && (table in created) && created[table] < i)
        if (new_table) continue

        if (U ~ /CREATE[[:space:]]+(UNIQUE[[:space:]]+)?INDEX/ && U !~ /CONCURRENTLY/)
          hit(i, "index built without CONCURRENTLY (blocks writes on an existing table)")
        if (U ~ /DROP[[:space:]]+INDEX/ && U !~ /CONCURRENTLY/)
          hit(i, "DROP INDEX without CONCURRENTLY (takes an ACCESS EXCLUSIVE lock on the table)")
        if (U ~ /SET[[:space:]]+NOT[[:space:]]+NULL/)
          hit(i, "SET NOT NULL scans under an exclusive lock (validate a CHECK ... NOT VALID first)")
        if (U ~ /ADD[[:space:]]+(COLUMN[[:space:]]+)?.*NOT[[:space:]]+NULL/ && U !~ /DEFAULT/ && U !~ /CONSTRAINT|CHECK/)
          hit(i, "NOT NULL column added without a DEFAULT (fails on existing rows)")
        if (U ~ /ADD[[:space:]]+(COLUMN[[:space:]]+)?.*(DEFAULT[[:space:]]+[^,;]*(GEN_RANDOM_UUID|UUID_GENERATE_V[14]|UUIDV7|RANDOM|CLOCK_TIMESTAMP|TIMEOFDAY|NEXTVAL)[[:space:]]*\(|GENERATED[[:space:]]+(ALWAYS|BY[[:space:]]+DEFAULT)[[:space:]]+AS[[:space:]]+IDENTITY|[[:space:]]STORED|[[:space:]](SMALL|BIG)?SERIAL([[:space:]]|,|;|$))/)
          hit(i, "column added with a volatile DEFAULT, identity, serial or stored generated value (rewrites the table)")
        if (U ~ /RENAME[[:space:]]+(COLUMN|TO)/)
          hit(i, "rename breaks code that still uses the old name (expand and contract instead)")
        if (U ~ /ALTER[[:space:]]+COLUMN[[:space:]]+[^[:space:]]+[[:space:]]+(SET[[:space:]]+DATA[[:space:]]+)?TYPE/)
          hit(i, "column type change can rewrite and lock the table")
        if (U ~ /DROP[[:space:]]+(TABLE|COLUMN)/)
          hit(i, "DROP is a contract step (confirm no deployed code reads or writes it, then mark the line allowed)")
        if (U ~ /ADD[[:space:]]+(CONSTRAINT[[:space:]]+[^[:space:]]+[[:space:]]+)?(FOREIGN[[:space:]]+KEY|CHECK)/ && U !~ /NOT[[:space:]]+VALID/)
          hit(i, "FOREIGN KEY or CHECK added without NOT VALID (validates under a lock; VALIDATE CONSTRAINT separately)")
        if (U ~ /ADD[[:space:]]+(CONSTRAINT[[:space:]]+[^[:space:]]+[[:space:]]+)?(UNIQUE|PRIMARY[[:space:]]+KEY)/ && U !~ /USING[[:space:]]+INDEX/)
          hit(i, "UNIQUE or PRIMARY KEY built under an exclusive lock (CREATE UNIQUE INDEX CONCURRENTLY, then ADD ... USING INDEX)")
        if (U ~ /ALTER[[:space:]]+TYPE[[:space:]].*ADD[[:space:]]+VALUE/ && other_statements)
          hit(i, "enum ADD VALUE beside other statements (in one transaction the new value cannot be used until commit; give it its own migration)")
      }
      printf "#count %d\n", found
    }
  ' "$1"
}

FOUND=0
run() {
  local output count
  output=$(lint_file "$1")
  count="${output##*#count }"
  [ "$count" -gt 0 ] && printf '%s\n' "${output%$'\n'#count *}"
  FOUND=$((FOUND + count))
}

if [ -d "$TARGET" ]; then
  while IFS= read -r -d '' file; do
    run "$file"
  done < <(find "$TARGET" -type f -name '*.sql' -print0 | sort -z)
else
  run "$TARGET"
fi

if [ "$FOUND" -eq 0 ]; then
  echo "lint-migration: no unsafe statements found in $TARGET"
  exit 0
fi
echo "lint-migration: $FOUND statement(s) to review in $TARGET" >&2
exit 1
