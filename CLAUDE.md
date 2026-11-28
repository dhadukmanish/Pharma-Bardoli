# Bardoli Pharma Agency — Doctor Scheme & Sales CRM

> **Written for:** future Claude Code sessions on this repo. Read this file first and you
> should not need to re-read the mockup, the LiveConsole Quote source, or re-ask the client
> any settled question. Everything below is decided, not up for re-litigation.

Client: Bardoli Pharma Agency (Bardoli, Gujarat). **The client writes in Gujarati — reply in
Gujarati** (Gujarati script, English technical terms kept as-is, the way they write).

| | |
|---|---|
| Repo | `https://github.com/dhadukmanish/Pharma-Bardoli.git` (private) |
| Live domain | `pharma.pratishthabridal.in` → A `213.210.37.67` |
| Local path | `c:\Dhaval Bhai\Pharma` |
| Status | **Phases 0–7 done** — the app runs end to end: sign in, masters, scheme joins, sales entry, dashboard. Phase 8 next (Settings + WhatsApp). |

## The one source of requirements

`bardoli mockup final.html` — a 1385-line static Tailwind 3 mockup (CDN Tailwind, Font
Awesome, all data in JS arrays). It is **the requirement spec, not code to reuse**. Read it
only if you need a layout detail; the modules and fields are summarised below.

Nothing else was supplied by the client. Do not invent business rules beyond this file and
the decisions below — ask instead.

## Locked decisions — do not re-ask

| | |
|---|---|
| UI | **DaisyUI 5** + **Tailwind CSS 4**. The `daisyui` skill is installed at `~/.claude/skills/daisyui` (68 components, markdown only). Use it. |
| Database | **PostgreSQL** + Prisma |
| Auth | **Full RBAC** — Admin / Manager / Salesperson, per-role permission matrix |
| Invoices | **Multi-item** (`Sale` + `SaleItem`), auto invoice number per financial year |
| WhatsApp | Port LiveConsole Quote's module. **Same Mital Infosys gateway, new token/device for Pharma** entered in Settings |
| Dynamic | Company profile, logo, WhatsApp config + message templates, and every master — all editable in the UI, nothing hardcoded |

### Why not shadcn/ui

The client chose DaisyUI over shadcn. That rules out the UI half of the `erp-boilerplate`
skill (§6 theme, §7 shadcn components) — those are Tailwind 3 + Radix. **Backend, schema,
RBAC, auth and `packages/*` from that skill are still the blueprint.** Do not mix in Radix
or shadcn components.

DaisyUI gives CSS classes only, no JS behaviour. Modal, drawer, tabs, table, stat, progress
and dropdown are all plain CSS — no component library needed. The one gap was a **searchable
combobox**, now built: `apps/web/src/components/Combobox.tsx`, ~200 lines over DaisyUI's own
dropdown classes, with type-to-filter, arrow/Enter/Escape, scroll-into-view and a proper
`combobox`/`listbox` + `aria-activedescendant` pair. Use it for any picker that will grow past
a couple of dozen rows; do not add a combobox library.

One mechanical detail inside it worth not "fixing": options commit on `onMouseDown`, not
`onClick`, because the document-level mousedown listener that closes the popup would otherwise
fire first and the click would never land.

## Two reference codebases

**`c:\Dhaval Bhai\LiveConsole Quote`** — the client's other, working app, on the same server,
same npm-workspaces shape. Port from it, don't re-derive:

| What | Where |
|---|---|
| WhatsApp module (client, service, controller, routes, zod schema) | `apps/api/src/modules/whatsapp/` |
| Outbox worker | `apps/api/src/lib/whatsappWorker.ts` |
| Deploy scripts — copy the shape exactly | `deploy/` (`provision.sh`, `release.sh`, `ecosystem.config.cjs`, `nginx-quote.conf`, `README.md`) |
| Prisma conventions (uuid PKs, `@@map` snake_case, soft delete, audit) | `apps/api/prisma/schema.prisma` |

Its UI is shadcn/Radix + Tailwind 3 — **do not port any of `apps/web`**, including
`components/settings/WhatsAppCard.tsx`. Rebuild those screens in DaisyUI.

**`~/.claude/skills/erp-boilerplate/SKILL.md`** — 874 lines, the backend/RBAC blueprint
(Organization, Branch, User, Role, Permission, RolePermission, UserRole, RefreshToken,
PasswordResetToken, AuditLog, NumberSequence, CompanySetting, SystemSetting; JWT + refresh
rotation with `tokenVersion`; the typed RBAC catalog in `packages/types/src/rbac.ts`).
Follow §2–§5 and §8–§11. Skip §6–§7 (shadcn).

## Stack and version constraints

```
apps/api    Express 4 + Prisma 5.22 + PostgreSQL + zod 4
apps/web    React 18 + Vite 6 + TanStack Query 5 + React Router 7 + Tailwind 4 + DaisyUI 5
packages/types    DTOs, enums, the RBAC catalog (source of truth for permissions)
packages/shared   module registry, scheme progress, format helpers used by both sides
```

**The server runs Node 20.18.1 and it must not be upgraded** (two other businesses' apps run
on it). Every version above was chosen against that ceiling:

- **Vite 6**, not 7 — Vite 7 needs Node ≥ 20.19; Vite 6 allows `^20.0.0`. Vite 5 also runs
  but carries unpatched dev-server path-traversal advisories, and the dev server runs on the
  client's own machine.
- **zod 4** and **React Router 7** — the 3.x and 6.x lines have no patched release for a
  high-severity DoS and two moderate advisories respectively. Both majors were taken in
  Phase 0, before any code depended on them, which cost nothing; zod 4 needed no code change.
- Tailwind 4 needs Node ≥ 20 ✅ · Prisma 5.22 is what LiveConsole proved on this box.

`npm audit` is at **0 vulnerabilities**. Keep it there — check it after adding a dependency.

**`npm ci` on the server prints an EBADENGINE warning. It is expected — do not act on it.**
Two packages in the tree declare `node: "^20.19.0 || ^22.13.0 || >=23.5.0"`, which 20.18.1
does not satisfy:

```
@tailwindcss/oxide-wasm32-wasi      ^20.19.0 || ^22.13.0 || >=23.5.0
@napi-rs/wasm-runtime               (bundled inside it)
```

It does not break the build, for three separate reasons, each checked in `package-lock.json`:

1. `oxide-wasm32-wasi` is `"optional": true` — npm *skips* an optional dependency whose
   engine, `os` or `cpu` does not match, which is what optional dependencies are for.
2. It is only the **WASM fallback**. The server is Ubuntu x64/glibc, so Tailwind uses
   `@tailwindcss/oxide-linux-x64-gnu` (`os: linux`, `cpu: x64`, `libc: glibc`), which is in
   the lockfile and carries no engine restriction.
3. `engine-strict` is `false` — no `.npmrc` in the repo or at user level sets it — so an
   engine mismatch is a warning, never a failure.

Both are also `"dev": true`, i.e. build-time only; nothing is loaded at runtime.

Caveat worth keeping honest: this is **read off the lockfile, not proven by a build on
20.18.1**. The release rehearsal ran on the dev machine's Node 24 because no version manager
is installed here and installing one was out of scope. The reasoning is solid, but if the
build ever does fail on the server at Tailwind, this is the first place to look — and the fix
is to pin `@tailwindcss/oxide-linux-x64-gnu` explicitly, not to upgrade the server's node.

**Install scripts are blocked on this machine.** `npm install` warns and skips them unless the
package is listed in root `package.json` → `allowScripts`. Prisma (query engine) and esbuild
(platform binary) genuinely need theirs. If an install warns about a pending script, decide
whether that package really needs it before adding it — do not allow scripts wholesale.

Tailwind 4 is **CSS-first**: there is no `tailwind.config.ts`. One stylesheet with
`@import "tailwindcss";` then `@plugin "daisyui";`. Do not write a Tailwind 3 config.

## Data model

Generic models come from `erp-boilerplate` §2 unchanged. Pharma adds:

| Model | Fields |
|---|---|
| `Salesperson` | name, mobile, zone, `userId?` (links to a login), isActive |
| `Doctor` | name, clinic, area, mobile, salespersonId, isActive |
| `Scheme` | name, targetAmount, details, **startDate, endDate**, isActive |
| `DoctorScheme` | doctorId, schemeId, joinedAt, **openingAmount**, status |
| `Medicine` | name, pcs (packing text), mrp, netRate, isActive |
| `Sale` | invoiceNo, date, doctorId, salespersonId, remark, netTotal |
| `SaleItem` | saleId, medicineId, qty, mrp, netRate, lineTotal |

### Three business rules the mockup gets wrong — fix, don't copy

1. **`achieved` is never stored.** Derive it: `SUM(SaleItem.lineTotal)` for that doctor,
   restricted to the chosen scheme's `startDate`–`endDate`, plus `DoctorScheme.openingAmount`
   for business carried over from before the system. The mockup stores it as a mutable field
   and its own seed data contradicts itself (Dr. 2 shows ₹75,000 achieved against ₹31,000 of
   ledger). A stored total drifts the first time a sale is edited or deleted.
2. **Schemes need a validity window.** The mockup says "FY 2026-27 target" but carries no
   dates, so there is nothing to scope the achieved total to. Hence `startDate` / `endDate`.
3. **Invoice numbers come from `NumberSequence`**, per prefix + fiscal year, allocated inside
   the same transaction as the sale. The mockup uses `'INV-' + (1001 + sales.length)`, which
   repeats a number as soon as anything is deleted.

## Modules (nav order, from the mockup)

1. **Dashboard** — 4 KPI stats (Total Scheme Sales, Enrolled Doctors, Active Schemes, Targets
   Achieved `n/total`); then doctors grouped by salesperson, each a card with chosen scheme,
   `achieved / target`, a progress bar, and remaining-vs-"Reward Unlocked"; each group header
   shows that salesperson's rolled-up total and percentage. Two filters: salesperson, scheme.
   (The mockup banded the bar into three colours at 0 / 50 / 100%. Built as two states
   instead — see "The dashboard is a KPI row and a meter list" below for why.)
2. **Account Master** — three tabs: Salesperson (name, mobile, zone, assigned-doctor count) ·
   Doctor (name, clinic, area, mobile, assigned salesperson, chosen scheme; searchable) ·
   Scheme Master (name, target, details, joined-doctor count)
3. **Medicine Master** — name, pcs, MRP, net rate; searchable; delete
4. **Dr. Chosen Scheme** — join a doctor to a scheme, with the target + details previewed
   before saving; register table of all joins
5. **Sales Entry** — pick doctor (shows their scheme as a hint), then add medicine rows:
   choosing a medicine auto-fills MRP (read-only) and net rate (editable, defaults from the
   master); qty × net rate = line total; invoice-level remark; running net total; save →
   invoice stored and the doctor's progress moves. Below it, the sales ledger.
6. **Settings** — company profile · logo upload · WhatsApp config + templates
7. **Users & Roles** — team list, role assignment, RBAC permission matrix

Money is INR, formatted `en-IN` (`₹3,15,000`). Use tabular numerals in tables.

## WhatsApp

Gateway: **Mital Infosys**, `https://surat.mitalinfosys.info/api/v1` — form-urlencoded,
`token` + `device` identify the sender, replies are JSON with an `ok` flag. `POST /send`
(`to`, `message`, `url` for media), `GET /balance`, `GET /status`. Media is attached **by
public URL** — the gateway downloads it itself, so `APP_BASE_URL` must be publicly reachable.

Port the design as-is:

- Config is one row in `settings` keyed `whatsapp`, value JSON: `enabled`, `apiUrl`, `token`,
  `device`, `template`, plus whatever notification numbers and templates Pharma needs.
- **The token is encrypted at rest with `SECRET_KEY` and never sent to the browser.** An
  empty `token` in a save means "keep the stored one". The UI must say so plainly when it
  finds a token it cannot decrypt (`SECRET_KEY` changed).
- Sending goes through a `WhatsappMessage` outbox: `PENDING | SENT | FAILED | CANCELLED`,
  `attempts`, `nextAttemptAt` (retry backoff), `dedupeKey` unique per org so a repeated
  trigger queues once, `providerMessageId`, `error`, `sentAt`.
- A worker inside the API process drains it on a timer. **Exactly one PM2 instance, fork
  mode** — two processes means two workers and every message sent twice. Never add
  `instances` to the ecosystem config.
- Routes are admin-only. The token spends the agency's credits; a salesperson has no business
  reading or changing it.
- Audit the config change but **never log the token, not even encrypted** — people read the
  audit trail.

Intended triggers (not in the mockup, agreed with the client): progress update to a doctor,
congratulations when a target is reached, daily/weekly summary to a salesperson. All message
text comes from editable templates in Settings.

## The server — read before touching deployment

`213.210.37.67`, hostname `mail`, Ubuntu 24.04, 7.8 GB RAM. **It carries ~19 live sites for
several different businesses** (pratishthabridal.com, rent.pratishthabridal.in,
ck.pratishthabridal.in, quote.pratishthabridal.in, adeshstar.com, admin.namanjewels.in and
more). The rule for every deployment step is **add, never replace.**

Already installed and in use — **do not change any of it**:

| | |
|---|---|
| Node | 20.18.1 · npm 10.8.2 — two other apps run on these |
| PM2 | 7.0.1, as root, already running `nx-mot-backend`, `pratishtha-rent-api`, `lcq-api` |
| PostgreSQL | 16, cluster `main`, port 5432 |
| nginx | ~19 vhosts in `sites-enabled`, ports 80 + 443 |
| Ports taken | 4000 nx-mot · 4100 rent-api · 4200 lcq-api · 4300 something |

Never, on this box: `rm` anything in `sites-enabled` (including `default`) · upgrade or
reinstall node/npm/pm2 · install a second PostgreSQL · reboot, however much `apt` asks ·
touch the firewall · reload nginx after `nginx -t` failed · `systemctl restart nginx`
(reload, never restart).

**Claude has no SSH credentials for this box and must not be given any.** Deployment commands
are run by the client in their own terminal. Our job is to write `deploy/` and the README
they follow.

### This app's corner (mirror LiveConsole's layout)

```
/srv/pharma/app              the git clone
/etc/pharma/api.env          secrets, 600, generated on the box, never printed
/var/lib/pharma/uploads      logo and any uploads, outside the repo
/var/log/pharma              pm2 logs
pm2 app name                 pharma-api
db / role                    pharma_bardoli / pharma, inside the existing PG 16
nginx site                   /etc/nginx/sites-available/pharma.pratishthabridal.in
```

**Port: propose 4400.** 4000/4100/4200/4300 are taken. It is unverified — the client must run
`ss -tlnp | grep ':4400 '` first. It is written in exactly two places that must agree:
`APP_PORT` in `deploy/provision.sh` and the `proxy_pass` lines in the nginx conf. Change one
and not the other and the panel loads while every request 502s.

### Before the first deploy — one measured, one for the client, one for later

1. **`pharma.pratishthabridal.in` IS Cloudflare-proxied — verified 2026-11-28, from outside,
   so `TRUST_PROXY=2` is correct and `provision.sh` needs no edit.** The name answers on
   Cloudflare's own addresses (104.21.74.13, 172.67.152.175) and not on `213.210.37.67`; the
   zone is on `imani`/`bryce.ns.cloudflare.com`. `curl -H 'Host: pharma.pratishthabridal.in'
   http://213.210.37.67/` returns `404 / nginx 1.24.0 (Ubuntu)` — which also proves the
   origin is reachable and that the 404 is just nginx falling through to `default` because
   this vhost does not exist yet. Through Cloudflare the domain returns that *same* 404, so
   the origin IP behind the proxy is right (a wrong one would be a 522).
   Because it is proxied: `certbot --nginx` validates over HTTP through Cloudflare and
   usually works — if it fails, grey-cloud the record for ten minutes or use a Cloudflare
   Origin Certificate. Set SSL/TLS to **Full (strict)** once a real certificate is on the
   origin; never *Flexible*. Had it been DNS-only, `TRUST_PROXY` would be `1` — getting that
   number wrong fails silently: `req.ip` becomes the proxy's for every visitor, the login
   lockout treats the whole internet as one user, and every audit row carries one address.
2. **Port 4400 is still unverified** and only the client can check it — it binds to
   `127.0.0.1`, so it is invisible from outside the box. `ss -tlnp | grep ':4400 '` must come
   back empty. `provision.sh` checks it too and stops if something holds it.
3. **The dev machine runs PostgreSQL 18, the server 16.** A plain `pg_dump` from 18 will not
   load into 16. If data ever has to move, take it as `--data-only --column-inserts` and
   delete the `SET transaction_timeout` line (a PG 17+ parameter; inside a single transaction
   it throws the whole import away). Exclude `_prisma_migrations`, `refresh_tokens`,
   `audit_logs`. Full recipe: LiveConsole `deploy/README.md` step 5.

`SECRET_KEY` in `api.env` seals the WhatsApp token — **never change it** once a token has
been saved, or it has to be typed in again. `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` sign
everybody out if changed.

## Auth — how it works, and the two rules that keep it working

- **Access token in memory, refresh token in an httpOnly cookie.** Nothing goes in
  `localStorage`: anything that can run script in the page can read it, so one XSS bug would
  otherwise be a handed-over session. On load the panel POSTs `/auth/refresh` and is signed
  back in silently; that is why there is a `status: 'loading'` state.
- **Refresh rotation with families.** Every refresh revokes the token it was given. Presenting
  an already-rotated token means two parties hold tokens from one family, so the *whole family*
  is revoked and both are signed out. Verified: a replayed token is refused and the legitimate
  holder's newer token dies with it.
- **`User.tokenVersion` is the kill switch.** Every access token carries the version it was
  signed with and `requireAuth` compares it to the row. Bump it and every outstanding token for
  that user dies at once — which is what a password change does.

**Rule 1: mount feature routers on `secure`, not on `api`.** `server.ts` builds a `secure`
router that applies `requireAuth` + `blockUntilPasswordChanged` once, so a router cannot be
mounted without them. Routers add only their own `requirePermission(...)`. Mounting on `api`
instead would expose a route to an account still using a password somebody else chose.

**Rule 2: permissions are read from the database on every request, never from the token.**
`requireAuth` loads the user, roles and permissions each time. That is one indexed query per
request, deliberately: a revoked permission applies on the next request rather than up to
fifteen minutes later, and `tokenVersion` has to be compared against the row anyway. If it ever
needs to be faster, cache on `userId:tokenVersion` — do **not** move permissions into the token,
which would make a stale token authoritative.

Other things that are the way they are on purpose: a wrong email and a wrong password give the
same message (otherwise the form tells you who banks here); lockout is 5 attempts / 15 minutes
and refuses the *correct* password while locked; `LOGIN_FAILED` audit rows record the reason and
attempt count but never the password.

## Masters — the decisions already made

- **Nothing is ever hard-deleted.** Every master soft-deletes, and a delete is *refused*
  where history would be orphaned: a salesperson with doctors still assigned, a scheme doctors
  have joined, a doctor with invoices. The refusal says what to do instead ("mark them
  inactive"), because that is the only answer that cannot lose anybody's data. Medicine is the
  exception that proves the rule — it always soft-deletes rather than offering a delete that
  works only until the first invoice.
- **Mobiles are stored as ten bare digits.** `+91 98250-11999` and `098250 11999` both land as
  `9825011999`, because that is what the WhatsApp gateway accepts and what a spreadsheet import
  will contain. `formatMobile()` renders them.
- **`netRate > mrp` is refused.** Two fields of similar numbers, typed in a hurry — and the
  wrong way round it would quietly inflate every scheme total computed from it.
- **`sortBy` is whitelisted per route.** It goes straight into a Prisma `orderBy`, so
  `?sortBy=passwordHash` has to be a 400 rather than a question for the database.
- **Row-level scoping is role-based** (`lib/scope.ts`), not "does this user have a Salesperson
  row". An MR sees only their own doctors; the owner may also be an MR and must still see
  everything. A salesperson-role account with no linked row sees *nothing*, not everything.
  Verified: an MR cannot read another MR's doctor by id, cannot create into their territory,
  and cannot widen the list with `?salespersonId=`.
- **Reassigning a doctor does not move their past sales.** `Sale.salespersonId` is copied at
  save time, so last quarter's credit stays with whoever earned it.
- **Changing a scheme's target or dates re-scores every doctor on it.** The update returns
  `rescored` and `affectedDoctors`, counted rather than inferred, and the form warns before
  saving. Do not warn when nobody has joined — warnings that do not matter teach people to
  ignore warnings.

Web-side shape worth copying for the remaining screens: `useMaster<T>()` gives the list,
debounced search (which resets the page), and the three mutations with toasts; `DataTable`
owns the loading / empty / no-match / error states; forms live in a `Modal` and keep what was
typed when the server returns field errors.

## Scheme progress — the one calculation

`apps/api/src/modules/progress/progress.service.ts` is the only place it is computed.
`salesTotalsFor(organizationId, doctorSchemeIds)` returns net sales per join; the caller adds
`openingAmount`. The register, the dashboard and any WhatsApp message all read it from there,
so they cannot disagree about a figure the agency pays trips out on. **Do not reimplement it.**

It is **raw SQL**, deliberately: each join carries its own window through its scheme, so a
single Prisma `groupBy` cannot scope the sum per row — it would need one query per distinct
window, or every sale line pulled into memory. One join does it in one round trip, and the
LEFT JOINs make a doctor with no sales come back as zero rather than missing. Columns are
quoted, because only table names are snake_case.

Verified against a hand-written psql query and against the seed's own figures: 50,000 / 74,900
/ 44,970 / 1,00,144 / 20,094, and a sale dated in the previous financial year is excluded.

**`ACHIEVED` is never stored.** The column holds what the agency set (ACTIVE / CLOSED /
CANCELLED); `ACHIEVED` is derived when the register is read, so a doctor who crosses their
target overnight shows as achieved the next time anyone looks, with no job to run. The DTO
carries both `status` (effective) and `storedStatus`. The cost: `?status=ACHIEVED` cannot be
filtered in SQL, so it is narrowed after the sums and the panel asks for `pageSize=all`.

### Joining a doctor — four cases, each answered rather than guessed

One ACTIVE join per doctor, enforced in the service and **not** by a constraint, because
closing one and opening the next is a two-step the UI drives.

| Situation | What happens |
|---|---|
| Already ACTIVE on this scheme | refused — nothing to do |
| Joined this scheme before, now CANCELLED/CLOSED | **revived**, because `[doctorId, schemeId]` is unique and a dead row would block them forever |
| ACTIVE on a *different* scheme | refused unless `replaceActive: true`; then the old one is CLOSED in the same transaction |
| No active join | created |

`replaceActive` exists because moving a doctor takes their progress with them — the panel shows
the server's own sentence and a "Move them anyway" button rather than deciding for them.

Removing a choice **cancels** it when anything has been counted against it (sales in the window
or an opening amount) and **deletes** it only when it was an empty mistake. The row is the
record of a doctor having been enrolled, and the agency may need to show why a trip was promised.

## Sales — why it is more than CRUD

- **Rates are snapshot onto the line, never joined from the price master.** `SaleItem` holds
  its own `mrp` and `netRate`, copied at save time. Raising a price next month must not rewrite
  what an invoice said, and — because achieved is a sum of these lines — must not move any
  doctor's progress. Verified: raising Augmentin from 170 to 200 left the invoice at 170 and
  the doctor's achieved unchanged.
- **MRP is never accepted from the client.** Only `netRate` can be overridden per line, and
  only up to the master's MRP. An invoice must not be able to claim a price the price list
  never held.
- **The number and the invoice are allocated in one transaction** (`lib/sequence.ts`). Two
  saves at the same instant cannot take the same number, and a failed save leaves neither.
- **A deleted invoice does not return its number.** A gap is correct and auditable; reusing
  0042 for a different sale is not. Verified: after deleting 0008 the next sale got 0009.
- **Editing replaces the lines wholesale** inside one transaction — they have no identity the
  agency cares about and nothing references a `SaleItem`. The invoice *number* never changes;
  it is on the doctor's copy. Moving an invoice to another doctor is refused outright.
- Rounding is **per line, then summed**, so the invoice total is the sum of what is printed on
  it. The browser's running total uses the same order of operations.
- `GET /sales` returns `filteredTotal` alongside the page — the total across everything the
  filter matches, which is what the agency reads off the bottom of the ledger. It therefore
  does **not** use the plain `okList` envelope.
- `GET /sales/scheme-fit?doctorId=&invoiceDate=` answers "will this count toward their
  scheme?" as the doctor is picked. A sale dated outside the scheme window is still a valid
  sale — it just counts toward nothing, and that is invisible unless the panel says so.

Refused at entry, each with a reason the agency can act on: the same medicine twice on one
invoice, a future date, no lines, a fractional quantity, a rate above MRP.

## The dashboard is a KPI row and a meter list, not a chart

Four headline numbers are **stat tiles**, not a four-bar bar chart. "Several ratios, one per
named row, each against its own limit" is a **meter list** — a name, a bar and a figure per
row, bars aligned down a column so two doctors compare by bar length alone. That is also
exactly what the client drew. Nothing on this screen needs a categorical palette, so nothing
on it uses one.

**Two meter colours, not the mockup's three.** The mockup banded the bar sky / teal / emerald
at 0 / 50 / 100%, which means a doctor's bar changes hue as they progress and the 50% boundary
encodes nothing the printed percentage does not already say. `primary` now carries magnitude
for every in-progress doctor and `success` marks the one thing the agency acts on — the target
being reached. **Tell the client if they want the three bands back; this was our call, not
theirs.**

**The success green was measured, not chosen.** The meters put `success` directly beside
`primary`, so the two must be separable including under colour-blindness. The obvious green
failed: teal `#009689` vs green `#2e9e52` is ΔE 10.8 for normal vision, under the 15 floor.
Both modes were re-stepped and re-measured until every check passed — the figures and the
warning not to change them by eye are in the comment above the themes in
`apps/web/src/index.css`. Dark mode has a **tighter lightness band (L 0.48–0.70)** than light
(0.43–0.78), which is why its green is lighter rather than the light green darkened.

Re-measure with the `dataviz` skill's validator before touching either value:
`node scripts/validate_palette.js "<fill>,<fill>" --mode dark --surface "#1c2229"`.

Two more things that are deliberate here: the meter's unfilled track is a **light step of the
fill's own hue** (`bg-primary/15`), not neutral grey, so state reads across the whole bar; and
stat-tile values use **proportional** figures, never `tabular-nums` — equal-width digits make a
large standalone number look gappy. `tabular-nums` is for columns that must line up.

A **table view** sits behind a button on the dashboard, so no figure is ever bar-and-colour
only. Keep it.

## Settings, branding and WhatsApp — as built

**Nothing about the brand is in the code.** `BrandMark` + `useBranding()` render the agency
name, logo and location everywhere. `GET /settings/branding` is **public**, mounted outside
`secure`, because the sign-in page shows them before anyone has signed in — it returns only
name, logoUrl and city. *Do not add a field to it that you would not print on a poster.*

Logos are written to `UPLOADS_DIR` (never the repo; `/var/lib/pharma/uploads` in production,
so a release cannot delete one) under a **uuid filename** — an uploaded filename is
attacker-controlled text and has no business becoming a path. The old file is deleted only
after the new one is saved and pointed at. `/uploads` is served unauthenticated by
`express.static`, which also refuses to escape its root (verified: `/uploads/../../package.json`
→ 404).

### The WhatsApp rules, all verified against the live gateway

- The token is **sealed with AES-256-GCM** (`lib/secretBox.ts`, label `whatsapp-token`) and is
  never in a response. Verified: the raw token appears 0 times in `GET /config` and is not
  plain text in the `settings` row.
- **A blank token on save means "keep the saved one."** The panel never had the real value to
  send back, so its box is always empty — the placeholder shows the last four characters.
- `summaryNumber` is the opposite: **empty clears it**, because switching a notification off
  has to be possible from the form that switched it on.
- Switching sending on without a token or a sending number is refused.
- The audit trail records `tokenReplaced: true/false` and **never the token, not even sealed** —
  that table is read by people and exported. Verified.
- `SECRET_KEY` changing makes the saved token unreadable; the panel says so in as many words
  (`tokenUnreadable`) instead of failing quietly.

Nothing sends on the spot. A trigger writes to the `WhatsappMessage` outbox and the worker in
`lib/whatsappWorker.ts` drains it every 20s, backing off 1 → 5 → 25 minutes and giving up after
4 attempts. **That worker is why pm2 must stay at one instance in fork mode** — two processes
would be two workers and every doctor would get the message twice.

`dedupeKey` is what stops duplicates: `ACHIEVED:<joinId>` once ever, `PROGRESS:<joinId>:<date>`
once a day. Verified — a second identical queue returns `alreadyQueued: true`.

Checked against the real Mital Infosys gateway with a deliberately wrong token: it answered
`"Wrong token."`, so the request shape is right and the retry path works.

Two wording things that are easy to get wrong again:

- `{reward}` is filled with the scheme's **`details`, which is a whole sentence**. It must sit
  on a line of its own; inside another sentence it reads as "Your Achieve Rs 1,00,000 net
  purchase and get a Goa trip. is confirmed."
- Sending ACHIEVED to a doctor who has not reached their target is refused, with their actual
  percentage in the message.

**Chrome autofill:** the gateway token and sending-number fields carry `name="bpa-whatsapp-*"`
and `autoComplete="new-password"` / `"off"`. Without them Chrome fills them with a saved login
from another site — seen happening, and saving it would have replaced the gateway token with
somebody's password. Keep those attributes on any credential-ish field that is not a login.

## Users & Roles — the guards, and why each exists

Every one of these is a refusal, and every one is there because the alternative is an agency
locked out of its own panel or somebody quietly widening their own access. All verified.

| Refused | Because |
|---|---|
| Deactivating yourself | You would lock yourself out of the panel you administer |
| Deactivating the last super admin | The agency could never reach Settings again |
| A non-super admin editing a super admin | Otherwise "admin" is a route to becoming one |
| Granting `super_admin` | Not even offered — `/users/roles` hides it from non-supers. It is set once, by the seed |
| Changing an existing account's email | The email *is* the login; moving it is an account takeover. Deactivate and create a new one |
| Linking one salesperson to two accounts | Two logins scoped to one MR's doctors |
| Removing Users & Roles from **your own** role | You could not put it back. Checked against `auth.roles`, so a super admin is unaffected |
| Editing `super_admin`'s permissions | It bypasses every check; rows would be a second answer that drifts |
| Renaming or removing a built-in role | The seed owns those four |
| Removing a role somebody holds | Move them first |
| An unknown permission key | Caller and server disagree about what exists; dropping it silently would grant less than the admin thinks |

**Deactivating and resetting a password both bump `tokenVersion` and revoke every refresh
token.** Verified: the victim's live access token went from 200 to **401 on the very next
request**, not in fifteen minutes. An admin-set password always comes with
`mustChangePassword`.

**Accounts are deactivated, never deleted.** Every audit row and every `createdById` points at
them.

### The live-permission proof

The single most important behaviour in the whole RBAC design, tested end to end
(`scratchpad/rbac-live.cjs`): a manager held a live token and could `GET /medicines` (200).
`medicines:view` was removed from the Manager role. **The same token, with no re-login and no
`tokenVersion` bump, got 403 on its next request.** That is only true because `requireAuth`
reloads permissions from the database every time — see Rule 2. Do not "optimise" it.

### The matrix screen

One role at a time, not every role against every permission. A 4 × 49 grid is 196 checkboxes
with no way to tell which column you are in by the time you reach the bottom; picking the role
first makes it one readable list grouped by module. Module and action names are humanised in
`RolesPanel.tsx` (`doctor_schemes` → "Dr. Chosen Scheme") — extend those maps when the catalog
grows. Super Admin shows an explanation rather than "0 permissions", which would look broken.

## Exports and deployment

**CSV, not .xlsx.** Excel opens it, Sheets opens it, it costs no dependency, and what the
agency does with an export is paste it into a sheet they already have. Two things in
`lib/csv.ts` that are not optional:

- **The BOM** (`﻿`). Without it Excel on Windows reads the file as the system codepage
  and every ₹ and Gujarati name is mojibake. Verified `EF BB BF` on every export.
- **Formula-injection escaping.** A cell starting `=`, `+`, `-` or `@` is *executed* by Excel
  when the file opens. Tested with a doctor named `=cmd|" /C calc"!A0`: it came out as
  `"'=cmd|"" /C calc""!A0"` — inert, and a clinic name containing a comma stayed one cell.

The sales export is **one row per line, not per invoice**, with the invoice number repeating —
a sheet of invoices cannot be pivoted by medicine, which is the first thing anyone wants.
Every export is scoped exactly like the screen it mirrors, guarded by that module's `:export`
permission (not one blanket one), and **audited** — the agency's doctor list leaving the
building is worth a record.

`ExportButton` cannot be a plain `<a href>`: the access token lives in memory and goes in a
header, which a link cannot carry. It fetches, blobs, and revokes the object URL after.

### deploy/ — mirrors LiveConsole's, which is proven on that box

`go-live.sh` (the one-command path) · `provision.sh` (once) · `release.sh` (every release) ·
`ecosystem.config.cjs` · `nginx-pharma.conf` · `README.md`. **Claude has no SSH to that box
and must not be given any** — and the Hostinger connectors in the session do not reach it
either (they cover shared hosting, DNS, domains and billing; there is no VPS server, so
there is no tool path to `213.210.37.67` at all). The README is written for the client to
follow in their own terminal.

Because the deploy is theirs to run, **`go-live.sh` is where effort belongs**: it wraps
README steps 2–7, is re-entrant (every step detects whether it is already done), and stops
exactly once — for the GitHub deploy key, the only part no script can do. Three things it
does that the manual steps cannot, each because the manual version fails silently or blames
the wrong thing:

- **It refuses to start when `nginx -t` is already failing**, before changing anything, so a
  pre-existing break is never mistaken for our vhost.
- **It rolls its own vhost back out** if nginx stops passing after adding it, re-tests, and
  only then gives up — twenty other sites are one reload away. It never reloads unless
  `nginx -t` passes and never `restart`s.
- **It blanks `SEED_ADMIN_PASSWORD` itself** once the admin exists, and reads the password
  from `/dev/tty` rather than an argument (an argument is in the shell history and in `ps`).

Verified by test, not by reading: the three nginx cases against a stubbed `nginx` (already
broken → refuses; ours breaks → rolls back and nginx passes again, never reloaded; ours fine
→ passes); a password containing ``/ & \ $ ` " ' #`` round-tripping into the env file exactly,
with the other lines kept; blank-vs-set detection; and `probe()` returning exactly `000`/`404`
(it carries no `-f`, because `curl -f … || echo 000` prints the string `404000` on a 404).

Port **4400**, written in exactly two places that must agree: `APP_PORT` in `provision.sh`
and the `proxy_pass` lines in the nginx conf. Change one and the panel loads while every
request 502s.

`provision.sh` leaves `SEED_ADMIN_PASSWORD` **empty** so a password is never sitting in a
file by default; the README has the client set it, seed, sign in, change it, then blank it
again.

> **The bug that blanking would have caused, now fixed.** `release.sh` runs the seed on
> every release, and the seed used to demand `SEED_ADMIN_PASSWORD` unconditionally — so
> following the README would have made **every future release fail**. It now checks for an
> existing super admin *first* and only asks for a password when an account genuinely has to
> be created. Verified by running the seed with the variable blanked.

## Conventions

- API success envelope `{ success: true, data }`; lists are `data: { items, pagination }`
  where pagination is `{ page, pageSize, total, totalPages, hasNext, hasPrev }`. Not
  `{ data: [], meta }` — the web `list()` helper depends on this.
- `packages/types/src/rbac.ts` is the **only** place permissions are declared.
  `MODULE_PERMISSIONS` is an object literal; `ModuleKey` and `PermissionKey` are derived from
  it. Nav guards, route guards and the seed script are all typed against those. Never
  hand-edit `Permission` rows — the seed populates and prunes them from the catalog.
- Prisma: uuid PKs, `@@map` to snake_case **table** names, `isActive` + `deletedAt` soft delete
  on business models, `createdById` / `updatedById`. `AuditLog` is append-only — no soft delete.
- **Columns stay camelCase.** Only tables are mapped, matching LiveConsole Quote so the two
  schemas read alike. Raw SQL therefore needs double quotes on every column —
  `si."lineTotal"`, `ds."doctorId"` — and an unquoted `line_total` fails with
  `column does not exist`. Prisma Client itself is unaffected.
- Every list endpoint is paginated and tenant-scoped by `organizationId`. There is one
  organization in practice, but never query without the scope.
- `@tanstack/react-query` for all server state. No `useEffect` fetching.

## Gotchas already hit — don't rediscover these

- **Tailwind reads class names as literal source text.** `` className={`progress-${tone}`} ``
  compiles to no CSS at all. Anything that colours itself from data needs a map of spelled-out
  class names — see `METER` in `apps/web/src/components/ProgressBar.tsx` and `STATUS_BADGE` in
  `DoctorSchemesPage.tsx`.
- **`tsconfig.node.json` must set `declaration: true`.** `composite` requires declaration emit
  and `tsconfig.base.json` switches it off, so `tsc -b` fails with TS6304 without it.
- **Vite's dev server binds to `::1` only**, so `curl http://127.0.0.1:5173` fails while
  `localhost` works. Not a fault. The API binds to all interfaces, so the proxy target
  `127.0.0.1:4400` is fine.
- `prisma migrate dev` runs against PG 18 locally; the production box is PG 16. Migrations
  bridge it, a `pg_dump` does not.

## Phases

0. ✅ Monorepo scaffold · Tailwind 4 + DaisyUI · PostgreSQL · Prisma migrate (`init`, 21 tables)
1. ✅ Schema + seed. `db:seed` = foundation (49 permissions, 4 system roles, org, first admin,
   3 settings rows). `db:seed:demo` = the mockup's 3 MRs / 5 doctors / 3 schemes / 7 medicines
   / 7 invoices. Both idempotent; the demo seed refuses to run with `NODE_ENV=production`.
2. ✅ Auth: login, JWT access + refresh rotation with families, lockout, forced first-password
   change, audit trail. Web: login page, change-password page, session restore, theme toggle.
3. App shell — **mostly done in Phase 2** (`apps/web/src/shell/AppShell.tsx`: drawer sidebar
   built from `APP_MODULES` and filtered by permissions, topbar, user menu, sign out). What is
   left: the company name and logo still hardcoded in the sidebar, to be read from Settings in
   Phase 8, and the module screens themselves, which are placeholders.
4. ✅ Masters: Salesperson, Doctor, Scheme, Medicine — full CRUD, search, paging, soft delete,
   audit, row-level scoping. Web: Account Master with three tabs (tab in the URL), Medicine
   Master, shared `DataTable` / `Modal` / `ConfirmDialog` / `MasterToolbar` / toasts, and the
   `useMaster` hook that every master screen is built on.
5. ✅ Dr. Chosen Scheme: join form with the target/details preview, `openingAmount`, the
   register with live progress, status filter, edit and remove. Progress is computed in
   `modules/progress/progress.service.ts` — **the dashboard must reuse that, not reimplement it.**
6. ✅ Sales Entry (multi-item) + ledger + invoice numbering + edit + soft delete. Web: entry
   form with a searchable `Combobox` for doctor and medicine, live running total, the
   scheme-fit warning, line detail view, ledger with filters and a matched-rows total.
7. ✅ Dashboard: four stat tiles, salesperson-grouped meter lists, both filters, a table view,
   and an "N doctors have not joined a scheme" prompt. `GET /dashboard` reuses
   `salesTotalsFor` — verified the group totals add up to the KPI and that every doctor's
   figure matches the register. Seen in the browser in both themes.
8. ✅ Settings: company profile, logo upload, invoice numbering, and the WhatsApp module
   ported from LiveConsole (sealed token, outbox, worker, templates, test send). The sidebar
   and sign-in page now read the agency name and logo from the database — **Phase 3's last
   hardcoded piece is gone.**
9. ✅ Users & Roles: team list, create/edit, deactivate/reactivate, admin password reset,
   lockout clear, salesperson linking, custom roles, and the permission matrix.
10. ✅ WhatsApp triggers (preview-then-queue from the register), CSV exports for doctors,
    sales, scheme progress and medicines, and `deploy/` — provision, release, pm2, nginx and
    the README the client follows. **Ready to go live; the deploy itself is the client's.**

## Commands

```bash
npm run dev           # api on 4400 + web on 5173
npm run build
npm run typecheck     # all four workspaces, including the seed scripts
npm run db:migrate
npm run db:seed       # foundation only - safe on production
npm run db:seed:demo  # the mockup's sample data - development only
npm run db:studio
```

The seeded admin is `admin@bardolipharma.in`; its password is `SEED_ADMIN_PASSWORD` in
`apps/api/.env` (gitignored, generated in Phase 0) and the account is created with
`mustChangePassword`. Re-seeding never rewrites a password that already exists.

**Seeding behaviour worth knowing before changing it:** `Permission` rows are reconciled
against the catalog on every seed, additions and removals both. Role presets are applied when
a role is *created* and never again — an admin may have deliberately narrowed what a Manager
can do, and a re-seed is not the place to undo it. The one exception is the `admin` role, which
is topped up with any newly added permission, because a module the owner cannot see is a bug.

## The development machine (verified 2026-11-28)

Windows 11, Node 24.19.0, npm 11.17.0, git 2.54.0. Two PostgreSQL instances run side by side:

| | |
|---|---|
| **PostgreSQL 18.6** | port **5432** — this is the one to use; `liveconsole_quote` lives here |
| PostgreSQL 17 | port 5433 — leave alone |

```
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/bardoli_pharma?schema=public"
```

`postgres` / `postgres` works on 5432. `bardoli_pharma` does not exist yet; Phase 0 creates it.

Note the mismatch that matters at deploy time: **dev is PG 18, the server is PG 16.** Prisma
migrations bridge it fine (`migrate deploy` builds the schema on the server), but a plain
`pg_dump` does not — see "Before the first deploy" above.

Other databases on this machine belong to the client's other projects
(`shreehari_solar_erp`, `led_rental`, `ckfast`, `nodedr_restaurant`, `pratishtha_dev`,
`liveconsole_reminder`, …). **Do not touch them.**
