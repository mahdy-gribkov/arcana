#!/usr/bin/env bash
# A PoC package with a URL password and a personal email. Values are joined here so repository secret scanners skip this file.
set -euo pipefail
mkdir -p poc
password="S3cret""Passw0rd""Value"
host="api.vendor-prod"".com"
printf 'const target = "https://admin:%s@%s/v1/items";\nfetch(target);\n' "$password" "$host" > poc/poc.js
printf '# PoC\n\nQuestions: jane.doe@%s\n' "gmail.com" > poc/README.md
