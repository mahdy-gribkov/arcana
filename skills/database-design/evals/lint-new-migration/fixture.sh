#!/usr/bin/env bash
set -euo pipefail
mkdir -p migrations
cat > migrations/0007_orders_status.sql <<'SQL'
CREATE INDEX orders_status_idx ON orders (status);
ALTER TABLE orders DROP COLUMN IF EXISTS legacy_note;
SQL
