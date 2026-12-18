#!/usr/bin/env bash
# build-mcpb.sh - Build the Claude Desktop bundle arcana-<version>.mcpb from the npm tarball
# Usage: bash scripts/build-mcpb.sh [tarball] [out-dir]
#   tarball  the packed @sporesec/arcana .tgz; without it, `pnpm pack` runs in cli/
#   out-dir  where the .mcpb goes (default: dist-mcpb/ at the repository root)
# The bundle is mcpb/manifest.json, mcpb/icon.png (512x512, rendered from assets/logo.svg) and server/: the
# tarball's package/ folder with its production dependencies installed from cli/pnpm-lock.yaml (hoisted, so the zip holds real files, not pnpm symlinks).

set -euo pipefail

# Pinned: the CLI that validates and packs the bundle.
MCPB_CLI="@anthropic-ai/mcpb@2.1.2"

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VERSION="$(node -p "require('$REPO_ROOT/cli/package.json').version")"
MANIFEST_VERSION="$(node -p "require('$REPO_ROOT/mcpb/manifest.json').version")"
if [ "$VERSION" != "$MANIFEST_VERSION" ]; then
  echo "mcpb/manifest.json version $MANIFEST_VERSION differs from cli/package.json $VERSION" >&2
  exit 1
fi

OUT_DIR="$(mkdir -p "${2:-$REPO_ROOT/dist-mcpb}" && cd "${2:-$REPO_ROOT/dist-mcpb}" && pwd)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

if [ -n "${1:-}" ]; then
  TARBALL="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"
else
  (cd "$REPO_ROOT/cli" && pnpm pack --pack-destination "$WORK" >/dev/null)
  TARBALL="$(ls "$WORK"/*.tgz)"
fi

# The tarball's own package.json must be this version, so the bundle never wraps another release.
tar -xzf "$TARBALL" -C "$WORK"
PACKED_VERSION="$(node -p "require('$WORK/package/package.json').version")"
if [ "$PACKED_VERSION" != "$VERSION" ]; then
  echo "tarball is version $PACKED_VERSION, cli/package.json is $VERSION" >&2
  exit 1
fi

BUNDLE="$WORK/bundle"
mkdir "$BUNDLE"
mv "$WORK/package" "$BUNDLE/server"
cp "$REPO_ROOT/mcpb/manifest.json" "$REPO_ROOT/mcpb/icon.png" "$BUNDLE/"

# Production dependencies only, at the versions the lockfile pins; no install scripts run. The pnpm is
# cli/package.json packageManager, the one that wrote the lockfile (the packed package.json drops that field).
PNPM="$(node -p "require('$REPO_ROOT/cli/package.json').packageManager")"
cp "$REPO_ROOT/cli/pnpm-lock.yaml" "$BUNDLE/server/pnpm-lock.yaml"
(cd "$BUNDLE/server" && npx -y "$PNPM" install --prod --frozen-lockfile --ignore-scripts --config.node-linker=hoisted >/dev/null)
rm -rf "$BUNDLE/server/pnpm-lock.yaml" "$BUNDLE/server/node_modules/.modules.yaml" "$BUNDLE/server/node_modules"/.pnpm* "$BUNDLE/server/node_modules/.bin"

OUT="$OUT_DIR/arcana-$VERSION.mcpb"
rm -f "$OUT"
npx -y "$MCPB_CLI" validate "$BUNDLE/manifest.json"
npx -y "$MCPB_CLI" pack "$BUNDLE" "$OUT"
npx -y "$MCPB_CLI" info "$OUT"
