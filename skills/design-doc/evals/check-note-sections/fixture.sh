#!/usr/bin/env bash
set -euo pipefail
cat > PLAN.md <<'MD'
# Plan

## Design note: move invoice PDFs to object storage

Status: proposed
Date: 2026-12-01
Spans components: yes

### Problem

Invoice PDFs are stored as database blobs, so backups grow by 4 GB a month.

### Decision

Store PDFs in object storage and keep only the key in the invoices table.
MD
