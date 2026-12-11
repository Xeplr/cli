#!/usr/bin/env bash
#
# Build a release of __NAME__: dist/__NAME__-<time>-<commit>.zip, holding
#
#   api/            the API as committed (git archive: never an env file, a
#                   key or data), with its lockfile — the server runs npm ci
#   ui/             the built pages (vite build), served by nginx
#   deploy/         the units, env.cjs, nginx.conf.example
#   activate.sh     what the server runs to make it the one serving
#   BUNDLE.json     what this is: commit, branch, build time
#
#   ./scripts/bundle.sh
#
# The Deploy workflow (.github/workflows/deploy.yml) runs it; it also works on
# your own machine.
#
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
say() { printf '\n\033[1m▸ %s\033[0m\n' "$*"; }
die() { printf '\033[31m✗ %s\033[0m\n' "$*" >&2; exit 1; }

APP="__NAME__"
git rev-parse --verify HEAD >/dev/null 2>&1 || die "commit first: a release is built from a commit"
[ -f api/package-lock.json ] || die "api/package-lock.json is missing — run npm install in api/ and commit it"
SHA="$(git rev-parse --short=12 HEAD)"
BRANCH="$(git rev-parse --abbrev-ref HEAD)"
DIRTY=false; [ -z "$(git status --porcelain -- api ui deploy)" ] || DIRTY=true
[ "$DIRTY" = false ] || echo "⚠ uncommitted changes in api/, ui/ or deploy/ — they are NOT in the release (it is built from $SHA)"
BUILT_AT="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
NAME="$APP-$(date -u +%Y%m%d-%H%M%S)-$SHA"
STAGE="$ROOT/dist/$NAME"

say "ui"
( cd ui && { [ -d node_modules ] || npm ci --no-audit --no-fund; } && npm run build ) || die "the ui build failed"
[ -f ui/dist/index.html ] || die "ui/dist/index.html missing after the build"

say "stage $NAME"
rm -rf "$STAGE"; mkdir -p "$STAGE/ui"
git archive --format=tar HEAD api deploy | tar -x -C "$STAGE"
cp -R ui/dist/. "$STAGE/ui/"
printf '{ "commit": "%s", "builtAt": "%s" }\n' "$SHA" "$BUILT_AT" > "$STAGE/ui/version.json"
mv "$STAGE/deploy/activate.sh" "$STAGE/activate.sh"
chmod +x "$STAGE/activate.sh"
for leaked in api/node_modules api/development.env api/production.env api/SETUP_CODE api/FIRST_LOGIN; do
  [ ! -e "$STAGE/$leaked" ] || die "$leaked is in the release — it must never be committed"
done
printf '{\n  "app": "%s",\n  "release": "%s",\n  "builtAt": "%s",\n  "git": { "sha": "%s", "branch": "%s", "dirty": %s }\n}\n' \
  "$APP" "$NAME" "$BUILT_AT" "$SHA" "$BRANCH" "$DIRTY" > "$STAGE/BUNDLE.json"

say "zip"
( cd "$ROOT/dist" && rm -f "$NAME.zip" && zip -qr "$NAME.zip" "$NAME" -x '*.DS_Store' ) || die "zip failed"
rm -rf "$STAGE"
echo "$ROOT/dist/$NAME.zip"
printf '\033[32m✔ %s\033[0m\n' "dist/$NAME.zip"
