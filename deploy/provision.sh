#!/usr/bin/env bash
#
# Prepares this app's own corner of the server. Run once, as root:
#
#   bash /srv/pharma/app/deploy/provision.sh
#
# Run it AFTER the repository is cloned (README step 2), since it lives in the clone.
#
# ---------------------------------------------------------------------------------
#  READ THIS FIRST. THE TARGET IS A LIVE, SHARED SERVER.
#
#  213.210.37.67 (hostname `mail`) already serves about twenty sites, among them
#  pratishthabridal.com, rent.pratishthabridal.in (the Rent ERP),
#  ck.pratishthabridal.in (Keshav Trading) and quote.pratishthabridal.in (the
#  LiveConsole quotation panel). Node 20.18.1, npm 10.8.2, PM2 7.0.1 running as root
#  with three apps, PostgreSQL 16 on port 5432, and nginx with all of those vhosts are
#  ALREADY THERE and in use.
#
#  So this script installs almost nothing. It deliberately does NOT:
#    - install or upgrade node, npm or pm2      other apps run on them
#    - install another PostgreSQL               16 is here; this app uses it
#    - install, upgrade, reload or reconfigure nginx
#    - remove any nginx site, least of all `default`
#    - touch the firewall
#    - reboot, however much apt asks for one    twenty sites would go down
#
#  Where it would otherwise have to change something shared, it stops and says so.
# ---------------------------------------------------------------------------------
#
# What it leaves behind:
#   /var/lib/pharma/uploads   the agency logo, outside the repo so a release cannot
#                             delete it
#   /var/log/pharma           pm2 logs for this app
#   /etc/pharma/api.env       the secrets, chmod 600, generated here, never printed
#   a role and database       pharma / pharma_bardoli, in the existing PostgreSQL 16
set -euo pipefail

APP_DIR=/srv/pharma/app
UPLOADS_DIR=/var/lib/pharma/uploads
ENV_FILE=/etc/pharma/api.env

# Not the 4000 this app uses nowhere: on this box 4000 is nx-mot-backend, 4100 is
# pratishtha-rent-api, 4200 is lcq-api and 4300 is taken as well, so this app takes the
# next free one. It is written in TWO places only - here, which puts it into $ENV_FILE and
# so into the app and release.sh, and the three proxy_pass lines of deploy/nginx-pharma.conf,
# which have to be changed by hand to match. Change one and not the other and the panel
# loads while every request 502s.
APP_PORT=4400

DB_NAME=pharma_bardoli
DB_USER=pharma
NEED_NODE_MAJOR=20

# The domain. Used for the cookie, the CORS origin, and the public URL the WhatsApp
# gateway fetches media from.
DOMAIN=pharma.pratishthabridal.in

# 2 when the DNS record is Cloudflare-PROXIED (the orange cloud): visitor -> Cloudflare ->
# nginx -> this app is two proxies. 1 when it is DNS-only. Getting this wrong fails
# SILENTLY - req.ip becomes the proxy's for every visitor, so the login lockout counts the
# whole internet as one user and every audit row carries the same address.
#
# VERIFIED 2026-11-28, so 2 is right and this needs no edit: the name answers on
# Cloudflare's addresses (104.21.74.13, 172.67.152.175) rather than on 213.210.37.67, and
# the zone is on imani/bryce.ns.cloudflare.com. It is proxied. Re-check only if the orange
# cloud is ever switched off, in which case this becomes 1.
TRUST_PROXY=2

say() { printf '\n\033[1m== %s\033[0m\n' "$*"; }
die() { printf '\n\033[31m!! %s\033[0m\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || die "run this as root"

say "what is already here"

command -v node >/dev/null 2>&1 || die "node is not installed. Stopping rather than
installing one: other apps on this box run on node, and picking a version for them is not
a deploy script's decision."

NODE_MAJOR=$(node -v | sed 's/^v\([0-9]*\).*/\1/')
echo "   node $(node -v), npm $(npm -v)"
if [ "$NODE_MAJOR" -lt "$NEED_NODE_MAJOR" ]; then
  die "this app needs node ${NEED_NODE_MAJOR} or newer and this box has $(node -v).
Upgrading would change the runtime under the other apps as well, which is not a decision to
make inside a deploy script. Ask before doing either."
fi

command -v pm2 >/dev/null 2>&1 || die "pm2 is not installed. It was here when this was
written, running three other apps - find out what changed before going on."
echo "   pm2 $(pm2 -v). Already running:"
pm2 list --no-color 2>/dev/null | grep -E '│ [0-9]+ │' | awk -F'│' '{print "     " $3}' || true

command -v psql >/dev/null 2>&1 || die "postgresql is not installed"
PG_VER=$(psql --version | sed 's/[^0-9]*\([0-9]*\).*/\1/')
echo "   postgresql ${PG_VER}, port $(sudo -u postgres psql -tAc 'SHOW port' 2>/dev/null | tr -d ' ')"

command -v nginx >/dev/null 2>&1 || die "nginx is not installed"
echo "   nginx, $(ls /etc/nginx/sites-enabled 2>/dev/null | wc -l) sites enabled - not one will be touched"

if ss -tln 2>/dev/null | grep -q ":${APP_PORT} "; then
  die "something is already listening on port ${APP_PORT}. Find out what, with
    ss -tlnp | grep ':${APP_PORT} '
then pick a free port, change APP_PORT at the top of this script AND the three proxy_pass
lines in deploy/nginx-pharma.conf to match, commit, pull, and run this again."
fi
echo "   port ${APP_PORT} is free"

say "directories"
# The code directory is the git clone and already exists by the time this runs - see step 2
# of the README. Only this app's own data and log homes are made here, and both sit outside
# the repository so a release can never delete the agency's logo.
[ -d "$APP_DIR" ] || die "$APP_DIR does not exist. Clone the repository there first -
deploy/README.md step 2 - then run this from inside it."
install -d "$UPLOADS_DIR" /var/log/pharma
install -d -m 750 /etc/pharma
echo "   $UPLOADS_DIR"
echo "   /var/log/pharma"

say "database, inside the PostgreSQL ${PG_VER} that is already running"
# Prisma builds the schema itself with `migrate deploy`, so the server version only has to
# be one Prisma supports, and 16 is. The development machine runs 18, which matters only if
# data ever has to be carried over - as portable INSERTs. See the README.
DB_PASS=""
if [ -f "$ENV_FILE" ] && grep -q '^DATABASE_URL=' "$ENV_FILE"; then
  echo "   $ENV_FILE exists - keeping the password that is in it"
  DB_PASS=$(sed -n 's#^DATABASE_URL=postgresql://[^:]*:\([^@]*\)@.*#\1#p' "$ENV_FILE")
fi
[ -n "$DB_PASS" ] || DB_PASS=$(openssl rand -base64 24 | tr -d '/+=' | cut -c1-24)

sudo -u postgres psql -v ON_ERROR_STOP=1 -q <<SQL
DO \$\$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${DB_USER}') THEN
    CREATE ROLE ${DB_USER} LOGIN PASSWORD '${DB_PASS}';
  ELSE
    ALTER ROLE ${DB_USER} PASSWORD '${DB_PASS}';
  END IF;
END
\$\$;
SQL

if sudo -u postgres psql -tAc "SELECT 1 FROM pg_database WHERE datname='${DB_NAME}'" | grep -q 1; then
  echo "   database ${DB_NAME} already exists - left alone"
else
  sudo -u postgres createdb -O "$DB_USER" "$DB_NAME"
  echo "   created ${DB_NAME}, owned by ${DB_USER}"
fi

say "secrets"
# Written straight into a 600 file: never echoed, so they are not in anyone's shell history
# or scrollback.
if [ -f "$ENV_FILE" ]; then
  echo "   $ENV_FILE already exists - left exactly as it is"
else
  umask 077
  cat > "$ENV_FILE" <<ENV
# Bardoli Pharma CRM - production. Generated by deploy/provision.sh.
# Nothing in here can be recovered from anywhere else. Keep the provider's backup.
NODE_ENV=production

# 4000 is nx-mot-backend, 4100 pratishtha-rent-api, 4200 lcq-api and 4300 is taken as well,
# so this app took the next free one. Check with  ss -tlnp | grep ':${APP_PORT} '
PORT=${APP_PORT}
API_PREFIX=/api/v1

DATABASE_URL=postgresql://${DB_USER}:${DB_PASS}@localhost:5432/${DB_NAME}?schema=public

# Changing either of these signs everybody out.
JWT_ACCESS_SECRET=$(openssl rand -hex 32)
JWT_REFRESH_SECRET=$(openssl rand -hex 32)
JWT_ACCESS_TTL=15m
JWT_REFRESH_TTL=7d
JWT_REFRESH_TTL_LONG=30d
JWT_ISSUER=bpa

LOGIN_MAX_ATTEMPTS=5
LOGIN_LOCK_MINUTES=15
BCRYPT_ROUNDS=12

# ${TRUST_PROXY}, because the DNS record for ${DOMAIN} is expected to be **proxied** (the
# orange cloud): the chain is visitor -> Cloudflare -> nginx -> this app, which is two
# proxies. At 1, req.ip would be Cloudflare for everybody - the login lockout would count
# the whole internet as one user and the audit trail would record one address for the whole
# office. Set it to 1 if the record is DNS only.
TRUST_PROXY=${TRUST_PROXY}

WEB_ORIGIN=https://${DOMAIN}
COOKIE_DOMAIN=${DOMAIN}
COOKIE_SECURE=true

# The WhatsApp gateway downloads media from this address itself, so it has to be the public
# one. Also what the logo URL is resolved against.
APP_BASE_URL=https://${DOMAIN}

UPLOADS_DIR=${UPLOADS_DIR}

# Seals the WhatsApp token in the database. NEVER change this once the token has been
# entered in Settings - it would make the saved token unreadable and it would have to be
# typed in again. The panel says so plainly when it finds one it cannot read.
SECRET_KEY=$(openssl rand -hex 32)

WHATSAPP_API_URL=https://surat.mitalinfosys.info/api/v1
WHATSAPP_DEVICE=

# Read by \`npm run db:seed\` only, and only on a database with no admin yet. Set these
# two, run the seed, sign in, change the password, then blank them again.
SEED_ADMIN_EMAIL=admin@bardolipharma.in
SEED_ADMIN_NAME=Agency Admin
SEED_ADMIN_PASSWORD=
ENV
  chmod 600 "$ENV_FILE"
  echo "   wrote $ENV_FILE (600, root)"
  echo "   NOTE: SEED_ADMIN_PASSWORD is empty. Put a password in it before step 4,"
  echo "         or the seed will refuse to create the first admin."
fi

say "done - nothing that was already running has been touched"
cat <<NEXT
Next, in order. deploy/README.md has the detail and the reasons:

  1. first admin    put a password in SEED_ADMIN_PASSWORD in ${ENV_FILE}
  2. build and start deploy/release.sh - it is what creates the tables and seeds
  3. nginx          ADD deploy/nginx-pharma.conf as one more site. Remove none.
  4. certificate    certbot --nginx -d ${DOMAIN}

Nothing of this app is listening yet.
NEXT
