# AaGaya — "your size is back"

Back-in-stock alerts for Indian fashion and sneaker shoppers. Paste a product link from Myntra,
Ajio or a Shopify sneaker store, pick the sold-out sizes, and get pinged on WhatsApp, Telegram,
web push, email or the in-app inbox the moment one restocks. Revenue comes from affiliate
commission on the "Buy now" click-through.

## Quick start

Requires Node 22+, pnpm 9 and Docker.

```bash
cp .env.example .env          # then set SESSION_SECRET (openssl rand -hex 32) and VAPID keys
pnpm setup                    # install, start Postgres + Redis, migrate, seed
pnpm dev                      # web on http://localhost:3000 + worker
```

With no WhatsApp/Telegram/Resend credentials every message lands in the **dev outbox**
(http://localhost:3000/dev/outbox) instead of being delivered, so the whole product can be
demoed with zero accounts. In dev the OTP is shown on the login screen.

### Try the full flow in two minutes

1. Open http://localhost:3000/demo-store and pick a product.
2. Click **Track this on AaGaya**, choose a sold-out size, log in with any Indian mobile number
   (the dev OTP is shown on screen).
3. Back on the demo product page, open **Store admin (demo)** and mark that size in stock.
4. Within seconds the alert appears in http://localhost:3000/dev/outbox (and as a real browser
   push notification if you enabled push in settings).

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
| `pnpm typecheck` / `pnpm test` | Across all packages |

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
  through Postgres and Redis.
