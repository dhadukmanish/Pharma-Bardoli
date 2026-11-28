#!/usr/bin/env bash
#
# Put the current main branch live. Run on the server, as root:
#
#   bash /srv/pharma/app/deploy/release.sh
#
# Pulls, installs, applies migrations, builds both apps, reloads the API. Safe to run
# again; it does nothing if nothing changed.
#
# This runs as root and keeps the app in the SAME pm2 that already runs nx-mot-backend,
# pratishtha-rent-api and lcq-api. That is deliberate: a second pm2 under a second user
# means `pm2 list` as root does not show this app, two startup units, and an afternoon
# lost the first time someone wonders why the panel did not come back after a reboot. The
# cost is that the app runs as root like its neighbours. Running it as its own user is
# better practice, and worth doing for all four at once rather than for one in isolation.
set -euo pipefail

APP_DIR=/srv/pharma/app
ENV_FILE=/etc/pharma/api.env

say() { printf '\n\033[1m== %s\033[0m\n' "$*"; }
die() { printf '\n\033[31m!! %s\033[0m\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || die "run this as root"
[ -d "$APP_DIR/.git" ] || die "$APP_DIR is not a git clone yet - see deploy/README.md"
[ -f "$ENV_FILE" ] || die "$ENV_FILE is missing - run deploy/provision.sh first"

cd "$APP_DIR"

# dotenv reads apps/api/.env relative to where the API starts, so the real file lives
# outside the repo and is linked in. A symlink, not a copy, so there is one of it.
if [ ! -L "$APP_DIR/apps/api/.env" ]; then
  say "linking the environment file"
  ln -sfn "$ENV_FILE" "$APP_DIR/apps/api/.env"
fi

say "fetching main"
git fetch --prune origin
BEFORE=$(git rev-parse --short HEAD)
# Hard reset, not merge: the server is a copy of main and never a place to edit.
git reset --hard origin/main
echo "   $BEFORE -> $(git rev-parse --short HEAD)"
git log -1 --format='   %h %s'

say "dependencies"
npm ci
# npm can skip Prisma's own install script, which is what writes the query engine. Running
# it again costs a second and removes the question.
npx prisma generate --schema apps/api/prisma/schema.prisma

say "database migrations"
# migrate deploy only applies what is committed; it never generates and never resets.
npm run db:deploy --workspace=apps/api

say "seed"
# Idempotent. It reconciles the permission catalog on every release - which is the point,
# because a release that adds a module adds permissions - and creates the first admin only
# if there is not one. It never rewrites an existing password.
npm run db:seed --workspace=apps/api

say "build"
npm run build
[ -f "$APP_DIR/apps/api/dist/index.js" ] || die "the API did not build"
[ -f "$APP_DIR/apps/web/dist/index.html" ] || die "the web app did not build"

say "api"
if pm2 describe pharma-api >/dev/null 2>&1; then
  pm2 reload deploy/ecosystem.config.cjs --update-env
else
  pm2 start deploy/ecosystem.config.cjs
fi
# So this app comes back with the others after a reboot. pm2's startup unit is already
# configured on this box for the apps that were here first; this only records that there
# is now one more.
pm2 save
pm2 list --no-color | grep -E 'name|pharma-api|lcq-api|nx-mot|pratishtha-rent' || pm2 list --no-color

say "is it answering"
sleep 2
# The port is written in one place, $ENV_FILE, so this can never end up checking a
# different one from the app it just started.
API_PORT=$(grep -m1 '^PORT=' "$ENV_FILE" | cut -d= -f2 | tr -dc '0-9')
curl -fsS --max-time 10 "http://127.0.0.1:${API_PORT:?no PORT line in $ENV_FILE}/api/v1/health" && echo

cat <<NEXT

Done. If nginx already has this site, the panel is live.

   logs      pm2 logs pharma-api
   restart   pm2 restart pharma-api
   nginx     nothing here touches it - see deploy/README.md step 5
NEXT
