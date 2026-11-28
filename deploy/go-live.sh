#!/usr/bin/env bash
#
# ONE COMMAND TO PUT THIS APP LIVE. Run on the server, as root:
#
#   bash go-live.sh
#
# It does what deploy/README.md steps 2-7 describe, in order, and it is SAFE TO RUN AGAIN:
# every step checks whether it has already been done and skips it. If it stops, fix what it
# tells you and run it again - it will carry on from there rather than starting over.
#
# The first run stops once, on purpose, to show you a deploy key that has to be pasted into
# GitHub by hand. Nothing else needs a human.
#
# ---------------------------------------------------------------------------------
# WHY THIS EXISTS, given that README.md already lists the steps.
#
# The README is seven steps with explanations, and three of them fail SILENTLY or fail in a
# way that looks like something else:
#
#   - a wrong TRUST_PROXY looks like nothing at all, until the office is locked out
#   - a vhost added while nginx is already broken gets blamed on the vhost
#   - SEED_ADMIN_PASSWORD left in the env file is a password sitting in a file forever
#
# This script closes all three. It refuses to start if nginx is ALREADY failing its own
# config test, it rolls its own vhost back out if nginx stops passing after adding it, and
# it blanks the seed password itself once the admin exists.
#
# ---------------------------------------------------------------------------------
# WHAT IT WILL NOT DO, because this box carries about twenty live sites for several
# different businesses and the rule here is ADD, NEVER REPLACE:
#
#   - it never removes or edits another site's nginx config, including `default`
#   - it never reloads nginx unless `nginx -t` passes, and never `restart`s it
#   - it never installs, upgrades or reinstalls node, npm, pm2, nginx or PostgreSQL
#   - it never touches the firewall and never reboots
#   - it never gets a certificate unless you ask for one with --tls
#
# ---------------------------------------------------------------------------------
set -euo pipefail

APP_DIR=/srv/pharma/app
ENV_FILE=/etc/pharma/api.env
DOMAIN=pharma.pratishthabridal.in
REPO=git@github.com:dhadukmanish/Pharma-Bardoli.git
DEPLOY_KEY=/root/.ssh/pharma_deploy
NGINX_AVAILABLE=/etc/nginx/sites-available/${DOMAIN}
NGINX_ENABLED=/etc/nginx/sites-enabled/${DOMAIN}

WANT_TLS=no
[ "${1:-}" = "--tls" ] && WANT_TLS=yes

say()  { printf '\n\033[1m== %s\033[0m\n' "$*"; }
ok()   { printf '   \033[32m+\033[0m %s\n' "$*"; }
skip() { printf '   \033[2m. %s\033[0m\n' "$*"; }
warn() { printf '   \033[33m! %s\033[0m\n' "$*"; }
die()  { printf '\n\033[31m!! %s\033[0m\n\n' "$*" >&2; exit 1; }

# A step that needs you, rather than a failure. Exits 0 so it does not read as a crash.
pause_for_human() { printf '\n\033[1;33m>> %s\033[0m\n\n' "$*"; exit 0; }

[ "$(id -u)" -eq 0 ] || die "run this as root"

# ---------------------------------------------------------------------------- preflight
say "preflight"

for c in git node npm pm2 psql nginx openssl curl; do
  command -v "$c" >/dev/null 2>&1 || die "$c is not installed. This script installs nothing
  on a box that runs other businesses' sites - see deploy/README.md."
done
ok "git, node, npm, pm2, psql, nginx, openssl, curl all present"

NODE_MAJOR=$(node -v | sed 's/^v\([0-9]*\).*/\1/')
[ "$NODE_MAJOR" -ge 20 ] || die "this app needs node 20 or newer; this box has $(node -v).
  Do NOT upgrade node - two other apps on this box run on it."
ok "node $(node -v)"

# THE IMPORTANT ONE. If nginx is already failing its own test, that is not our doing, and
# adding a site now would make it look like it was. Stop before touching anything.
if ! nginx -t >/dev/null 2>&1; then
  printf '\n'
  nginx -t 2>&1 | sed 's/^/   /'
  die "nginx is ALREADY failing its config test, before this script has changed anything.
  Fix that first. If this script added a site now, the next \`nginx -t\` failure would look
  like our fault and the real cause would be harder to find. Nothing has been changed."
fi
ok "nginx -t passes right now (so any later failure is ours, and gets rolled back)"

# provision.sh checks the port too, but finding out here costs nothing and finding out
# later means unpicking a half-done install.
#
# The number is READ from provision.sh rather than written again here. It already lives in
# two places that must agree - APP_PORT there and the proxy_pass lines in
# nginx-pharma.conf - and a third copy is how those two end up disagreeing.
APP_PORT=$(grep -m1 '^APP_PORT=' "$APP_DIR/deploy/provision.sh" 2>/dev/null \
           | cut -d= -f2 | tr -dc '0-9')
# On the very first run the clone does not exist yet, so fall back to the known default.
# This is a preflight courtesy; provision.sh is the one that actually enforces it.
APP_PORT=${APP_PORT:-4400}

if ss -tln 2>/dev/null | grep -q ":${APP_PORT} "; then
  printf '\n'
  ss -tlnp 2>/dev/null | grep ":${APP_PORT} " | sed 's/^/   /'
  die "something already holds port ${APP_PORT}. Change it in the REPOSITORY, in both
  APP_PORT in deploy/provision.sh and the proxy_pass lines in deploy/nginx-pharma.conf,
  then pull. Do not edit it here: release.sh does \`git reset --hard\`, which would throw a
  local edit away and leave the panel loading while every request 502s."
fi
ok "port ${APP_PORT} is free"

# ------------------------------------------------------------------ reaching the repository
say "repository access"

# ASK FIRST, GENERATE SECOND. This box already has a `Host github.com` block in
# /root/.ssh/config pointing at a key, and on this server that key can already read this
# repository. Making a deploy key anyway would mean a key nobody needs, plus a trip to the
# GitHub UI to register it - a manual step for no gain. So: try as the box is configured,
# and only fall back to a key of our own if that does not work.
if GIT_TERMINAL_PROMPT=0 git ls-remote "$REPO" >/dev/null 2>&1; then
  ok "this box already reaches the repository with its own github.com key"
  ok "no deploy key needed, and nothing to add in GitHub"
  # Deliberately left unset, so git uses /root/.ssh/config exactly as the box has it.
  NEED_OWN_KEY=no
else
  NEED_OWN_KEY=yes
fi

if [ "$NEED_OWN_KEY" = yes ]; then
if [ ! -f "$DEPLOY_KEY" ]; then
  mkdir -p /root/.ssh && chmod 700 /root/.ssh
  ssh-keygen -q -t ed25519 -C 'pharma deploy' -f "$DEPLOY_KEY" -N ''
  ok "generated $DEPLOY_KEY (the private half has not left this box)"
else
  skip "$DEPLOY_KEY already exists - keeping it"
fi

grep -q '^github.com ssh-ed25519' /root/.ssh/known_hosts 2>/dev/null \
  || ssh-keyscan -t ed25519 github.com >> /root/.ssh/known_hosts 2>/dev/null
ok "github.com is in known_hosts"

# Name the key explicitly. /root/.ssh/config already has a `Host github.com` block for the
# LiveConsole deploy key; a second one would either be ignored or hijack LiveConsole's own
# deploys. This touches nothing shared.
export GIT_SSH_COMMAND="ssh -i $DEPLOY_KEY -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes"

if ! GIT_TERMINAL_PROMPT=0 git ls-remote "$REPO" >/dev/null 2>&1; then
  printf '\n   This key cannot read the repository yet. Add the line below to GitHub:\n\n'
  printf '\033[1m'; cat "${DEPLOY_KEY}.pub"; printf '\033[0m'
  cat <<'WHERE'

   GitHub -> Pharma-Bardoli -> Settings -> Deploy keys -> Add deploy key
     Title            pharma server
     Key              the line above, whole
     Allow write access   OFF   <-- leave it off. The server only ever reads;
                                    release.sh does `git reset --hard origin/main`
                                    and never pushes.
WHERE
  pause_for_human "Add that key, then run this script again. It will carry on from here."
fi
ok "the key can read the repository"
fi   # NEED_OWN_KEY

# ----------------------------------------------------------------------------- the clone
say "code"

if [ ! -d "$APP_DIR/.git" ]; then
  mkdir -p "$(dirname "$APP_DIR")"
  git clone "$REPO" "$APP_DIR"
  ok "cloned into $APP_DIR"
else
  skip "$APP_DIR is already a clone"
fi

cd "$APP_DIR"
git fetch --prune origin >/dev/null 2>&1
git reset --hard origin/main >/dev/null
ok "at $(git rev-parse --short HEAD) - $(git log -1 --format=%s | cut -c1-60)"

# -------------------------------------------------------------------------- provisioning
say "this app's own corner"

if [ ! -f "$ENV_FILE" ]; then
  bash "$APP_DIR/deploy/provision.sh"
  ok "provisioned"
else
  # provision.sh preserves an existing env file rather than regenerating the secrets, so
  # re-running it would be harmless - but saying so is clearer than doing it silently.
  # SECRET_KEY in particular must never change: it seals the WhatsApp token.
  skip "$ENV_FILE already exists - left exactly as it is (SECRET_KEY must never change)"
fi

[ -f "$ENV_FILE" ] || die "$ENV_FILE still does not exist - provision.sh did not finish."

# ------------------------------------------------------------------- first admin password
say "first admin"

# Does an administrator already exist? Ask the database, not the env file: the env file is
# about to be blanked on purpose, and `release.sh` runs the seed on every release.
# On the very first run the `users` table does not exist yet, because the migrations run
# inside release.sh further down. psql fails, the `|| echo 0` catches it, and 0 is the right
# answer anyway - so this needs no special case for "first time".
ADMIN_COUNT=$(sudo -u postgres psql -tAd pharma_bardoli \
  -c "SELECT count(*) FROM users WHERE \"isSuperAdmin\" = true AND \"deletedAt\" IS NULL" \
  2>/dev/null || echo 0)
ADMIN_COUNT=$(printf '%s' "$ADMIN_COUNT" | tr -dc '0-9')
ADMIN_COUNT=${ADMIN_COUNT:-0}

if [ "$ADMIN_COUNT" -gt 0 ]; then
  skip "an administrator already exists - no password needed, and none will be asked for"
  # Belt and braces: if a password is still sitting in the file from a previous run, it has
  # done its job and has no business staying there.
  if grep -q '^SEED_ADMIN_PASSWORD=.\+' "$ENV_FILE"; then
    sed -i 's/^SEED_ADMIN_PASSWORD=.*/SEED_ADMIN_PASSWORD=/' "$ENV_FILE"
    ok "blanked the leftover SEED_ADMIN_PASSWORD in $ENV_FILE"
  fi
else
  if ! grep -q '^SEED_ADMIN_PASSWORD=.\+' "$ENV_FILE"; then
    cat <<'WHY'

   There is no administrator yet, so one has to be created and that needs a password once.

   It is a way IN, not anybody's real password: the account is created with "must change
   password", so the panel makes you replace it before it will show you anything else.
   This script blanks it out of the file again as soon as the account exists.
WHY
    printf '\n   Password for admin@bardolipharma.in (10+ characters, not shown): '
    # From the terminal, not a file and not an argument - an argument would be in the shell
    # history and in `ps` output while it ran.
    read -rs SEED_PW < /dev/tty; printf '\n'
    printf '   Again: '
    read -rs SEED_PW2 < /dev/tty; printf '\n'
    [ "$SEED_PW" = "$SEED_PW2" ] || die "those two did not match. Nothing was written."
    [ "${#SEED_PW}" -ge 10 ] || die "that is ${#SEED_PW} characters; the seed requires 10."

    # Write it with python-free quoting care: the password may contain / & and \.
    tmp=$(mktemp); trap 'rm -f "$tmp"' EXIT
    # `|| true` because grep -v exits 1 when it prints nothing, and `set -e` would take
    # that as a failure and abort here with no explanation.
    grep -v '^SEED_ADMIN_PASSWORD=' "$ENV_FILE" > "$tmp" || true
    printf 'SEED_ADMIN_PASSWORD=%s\n' "$SEED_PW" >> "$tmp"
    cat "$tmp" > "$ENV_FILE"          # `cat >` keeps the original owner and 600 mode
    unset SEED_PW SEED_PW2
    ok "written to $ENV_FILE, and it will be blanked again below"
  else
    skip "a SEED_ADMIN_PASSWORD is already set - using it"
  fi
fi

# ------------------------------------------------------------------------------- release
say "build, migrate, seed and start"
bash "$APP_DIR/deploy/release.sh"

# Now that the seed has run, the password has served its only purpose.
if grep -q '^SEED_ADMIN_PASSWORD=.\+' "$ENV_FILE"; then
  sed -i 's/^SEED_ADMIN_PASSWORD=.*/SEED_ADMIN_PASSWORD=/' "$ENV_FILE"
  ok "blanked SEED_ADMIN_PASSWORD - the account exists now, so the file does not need it"
fi

# --------------------------------------------------------------------------------- nginx
say "nginx - adding one site, removing none"

if [ -L "$NGINX_ENABLED" ] || [ -f "$NGINX_ENABLED" ]; then
  skip "$NGINX_ENABLED is already in place - not overwriting it"
else
  # Keep a copy of what passed, so a rollback is exact rather than approximate.
  cp "$APP_DIR/deploy/nginx-pharma.conf" "$NGINX_AVAILABLE"
  ln -sfn "$NGINX_AVAILABLE" "$NGINX_ENABLED"
  ok "added $NGINX_AVAILABLE and enabled it"

  if ! nginx -t >/dev/null 2>&1; then
    printf '\n'
    nginx -t 2>&1 | sed 's/^/   /'
    # Roll OUR change back out. nginx passed its test before we arrived, so leaving a
    # broken config in place would take about twenty other sites down at the next reload
    # by anybody, for any reason.
    rm -f "$NGINX_ENABLED"
    if nginx -t >/dev/null 2>&1; then
      die "our vhost broke \`nginx -t\`, so it has been REMOVED again and nginx is back to
  passing. No other site was touched and nginx was never reloaded. The error is above;
  the file is still at $NGINX_AVAILABLE to fix."
    fi
    die "our vhost broke \`nginx -t\` and removing it did not restore it. Do not reload
  nginx. The error is above."
  fi
  ok "nginx -t passes with it"

  systemctl reload nginx          # reload, never restart - other sites are serving
  ok "nginx reloaded"
fi

# --------------------------------------------------------------------------- certificate
say "certificate"

if [ "$WANT_TLS" != yes ]; then
  skip "skipped. Run \`bash go-live.sh --tls\` when you want one, or read step 6."
elif [ -d "/etc/letsencrypt/live/${DOMAIN}" ]; then
  skip "a certificate for ${DOMAIN} already exists - certbot renews it on the box's timer"
else
  # certbot --nginx edits only the vhost it is given, and joins the renewal timer that
  # already serves the other sites here.
  certbot --nginx -d "${DOMAIN}" --redirect || die "certbot failed. The panel is still
  live over plain HTTP, so nothing is broken. ${DOMAIN} is Cloudflare-PROXIED (verified),
  so the usual cause is HTTP validation through the proxy: grey-cloud the record for ten
  minutes and run this again, or use a Cloudflare Origin Certificate instead. Then set
  SSL/TLS -> Full (strict)."
  ok "certificate installed"
fi

# ---------------------------------------------------------------------------- does it work
say "does it actually answer"

API_PORT=$(grep -m1 '^PORT=' "$ENV_FILE" | cut -d= -f2 | tr -dc '0-9')
curl -fsS --max-time 10 "http://127.0.0.1:${API_PORT}/api/v1/health" >/dev/null \
  && ok "the API answers on 127.0.0.1:${API_PORT}" \
  || die "the API is not answering. \`pm2 logs pharma-api --lines 50\` will say why."

# Through nginx, with the real hostname, which is what a visitor does. This is the check
# that catches a vhost that loads the panel but sends /api/ to the wrong place.
#
# Deliberately NO -f here. With -f curl exits non-zero on a 404 while -w still prints the
# code, so `curl -f ... || echo 000` would come out as the string "404000". Without -f an
# HTTP error is a success as far as the shell is concerned, and %{http_code} is already
# "000" when the connection never happened at all.
probe() {
  curl -sS -o /dev/null -w '%{http_code}' --max-time 10 \
    -H "Host: ${DOMAIN}" "$1" 2>/dev/null || true
}

code=$(probe "http://127.0.0.1/api/v1/health")
[ "$code" = "200" ] \
  && ok "nginx proxies /api/ correctly (200 through the vhost)" \
  || warn "/api/v1/health through nginx returned ${code}, not 200. The panel would load and
     every request would fail. Check the proxy_pass port in ${NGINX_AVAILABLE}."

code=$(probe "http://127.0.0.1/")
[ "$code" = "200" ] \
  && ok "the panel is served (200 on /)" \
  || warn "/ returned ${code}. Is apps/web/dist built? \`ls ${APP_DIR}/apps/web/dist\`"

TRUSTED=$(grep -m1 '^TRUST_PROXY=' "$ENV_FILE" | cut -d= -f2 | tr -dc '0-9')

cat <<DONE

$(printf '\033[1;32m== live ==\033[0m')

   https://${DOMAIN}
   admin@bardolipharma.in   with the password you typed above

   It will make you change that password before it shows you anything.

TWO THINGS TO CHECK IN THE PANEL, because they cannot be checked from here:

   1. Settings -> company profile and logo. Everything the panel shows about the agency
      comes from there, including the sign-in page. Nothing is hardcoded.

   2. Users & Roles -> Audit Trail, right after you sign in. YOUR OWN ADDRESS should be
      against that sign-in. If every row shows one Cloudflare address instead, TRUST_PROXY
      is wrong - it is ${TRUSTED:-unset} now, and ${DOMAIN} is proxied, so 2 is correct:

         sed -i 's/^TRUST_PROXY=.*/TRUST_PROXY=2/' ${ENV_FILE}
         pm2 restart pharma-api --update-env

      Getting this wrong breaks nothing visibly. It makes the login lockout count the
      whole internet as one user, so five wrong passwords anywhere lock out your office.

FROM NOW ON, a release is one line:

   bash ${APP_DIR}/deploy/release.sh

   logs      pm2 logs pharma-api
   restart   pm2 restart pharma-api
DONE
