# Putting the Bardoli Pharma panel live

Written for whoever is at the keyboard with the server password. **Every command here is
run by you, in your own terminal.** Nothing in this folder needs an agent, and the agent
cannot do it: it has no SSH credentials for this box and should not be given any.

---

## The thing to understand before touching anything

**This server is not empty. It carries about twenty live sites**, and they belong to
several different businesses:

```
pratishthabridal.com          rent.pratishthabridal.in     ← the Rent ERP
portal.pratishthabridal.in    ck.pratishthabridal.in       ← Keshav Trading
quote.pratishthabridal.in     ← the LiveConsole quotation panel
md.pratishthabridal.in        studio.pratishthabridal.in
adeshstar.com                 admin.namanjewels.in
lms.divyeshsarvaiya.com       tathastuinternational.com    …and more
```

What is already installed and in use:

| | |
|---|---|
| Host | `213.210.37.67`, hostname `mail`, Ubuntu 24.04 |
| Node | **20.18.1** — new enough for this app. Do not change it. |
| npm | 10.8.2 |
| PM2 | **7.0.1, running as root**, with `nx-mot-backend`, `pratishtha-rent-api` and `lcq-api` |
| PostgreSQL | **16**, cluster `main`, port 5432 |
| nginx | ~20 sites in `sites-enabled`, ports 80 and 443 in use |
| Ports | 4000 `nx-mot-backend`, 4100 `pratishtha-rent-api`, 4200 `lcq-api`, 4300 in use too — **this app takes 4400** |

So this is not a provisioning job. **It is adding one more site to a working server**, and
the rule for every step below is: *add, never replace.*

Five things would take other people's sites down, and none of them is necessary:

- **Do not `rm` anything in `/etc/nginx/sites-enabled`**, including `default`.
- **Do not upgrade or reinstall node, npm or pm2.** Three other apps run on them.
- **Do not install a second PostgreSQL.** The 16 that is there is fine.
- **Do not reboot**, however insistently `apt` asks. Twenty sites go down with it.
- **Do not enable or change the firewall.** Whatever is there is already letting those
  sites work.

`provision.sh` is written to refuse rather than do any of that, but it cannot stop you
typing them yourself.

---

## The short way: one command

Steps 1 to 7 below are the explanation. If you just want it live, `go-live.sh` does all of
them in order, and **it is safe to run again** — every step checks whether it is already
done and skips it. If it stops, fix what it says and run it again; it carries on from where
it got to rather than starting over.

**There is a chicken-and-egg to get past first.** `go-live.sh` lives *in* the repository,
the repository is **private**, and a private repository cannot be read until its deploy key
exists. So the key and the clone are done by hand, once — about four commands — and
`go-live.sh` takes over from there and does everything else.

> Do not try to `curl` the script from `raw.githubusercontent.com`. On a private repository
> that returns 404, not the file.

```bash
ssh root@213.210.37.67

# 0. the one unknown - this must come back EMPTY
ss -tlnp | grep ':4400 '

# 1. a deploy key for this app, generated here so the private half never travels
mkdir -p /root/.ssh && chmod 700 /root/.ssh
ssh-keygen -t ed25519 -C 'pharma deploy' -f /root/.ssh/pharma_deploy -N ''
ssh-keyscan -t ed25519 github.com >> /root/.ssh/known_hosts
cat /root/.ssh/pharma_deploy.pub
```

Paste that `ssh-ed25519 …` line into **GitHub → Pharma-Bardoli → Settings → Deploy keys →
Add deploy key**, titled `pharma server`, with **Allow write access OFF** — the server only
ever reads, and `release.sh` does `git reset --hard origin/main` rather than pushing.

```bash
# 2. clone it
mkdir -p /srv/pharma
GIT_SSH_COMMAND='ssh -i /root/.ssh/pharma_deploy -o IdentitiesOnly=yes' \
  git clone git@github.com:dhadukmanish/Pharma-Bardoli.git /srv/pharma/app

# 3. everything else
bash /srv/pharma/app/deploy/go-live.sh
```

`go-live.sh` notices the key and the clone are already there and skips straight to
provisioning. Add `--tls` when you want the certificate too: `bash …/go-live.sh --tls`.

`GIT_SSH_COMMAND` names the key explicitly instead of adding to `/root/.ssh/config`, which
already has a `Host github.com` block for the LiveConsole deploy key — a second one would
either be ignored or hijack LiveConsole's own deploys.

### What it does that the manual steps do not

Three of the steps below fail *silently* or fail in a way that points at the wrong thing.
`go-live.sh` closes all three:

| | |
|---|---|
| **It refuses to start if `nginx -t` is already failing** | before it has changed anything. Otherwise the next failure looks like our vhost's fault and the real cause gets harder to find. |
| **It rolls its own vhost back out** if nginx stops passing after adding it | and only then gives up — so a mistake in our config cannot leave twenty other sites one reload away from going down. It never reloads nginx unless `nginx -t` passes, and never `restart`s it. |
| **It blanks `SEED_ADMIN_PASSWORD` itself** once the admin account exists | so the password does not sit in a file forever because somebody forgot step 3. It asks for the password on the terminal, never as an argument — an argument would be in the shell history and in `ps` output while it ran. |

It also ends by checking the two things that actually tell you it worked: `/api/v1/health`
**through nginx with the real hostname** (which catches a vhost that loads the panel but
sends `/api/` to the wrong place), and that `/` serves the panel.

It installs nothing, upgrades nothing, and touches no other site's config.

---

## 1. Point the name at the box

`pharma.pratishthabridal.in` must be an **A record to `213.210.37.67`**.

**This was checked from outside on 2026-11-28 and it is already set up correctly** — you do
not have to look anything up in Cloudflare for this step:

```
pharma.pratishthabridal.in -> 104.21.74.13, 172.67.152.175   (Cloudflare)
pratishthabridal.in NS     -> imani.ns.cloudflare.com, bryce.ns.cloudflare.com
curl -H 'Host: pharma.pratishthabridal.in' http://213.210.37.67/
   -> HTTP/1.1 404 Not Found, Server: nginx/1.24.0 (Ubuntu)
```

Three things that confirms, all of which were open questions until now:

1. **The record is PROXIED (orange cloud)** — it answers on Cloudflare's own addresses, not
   on `213.210.37.67`. So `TRUST_PROXY=2` is correct and `provision.sh` needs no edit.
2. **Cloudflare reaches the origin.** Through Cloudflare the domain returns the *same* 404 as
   the origin does directly. A wrong or missing origin IP would be a 522, not a 404.
3. **The 404 is the expected answer, not a fault.** nginx has no vhost for this host yet, so
   it falls through to `default`. Step 5 is what makes it serve the panel.

That leaves two Cloudflare settings, both of which matter *because* it is proxied:

| | |
|---|---|
| **The certificate** | `certbot --nginx` proves the domain over HTTP, through Cloudflare. It usually works; if it fails, set the record to **DNS only** for ten minutes, run certbot, then switch the proxy back on. The alternative is a Cloudflare **Origin Certificate**, which never needs renewing and suits a site that is always proxied — which this one is. |
| **SSL/TLS mode** | **Full (strict)** once step 6 has put a real certificate on the origin. On *Flexible*, Cloudflare talks plain HTTP to this server, which is both insecure and a way to end up debugging a login that will not stick. |

For the record, so nobody has to re-derive it if the DNS ever changes: proxied means
visitor → Cloudflare → nginx → app, which is **two** proxies, hence `TRUST_PROXY=2`. If the
record is ever switched to DNS only, that becomes **1**. At the wrong number `req.ip` is the
proxy's for every visitor — the login lockout counts the whole internet as one user, and
every audit row carries the same address. Nothing looks broken.

And one that only shows up later: **the WhatsApp gateway downloads the agency logo from
this domain**, so it comes through Cloudflare like any other visitor. Bot Fight Mode or
"Under Attack" would block it.

## 2. Put the code on the box

This comes first because every script below lives in the repository.

The repository is private, so the server needs its own read-only key. Generate it **on the
server**, so the private half never travels.

```bash
ssh-keygen -t ed25519 -C 'pharma deploy' -f /root/.ssh/pharma_deploy -N ''
ssh-keyscan -t ed25519 github.com >> /root/.ssh/known_hosts
cat /root/.ssh/pharma_deploy.pub
```

Put that public line into GitHub → the repository → **Settings → Deploy keys → Add deploy
key**, with *Allow write access* **off**. Then clone:

```bash
mkdir -p /srv/pharma
GIT_SSH_COMMAND='ssh -i /root/.ssh/pharma_deploy -o IdentitiesOnly=yes' \
  git clone git@github.com:dhadukmanish/Pharma-Bardoli.git /srv/pharma/app
```

> `/root/.ssh/config` already has a `Host github.com` block for the LiveConsole deploy key.
> Do not add a second one — that block is shared. The `GIT_SSH_COMMAND` above names this
> app's key explicitly instead, which is why it is written that way.

## 3. Prepare this app's own corner

```bash
bash /srv/pharma/app/deploy/provision.sh
```

It creates `/var/lib/pharma/uploads`, `/var/log/pharma`, a `pharma` role and
`pharma_bardoli` database inside the **existing** PostgreSQL 16, and `/etc/pharma/api.env`
with freshly generated secrets. It installs nothing and changes nothing shared. If it finds
node older than 20, or something already on port 4400, it stops and explains.

**The secrets are generated on the box and never printed.** Two deserve respect:

- `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` — changing either signs everybody out.
- `SECRET_KEY` — **never change this.** It is the key the WhatsApp token is sealed with.
  Change it and the saved token becomes unreadable and has to be typed in again. The panel
  says so plainly rather than failing quietly.

### Set the first admin password

`provision.sh` leaves `SEED_ADMIN_PASSWORD` **empty** on purpose, so a password is never
sitting in a file by default. Put one in before the next step:

```bash
nano /etc/pharma/api.env          # set SEED_ADMIN_PASSWORD=<at least 10 characters>
```

The account is created with *must change password*, so this is a one-time way in rather
than anybody's password. **Blank it again after you have signed in and changed it.**

## 4. Build and start

```bash
bash /srv/pharma/app/deploy/release.sh
```

Fetches `main`, installs, applies the migrations (this is what creates the tables), runs
the seed (49 permissions, four roles, the agency row, the first admin), builds the API and
the panel, then starts the API in the pm2 that already runs the other three and asks it for
its health endpoint.

Nothing is reachable from outside yet. `pm2 list` should now show four apps.

> The seed is safe to run on every release and does so — it reconciles the permission
> catalog, which is the point when a release adds a module. It never rewrites a password
> that already exists, and it creates **no** doctors, schemes or sales. The sample data is a
> separate command (`npm run db:seed:demo`) that refuses to run with `NODE_ENV=production`.

## 5. nginx — add one site, remove none

```bash
cp /srv/pharma/app/deploy/nginx-pharma.conf \
   /etc/nginx/sites-available/pharma.pratishthabridal.in
ln -sfn /etc/nginx/sites-available/pharma.pratishthabridal.in /etc/nginx/sites-enabled/

nginx -t          # MUST pass before the next line. If it fails, fix it and test again.
systemctl reload nginx
```

`nginx -t` is not a formality here: a reload with a broken config on this box affects every
site on it. `reload`, not `restart`, for the same reason.

It is worth reading an existing site first and matching its shape — whoever set this box up
has a house style:

```bash
cat /etc/nginx/sites-enabled/quote.pratishthabridal.in
```

## 6. The certificate

```bash
certbot --nginx -d pharma.pratishthabridal.in --redirect
```

`certbot` is already installed and already renewing certificates for the other sites, so
this adds one more to the same timer. If it fails, see the Cloudflare note in step 1.

Afterwards set **SSL/TLS → Overview → Full (strict)** in Cloudflare.

## 7. Check the things that actually break

First, that nothing else broke:

```bash
curl -I https://quote.pratishthabridal.in
curl -I https://rent.pratishthabridal.in
pm2 list
```

Then this app, in a browser:

1. `https://pharma.pratishthabridal.in` — the panel loads and you can **sign in** with
   `admin@bardolipharma.in` and the password you set in step 3. If the page loads but the
   login fails, it is the cookie: `COOKIE_SECURE=true` needs https and `COOKIE_DOMAIN` must
   match the host.
2. It will immediately ask you to **set a new password**. That is correct — do it, then
   blank `SEED_ADMIN_PASSWORD` in `/etc/pharma/api.env`.
3. **Settings → Company & logo** — fill in the agency details and upload the logo. Check the
   logo then appears in the sidebar *and on the sign-out page*.
4. **Settings → WhatsApp** — enter the gateway number and token, press **Check connection**,
   then **Send test** to your own phone.
5. **Users & Roles** — create the real accounts. Link each MR's account to their
   salesperson row, or they will see every doctor instead of their own.

And the two that are easy to get wrong, from the command line:

```bash
# The logo must be fetchable with no session at all - it is on the sign-in page.
curl -I https://pharma.pratishthabridal.in/uploads/branding/<the-logo-file>.svg

# Is the visitor's own address getting through? Sign in, then look at your own row in
# the Audit Trail. It should be your address, not a Cloudflare one.
grep TRUST_PROXY /etc/pharma/api.env
```

If the audit trail shows a Cloudflare address:

```bash
sed -i 's/^TRUST_PROXY=.*/TRUST_PROXY=2/' /etc/pharma/api.env   # or 1 if DNS only
pm2 reload pharma-api --update-env
```

This matters more than it looks. With every visitor sharing one address, five wrong
passwords from anywhere lock out the whole office, and the audit trail stops being able to
answer who did what from where.

---

## Afterwards

**A new release**, once the client has pushed to `main`:

```bash
bash /srv/pharma/app/deploy/release.sh
```

**Logs:**

```bash
pm2 logs pharma-api
tail -f /var/log/nginx/pharma.error.log
```

**Backups.** The provider's weekly snapshot covers the whole box, and that box now carries
twenty businesses. What cannot be rebuilt from this repository is `/etc/pharma/api.env`,
the database, and `/var/lib/pharma/uploads`. Weekly is thin for a scheme register being
typed in by hand; a nightly `pg_dump` into `/var/backups` is worth adding once the panel is
in daily use — and worth checking whether the other apps on this box already have one,
since the same script could cover all of them.

**One pm2 instance, on purpose.** `ecosystem.config.cjs` runs a single process in fork
mode, like its three neighbours. The WhatsApp outbox worker lives inside the API, so two
processes would be two workers sending the same doctor the same message twice. **Do not add
`instances`.**

**Port 4400.** 4000 is `nx-mot-backend`, 4100 `pratishtha-rent-api`, 4200 `lcq-api` and 4300
is taken as well. It is written in exactly two places: `APP_PORT` at the top of
`provision.sh`, which is what puts `PORT` into `/etc/pharma/api.env`, and the two
`proxy_pass` lines in `nginx-pharma.conf`. Change one and not the other and the panel loads
while every request 502s. Check what is free with `ss -tlnp | grep ':4400 '`.

**If the dev machine's data ever has to come over.** The development machine runs
PostgreSQL **18** and this server runs **16**, so a normal dump will not load. Take it as
plain `INSERT` statements instead:

```bash
# On the Windows machine, in the project folder
"/c/Program Files/PostgreSQL/18/bin/pg_dump" \
  --dbname=postgresql://postgres:postgres@localhost:5432/bardoli_pharma \
  --data-only --column-inserts --no-owner --no-privileges \
  --exclude-table=public._prisma_migrations \
  --exclude-table=public.refresh_tokens \
  --exclude-table=public.audit_logs \
  | sed '/^SET transaction_timeout/d' > pharma-data.sql
```

`_prisma_migrations` must be excluded — `release.sh` already ran `migrate deploy` and that
table has a row per migration; inserting them again fails on the primary key and, because
the load is one transaction, throws the whole import away. The `sed` removes a line
`pg_dump` 18 writes that PostgreSQL 16 does not understand, which would fail the same way.
Then on the server:

```bash
sudo -u postgres psql -d pharma_bardoli -v ON_ERROR_STOP=1 --single-transaction <<'EOF'
SET session_replication_role = replica;
\i /tmp/pharma-data.sql
EOF
pm2 restart pharma-api
```

`session_replication_role = replica` switches foreign-key checks off for that one
transaction, so the order the tables are inserted in does not matter. **The WhatsApp token
does not survive the move** — it is sealed with the development machine's `SECRET_KEY`.
Enter it again in Settings; the panel says so when it finds one it cannot read.
