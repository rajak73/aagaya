# AaGaya — "your size is back"

Back-in-stock alerts for Indian fashion and sneaker shoppers. Paste a product link from Myntra,
Ajio or one of the supported Shopify sneaker and streetwear stores, pick the sold-out sizes, and
get pinged on WhatsApp, Telegram, web push, email or the in-app inbox the moment one restocks.
Revenue comes from affiliate commission on the "Buy now" click-through.

Supported stores: Myntra, AJIO, Superkicks, Crep Dog Crew, Limited Edt, Snitch, Bonkers Corner,
Comet, Urban Monkey, Nobero, plus a built-in demo store. Links from any other store are refused
and counted as demand ("Requested stores" on /admin), so you can see which store to add next.
Adding a Shopify store takes one line in `packages/stores/src/catalog.ts` and then `pnpm db:seed`.

## Quick start

Requires Node 22.9+, pnpm 9 and Docker.

```bash
cp .env.example .env          # then set SESSION_SECRET (openssl rand -hex 32) and VAPID keys
pnpm run setup                # install, start Postgres + Redis, migrate, seed
pnpm dev                      # web on http://localhost:3000 + worker
```

Write `pnpm run setup`: plain `pnpm setup` is pnpm's own command and never reaches this script.

With no WhatsApp/Telegram/Resend credentials every message lands in the **dev outbox**
(http://localhost:3000/dev/outbox) instead of being delivered, so the whole product can be
demoed with zero accounts. In dev the OTP is shown on the login screen.

Put your own phone number in `ADMIN_PHONES` in `.env` to see `/admin`, the ops and demand
dashboard.

Dev conveniences (the on-screen OTP, the email-confirmation link, `/dev/outbox`) only switch on
when `NODE_ENV` isn't production **and** `APP_URL` is localhost, or `DEV_TOOLS=1` is set. They
never switch on in production.

### Try the full flow in two minutes

1. Open http://localhost:3000/demo-store and pick a product.
2. Click **Track this on AaGaya**, choose a sold-out size, log in with any Indian mobile number
   (the dev OTP is shown on screen).
3. Back on the demo product page, open **Store admin (demo)** and mark that size in stock.
4. Within seconds the alert appears in http://localhost:3000/dev/outbox (and as a real browser
   push notification if you enabled push in settings).

## Pre-launch: waitlist mode (default)

`LAUNCH_MODE=waitlist` turns the site into a waitlist for validating demand. The goal is the
"Founding 100" (`WAITLIST_GOAL`), with referrals ("each friend moves you up 5 spots") and a
3-question survey. Results and a validation scorecard are on **`/admin/waitlist`**, which also
has CSV export and invites. The plan for getting the first 100 sign-ups is in
[`docs/launch/waitlist-playbook.md`](docs/launch/waitlist-playbook.md).

While in waitlist mode:

- **Real stores:** only admins can track them. Everyone else who pastes a link gets "We're not
  live yet", with the link prefilled into the join form.
- **Demo store:** fully usable by everyone. With no WhatsApp configured, visitors try it as a
  **guest** (no OTP; alerts go to the in-app inbox and browser push only). Idle guest accounts are
  deleted after 7 days.
- **Founder login:** with no WhatsApp configured, OTP codes for `ADMIN_PHONES` are written to the
  **worker log** ("admin login code for …"). Nobody else's code is ever logged in production.
- **Legal pages:** `/privacy` and `/terms`. Before going public, fill in the company details in
  `apps/web/src/lib/legal.ts` (entity name, grievance officer, contact email, address) and have
  a lawyer review both pages.

Before launch, invite the Founding 100 in batches from `/admin/waitlist`. While `LAUNCH_MODE` is
`waitlist`, an invite gives that phone number early access to real stores. The app doesn't message
them, so send the news yourself. Launch day: configure WhatsApp and set `LAUNCH_MODE=open`, which
opens real stores to everyone who logs in with a phone number, so invites change nothing after that.

## How it works

```
 paste link ─▶ web: resolve ──(one fetch, single-flight)──▶ store adapter
                    │                                         (Myntra / Ajio / Shopify / demo)
                    ▼
              products ─┬─ variants (sizes) ◀── watches (user × size)
                        │
 worker: scheduler ─▶ check-<store> queue ─▶ fetch listing once ─▶ applySnapshot
                                                                     │ diff old vs new
                                                                     ▼
                                                               stock_events (restock, price_drop…)
                                                                     │
                                                    fanout queue ─▶ notifications ─▶ send-<channel> queues
                                                                                     (WhatsApp, Telegram,
                                                                                      email, web push)
```

**The dedupe rule.** The unit of polling is a *store listing*, never a user or a size. One
fetch returns every size of a listing and updates every watcher of every size. A thousand people
waiting for five sizes of one shoe cost exactly one request per check cycle.

- `products` is one row per store listing (Myntra/Ajio list each colour separately). It has a
  denormalised `watcher_count`, and only listings with watchers are ever scheduled.
- Popular listings are polled faster: about 5 min with 1 watcher, down to 1 min with 100+.
  Polling is jittered and rate-limited per store with one BullMQ queue per adapter. Failing
  listings back off exponentially, up to 1 h.
- The scheduler claims due listings with `FOR UPDATE SKIP LOCKED` and BullMQ job-id dedupe, so
  several worker processes can run safely and a listing is never queued twice.
- `applySnapshot` stores only state *transitions* in `stock_events`. That keeps the table small,
  and it doubles as restock history ("this size restocks roughly every 6 days").
- Fan-out is idempotent through a unique key on `(event_id, user_id, channel)`, so a retried
  job never double-notifies anyone.
- Pasting a link that was fetched in the last 10 minutes costs zero requests. Concurrent pastes
  of the same link collapse into one fetch (in-process plus a Redis lock).

## Repo layout

| Path | What |
|---|---|
| `packages/shared` | Enums, polling policy, queue contract, money/phone/link helpers, env |
| `packages/db` | Drizzle schema, migrations, seed, snapshot diffing (`applySnapshot`) |
| `packages/stores` | Store adapters: URL in, normalised snapshot out |
| `apps/worker` | Scheduler, checks, fan-out, delivery, OTP sender, Telegram bot |
| `apps/web` | Next.js app: landing, track flow, dashboard, product pages, demo store, dev outbox, admin, API |

## Scripts

| Command | |
|---|---|
| `pnpm dev` | Web + worker with hot reload |
| `pnpm services:up` / `services:down` | Postgres (:5433) and Redis (:6380) in Docker |
| `pnpm db:generate` | Create a migration after editing `packages/db/src/schema.ts` |
| `pnpm db:migrate` / `db:seed` | Apply migrations / upsert stores and demo products |
| `pnpm typecheck` / `pnpm test` | Across all packages (about 500 tests; needs `pnpm services:up`) |

`.env` is optional for the worker and db scripts: with no file they read the process environment,
which is how CI and most hosts pass settings.

Tests use their own databases (`aagaya_test_web`, `aagaya_test_worker`, `aagaya_test_db`) and
non-zero Redis DBs, and refuse to run against anything else. `TEST_DATABASE_URL` and
`TEST_REDIS_URL` point them at another server. Create and migrate them once:

```bash
for db in aagaya_test_web aagaya_test_worker aagaya_test_db; do
  docker compose exec -T postgres psql -U aagaya -d aagaya -c "CREATE DATABASE $db"
  DATABASE_URL="postgres://aagaya:aagaya@localhost:5433/$db" pnpm db:migrate
done
```

CI (`.github/workflows/ci.yml`) does the same against service containers, then runs
`pnpm typecheck`, `pnpm --filter web lint` and `pnpm test`.

## Security model (short)

- **Login:** phone OTP. Codes are stored as an HMAC under a key derived from `SESSION_SECRET` and
  compared in constant time. Each code allows 5 attempts. Requests are limited per phone (30 s
  cooldown, 5 an hour, 10 a day), per IP (IPv6 counted per /64) and by a global budget. Sessions
  are opaque httpOnly cookies, and only their hash is stored. Mutations are JSON-only and
  same-origin checked.
- **Server-side fetching:** only catalog store domains are fetched; a pasted link to any other
  shop is refused before a request is made. Redirects are followed by hand and must stay on the
  store's domain, so there's no SSRF to internal hosts. Responses are size-capped and snapshots
  sanitised. The fetcher's path for user-supplied hosts also refuses non-public addresses at
  connect time, so a DNS answer can't switch to an internal address after a check.
- **Links in alerts:** `/r/n/<id>.<hmac>` links are signed. Bad signatures go home, and
  redirects only ever go to stored store URLs.
- **Accounts:** email alerts need a confirmed address, and only confirmed addresses are unique.
  Telegram linking needs an in-chat confirmation that shows the masked target account. Admin
  rights are read live from `ADMIN_PHONES`.

## Going live

- **WhatsApp:** create the Cloud API app and the templates documented in `apps/worker/README.md`,
  then set `WHATSAPP_*`.
- **Telegram:** create a bot with @BotFather and set `TELEGRAM_BOT_TOKEN` and
  `TELEGRAM_BOT_USERNAME`.
- **Affiliate links:** set `stores.affiliate_template` per store, e.g.
  `https://<network>/?url={url}`. Every buy link goes through `/r/...`, so clicks are counted.
- **Store fetching:** big marketplaces rate-limit datacenter IPs. Set `FETCH_PROXY_URL` to a
  rotating residential proxy, and tune `STORE_RATE_LIMITS` in `packages/shared/src/schedule.ts`.
- **Deploy:** the web app runs on any Node host (or Vercel). The worker is a long-running Node
  process (Railway, Fly, a VM). Run several worker replicas for throughput; they coordinate
  through Postgres and Redis. Run `pnpm db:migrate && pnpm db:seed` on every deploy.
- **Client IP:** behind Cloudflare set `CLIENT_IP_HEADER=cf-connecting-ip`. Otherwise make sure
  exactly one trusted proxy appends `X-Forwarded-For`; rate limits depend on it.
- **Before real traffic:** add a CAPTCHA (e.g. Cloudflare Turnstile) to the OTP request, since
  WhatsApp OTPs cost money. Also publish a privacy policy and terms (you store phone numbers),
  and set up the affiliate accounts.
