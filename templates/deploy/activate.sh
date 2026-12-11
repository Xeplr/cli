#!/usr/bin/env bash
#
# Make THIS unpacked release the one that is serving. The Deploy workflow
# (.github/workflows/deploy.yml) runs it on the server after copying the
# bundle over; it is also fine to run by hand.
#
#   <root>/releases/<release>/activate.sh
#   <root>/releases/<release>/activate.sh --api-port 19162 --auth-port 19161
#
# PORTS. --api-port / --auth-port (the workflow passes its API_PORT and
# AUTH_PORT variables) are written into the env file. Not given: the env
# file's own value is kept; none there: the default, the ports this app was
# generated with (api/production.env.example).
#
# Layout it expects (and creates), <root> being two levels up from here:
#
#   <root>/shared/production.env   the one env file, kept across releases; each
#                                  release's api/production.env links to it, so
#                                  the setup page and App settings write it
#   <root>/shared/logs/            LOG_DIR, unless the env file says otherwise
#   <root>/shared/uploads/         UPLOAD_DIR (profile pictures), likewise
#   <root>/shared/FIRST_LOGIN      the generated Super Admin password (0600)
#   <root>/shared/SETUP_CODE       while settings are missing: the setup page's
#                                  one-time code (0600), deleted once saved
#   <root>/shared/ACTIVE           the release serving
#   <root>/releases/<release>/     one folder per release, never edited in place
#   <root>/current                 -> the release serving; point nginx's root at
#                                  <root>/current/ui (deploy/nginx.conf.example)
#
# A SETTING NEVER FAILS THE DEPLOY. Missing ones a person must give put the
# API in setup mode (https://<domain>/setup, the code in shared/SETUP_CODE) —
# a healthy state, not a failure. But a release already serving is never
# taken down for a setting: then nothing is switched and the missing names
# are listed.
#
# Needs: Node 22+ on the PATH for everyone (the services run it), Postgres and
# Redis reachable, passwordless sudo (systemctl, /etc/systemd/system). If the
# new release does not come up healthy the previous one is put back, and this
# exits non-zero.
#
set -euo pipefail

APP="__NAME__"
API_PORT_KEY="__PREFIX___PORT"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
RELEASES="$(dirname "$HERE")"
ROOT="$(dirname "$RELEASES")"
SHARED="$ROOT/shared"
NAME="$(basename "$HERE")"
KEEP_RELEASES="${KEEP_RELEASES:-5}"

GIVEN_API_PORT=""
GIVEN_AUTH_PORT=""
while [ $# -gt 0 ]; do
  case "$1" in
    --api-port)  GIVEN_API_PORT="${2:-}"; shift ;;
    --auth-port) GIVEN_AUTH_PORT="${2:-}"; shift ;;
    -h|--help)   sed -n '2,38p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "activate: unknown option $1" >&2; exit 2 ;;
  esac
  shift
done

say()  { printf '\n\033[1m▸ %s\033[0m\n' "$*"; }
die()  { printf '\033[31m✗ %s\033[0m\n' "$*" >&2; exit 1; }

[ "$(basename "$RELEASES")" = releases ] || die "unpack the bundle into <root>/releases/ first (this is $HERE)"
sudo -n true 2>/dev/null || die "$(id -un) needs passwordless sudo (systemctl, /etc/systemd/system)"
command -v node >/dev/null || die "node is not installed"
[ "$(node -p 'process.versions.node.split(".")[0]')" -ge 22 ] || die "node 22 or newer is needed"
NODE_BIN="$(command -v node)"

# ── dependencies ─────────────────────────────────────────────────────────
#
# npm ci against the lockfile in the bundle: every server runs exactly what
# was built, never whatever the caret ranges mean on the day.

if [ ! -d "$HERE/api/node_modules" ]; then
  say "dependencies"
  ( cd "$HERE/api" && npm ci --omit=dev --no-audit --no-fund ) || die "npm ci failed in $HERE/api"
fi

# ── the env file ─────────────────────────────────────────────────────────

mkdir -p "$SHARED"
ENV_SHARED="$SHARED/production.env"
[ -f "$ENV_SHARED" ] || { cp "$HERE/api/production.env.example" "$ENV_SHARED"; chmod 600 "$ENV_SHARED"; echo "  created $ENV_SHARED"; }
# Kept as it was, for a rollback: a port changed for this release must not
# stay changed for the release put back.
cp -p "$ENV_SHARED" "$SHARED/production.env.before-$NAME"

envof() { node "$HERE/deploy/env.cjs" get "$1" "$2"; }

say "ports"
node "$HERE/deploy/env.cjs" ports "$ENV_SHARED" "$HERE/api/production.env.example" "$GIVEN_API_PORT" "$GIVEN_AUTH_PORT" \
  || die "the ports could not be set"

say "settings ($ENV_SHARED)"
set +e
node "$HERE/deploy/env.cjs" prepare "$ENV_SHARED" "$HERE/api"
PREPARED=$?
set -e
SETUP_NEEDED=0
if [ "$PREPARED" -eq 3 ]; then SETUP_NEEDED=1
elif [ "$PREPARED" -ne 0 ]; then die "could not prepare $ENV_SHARED"; fi

ln -sfn "$ENV_SHARED" "$HERE/api/production.env"

API_PORT="$(envof "$ENV_SHARED" "$API_PORT_KEY")"
AUTH_PORT="$(envof "$ENV_SHARED" AUTH_PORT)"

# Folders the app was told about, made and handed to this user (they are
# usually where only root can create: /var/lib, /var/log).
for var in XEPLR_DATA_DIR LOG_DIR; do
  dir="$(envof "$ENV_SHARED" "$var")"
  case "$dir" in /*) sudo mkdir -p "$dir" && sudo chown "$(id -un)" "$dir" ;; esac
done

# ── a release already serving is never taken down for a setting ──────────

PREVIOUS="$(cat "$SHARED/ACTIVE" 2>/dev/null || true)"
[ "$PREVIOUS" != "$NAME" ] || PREVIOUS=""
[ -z "$PREVIOUS" ] || [ -d "$RELEASES/$PREVIOUS" ] || PREVIOUS=""

previous_port() { envof "$SHARED/production.env.before-$NAME" "$API_PORT_KEY"; }
previous_serving() {
  [ -n "$PREVIOUS" ] || return 1
  curl -s "http://127.0.0.1:$(previous_port)/setup/status" 2>/dev/null | grep -q '"mode":"running"'
}
if [ "$SETUP_NEEDED" -eq 1 ] && previous_serving; then
  cp -p "$SHARED/production.env.before-$NAME" "$ENV_SHARED"
  printf '\n\033[33m▸ %s keeps serving: %s needs the settings listed above\033[0m\n' "$PREVIOUS" "$NAME"
  echo "  give them in $ENV_SHARED (or on App settings), then run $HERE/activate.sh"
  exit 0
fi

# On a first deploy nothing of this app's is running yet, so anything that
# answers on its ports is somebody else's — the health check would pass on
# its answers.
if [ -z "$PREVIOUS" ]; then
  for port in "$API_PORT" "$AUTH_PORT"; do
    [ "$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$port/" || true)" = 000 ] \
      || die "port $port already answers before $APP has started — choose free ports (the API_PORT / AUTH_PORT variables)"
  done
fi

# ── units ────────────────────────────────────────────────────────────────
#
# Rendered per release with its own paths, so switching (and rolling back)
# is "copy that release's units into place and restart".

for svc in api auth; do
  sed -e "s|@RELEASE@|$HERE|g" -e "s|@USER@|$(id -un)|g" -e "s|@NODE@|$NODE_BIN|g" \
    "$HERE/deploy/$svc.service" > "$HERE/deploy/$svc.rendered.service"
done

switch_to() {
  local dir="$RELEASES/$1"
  sudo cp "$dir/deploy/auth.rendered.service" "/etc/systemd/system/$APP-auth.service"
  sudo cp "$dir/deploy/api.rendered.service"  "/etc/systemd/system/$APP-api.service"
  sudo systemctl daemon-reload
  sudo systemctl enable --quiet "$APP-auth" "$APP-api"
  sudo systemctl restart "$APP-auth" "$APP-api"
  ln -sfn "$dir" "$ROOT/current"
}

# ── health ───────────────────────────────────────────────────────────────
#
# Setup mode — the API answering /setup/status with "mode":"setup" — is a
# healthy server waiting for a person. Running: sign-in answers 401 to an
# anonymous /auth/api/me, and the API 200 on /health.

in_setup() { curl -s "http://127.0.0.1:$API_PORT/setup/status" 2>/dev/null | grep -q '"mode":"setup"'; }
healthy() {
  in_setup && return 0
  [ "$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$AUTH_PORT/auth/api/me" || true)" = 401 ] || return 1
  [ "$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$API_PORT/health" || true)" = 200 ]
}
wait_healthy() {
  local _
  for _ in $(seq 1 60); do healthy && return 0; sleep 3; done
  return 1
}

say "switch to $NAME${PREVIOUS:+ (from $PREVIOUS)}"
switch_to "$NAME"

say "health"
if ! wait_healthy; then
  sudo journalctl -u "$APP-auth" -u "$APP-api" -n 60 --no-pager || true
  if [ -n "$PREVIOUS" ]; then
    say "rolling back to $PREVIOUS"
    cp -p "$SHARED/production.env.before-$NAME" "$ENV_SHARED"
    API_PORT="$(envof "$ENV_SHARED" "$API_PORT_KEY")"; AUTH_PORT="$(envof "$ENV_SHARED" AUTH_PORT)"
    switch_to "$PREVIOUS"
    wait_healthy && die "$NAME did not come up healthy; $PREVIOUS is serving again"
    die "$NAME did not come up healthy, and neither did $PREVIOUS after rolling back — journalctl -u $APP-api"
  fi
  die "$NAME did not come up healthy, and there is no earlier release to go back to"
fi
echo "$NAME" > "$SHARED/ACTIVE"
rm -f "$SHARED/production.env.before-$NAME"

if in_setup; then
  SERVER_NAME="$(envof "$ENV_SHARED" SERVER_NAME)"
  echo "  SETUP MODE: open ${SERVER_NAME:+https://$SERVER_NAME/setup}${SERVER_NAME:-http://<this server>/setup (or over an ssh tunnel http://127.0.0.1:$API_PORT/setup)}"
  echo "  the one-time code is in $SHARED/SETUP_CODE on this server (never printed)"
else
  echo "  sign-in :$AUTH_PORT and api :$API_PORT answering"
fi

# ── prune: the newest few, never the one serving ─────────────────────────

mapfile -t OLD < <(ls -1d "$RELEASES"/"$APP"-*/ 2>/dev/null | xargs -n1 basename 2>/dev/null | sort -r | tail -n +"$((KEEP_RELEASES + 1))")
for r in ${OLD[@]+"${OLD[@]}"}; do
  [ -n "$r" ] && [ "$r" != "$NAME" ] || continue
  rm -rf "${RELEASES:?}/$r"
  echo "  pruned $r"
done

printf '\n\033[32m✔ %s is serving\033[0m\n' "$NAME"
