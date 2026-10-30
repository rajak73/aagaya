# AaGaya worker

Background process that polls store listings, detects restocks / price drops and delivers alerts.
It serves no HTTP; the web app owns login, watches, Telegram link tokens and the `/r/...` redirects.

```
scheduler (every 2s)            check-<adapter> queues          fanout queue             send-<channel> queues
claim due listings  ─────────▶  fetch listing ONCE      ─────▶  walk active watches ───▶ whatsapp / telegram /
FOR UPDATE SKIP LOCKED          applySnapshot → events          of that size, insert     email / webpush
+ lease next_check_at           (restock, price_drop)           notifications            (dev outbox if unconfigured)
```

```bash
pnpm --filter worker dev        # tsx watch, reads ../../.env
pnpm --filter worker test       # needs the aagaya_test_worker DB and Redis DB 1 (see vitest.config.ts)
pnpm --filter worker typecheck
```

Several worker processes can run side by side: claims use `SKIP LOCKED`, job ids dedupe, BullMQ rate
limits are global per queue, housekeeping uses BullMQ job schedulers, and the Telegram bot polls only
in the process holding a Redis lock.

## Modules

| File | What |
| --- | --- |
| `src/index.ts` | Boot (config log, DB/Redis checks), signal handling, graceful shutdown |
| `src/app.ts` | Wires queues, BullMQ workers (+ rate limits), scheduler, bot, maintenance, summary |
| `src/scheduler.ts` | `claimDueListings` (atomic claim + lease) and the 2s loop with per-store backpressure |
| `src/jobs/check.ts` | One fetch per listing → `applySnapshot` / `recordCheckFailure` → fanout jobs |
| `src/jobs/fanout.ts` | Event → watches (keyset batches, row locks) → notifications → send jobs |
| `src/jobs/send.ts` | Deliver one notification row; permanent vs transient error handling |
| `src/jobs/otp.ts` | Login codes via the WhatsApp authentication template (logged in dev) |
| `src/jobs/maintenance.ts` | Hourly cleanup; minute-ly recovery sweep for lost enqueues |
| `src/messages.ts` | Alert copy (written once) and per-channel renderers |
| `src/providers/*` | WhatsApp Cloud API, Telegram, Resend, web-push, dev outbox |
| `src/telegram/*` | Bot API client, long-poll loop, `/start <token>`, `/watches`, `/help` |

## What the web app enqueues

Use `prefix: QUEUE_PREFIX` on every BullMQ `Queue`, plus the shared names / ids / options:

| Queue | When | Data | Options |
| --- | --- | --- | --- |
| `QUEUES.check(adapter)` | manual / demo toggle check | `CheckJobData` | `{ ...JOB_OPTIONS.check, jobId: jobIds.check(productId) }` |
| `QUEUES.fanout` | after *your own* `applySnapshot` (e.g. resolving a link) returns alerting events | `{ eventId }` | `{ ...JOB_OPTIONS.fanout, jobId: jobIds.fanout(eventId) }` |
| `QUEUES.otp` | login code requested | `{ phone, code }` (E.164) | `JOB_OPTIONS.otp` |

If a fanout enqueue is ever lost, the worker's recovery sweep picks up any restock / price_drop event
from the last 15 minutes within a minute, so forgetting it delays alerts rather than losing them.
OTP jobs older than `OTP_TTL_SEC` are dropped instead of sent.

## Notification rows (what `/dev/outbox` and the inbox read)

- One row per (event, user, channel); unique index makes fan-out idempotent.
- `inapp`: created `status = "sent"`, `provider = "inapp"`. Every alerted user gets one.
- Other channels start `pending`, then become:
  - `sent` with `provider` = `whatsapp-cloud` | `telegram` | `resend` | `webpush` | `dev` (dev = not delivered, logged only)
  - `failed` (permanent error, or transient errors on the last of 5 attempts); `error` holds the reason
  - `skipped` (user opted out / unlinked / removed all push subscriptions after the alert was created)
- `title` / `body` are the plain-text copy; `url` is `${APP_URL}/r/n/<id>`; `imageUrl` is absolute.
- `attempts` counts delivery attempts; `providerMessageId` is the provider's id (`"1/2 browsers"` for web push).
- Watches that were alerted become `status = "notified"`, `notifyCount + 1`, `notifiedAt = now`,
  and `products.watcher_count` is refreshed. Re-arming (status `active`) is the web app's job.

Who gets what for one event: restock → every active watch on that size, except watches whose
`maxPricePaise` is below the current price; price_drop → only watches with `maxPricePaise` that
the current price now meets. Channels per user: in-app always; WhatsApp if `phone && whatsappOptIn`;
Telegram if `telegramChatId`; email if `email && emailOptIn`; web push if they have subscriptions
(one row, delivered to every browser).

## Channels

Unconfigured channels (see `channelConfig()`) use the dev outbox: the row is marked `sent` with
provider `dev` and a line like this is logged:

```
[dev outbox] whatsapp → +919876543210 · Aa gaya! UK 9 is back 🎉 · Gully Sole Court Classic Lo 'Masala' (Turmeric / White) — UK 9 is back in stock on Myntra at ₹4,299. Jaldi karo, it may not last! · http://localhost:3000/r/n/42
```

### WhatsApp (Cloud API, Graph v21.0)

Create both templates in WhatsApp Manager for the number in `WHATSAPP_PHONE_NUMBER_ID`, language
`WHATSAPP_TEMPLATE_LANG` (default `en`).

**1. `restock_alert`** (`WHATSAPP_RESTOCK_TEMPLATE`), category **Utility**

Body:

```
Aa gaya! 🎉 Update on {{1}}, size {{2}}: it {{3}} on {{4}} — {{5}}.

You asked AaGaya to watch this size for you. Jaldi karo, it may not last! Tap the button below to buy.
```

| Param | Meaning | Sample (needed for review) |
| --- | --- | --- |
| `{{1}}` | brand + product (+ colour) | `Gully Sole Court Classic Lo 'Masala' (Turmeric / White)` |
| `{{2}}` | size as the store labels it | `UK 9` |
| `{{3}}` | what happened | `is back in stock` (or `just dropped in price`) |
| `{{4}}` | store | `Myntra` |
| `{{5}}` | price | `now ₹4,299` (or `now ₹3,499 (was ₹4,299)`, `now ₹6,499 (19% off)`, `check the price on the site`) |

Footer (optional, static): `AaGaya · back-in-stock alerts`

Button: *Visit website* → **Dynamic** URL, text `Buy now`, URL `https://<APP_URL host>/r/n/{{1}}`
(sample `https://aagaya.in/r/n/123`). The worker sends the notification id as the button parameter,
so the tap goes through the click-tracking redirect.

**2. `login_otp`** (`WHATSAPP_OTP_TEMPLATE`), category **Authentication**, with a **Copy code** button.
Meta generates the body (`{{1}} is your verification code.`); enable the security disclaimer and set
the expiry to 5 minutes (`OTP_TTL_SEC`). The worker passes the code as the body parameter and as the
button parameter, as Meta requires for copy-code templates.

Error handling: throttling codes (4, 17, 32, 613, 80007, 130429, 131048) pause the queue and retry;
temporary codes (1, 2, 131000, 131016, 131056, 133004) and 5xx retry with backoff; every other 4xx
(bad template/params #132xxx, #100, expired token #190, not in allowed list #131030…) fails
immediately. Delivery receipts / async failures arrive on Meta's webhook, which this repo doesn't
handle yet.

### Telegram

Create a bot with @BotFather, set `TELEGRAM_BOT_TOKEN` and `TELEGRAM_BOT_USERNAME`. The worker
long-polls `getUpdates`, so the bot must not have a webhook (`deleteWebhook` if one was set). The web
app creates a `telegram_link_tokens` row and links to `https://t.me/<bot>?start=<token>`; tokens must
match `[A-Za-z0-9_-]{1,64}` (Telegram's deep-link rule). Commands: `/start <token>`, `/start`,
`/watches`, `/help`. Alerts go out as `sendPhoto` (caption + inline "Buy now" button), falling back to
`sendMessage`. Telegram rejects localhost button URLs, so in dev the link is put in the text. A user
who blocks the bot is unlinked (`telegram_chat_id = null`).

### Email (Resend)

`RESEND_API_KEY` + `EMAIL_FROM` (e.g. `AaGaya <alerts@yourdomain>`, verified domain). HTML + text,
`Idempotency-Key: notification-<id>`. Resend's default limit is 2 requests/s, which the queue limiter
respects.

### Web push

VAPID keys from `npx web-push generate-vapid-keys`. Payload is `WebPushPayload` (`title`, `body`,
`url`, `image?`, `tag`), TTL 6h, urgency high. `tag` is per size, so a newer alert for the same size
replaces the old one. 404/410 subscriptions are deleted; other failures bump `failure_count`.

## Operations

- Boot log shows which channels are live vs dev.
- Every minute: `last 1m: checks 12 ok / 1 failed · 2 alerts · 30 notifications · sends 28 ok / 0 failed` plus non-empty queue depths.
- SIGINT/SIGTERM: stop the scheduler and bot, let in-flight jobs finish, close queues, DB and Redis
  (forced exit after 30s, or on a second signal).
- Scheduler backpressure: per store it never claims more listings than the rate limit can check
  within one lease (`CHECK_LEASE_SEC`), so leases don't expire while jobs wait in the queue.
- A snapshot with zero sizes is treated as a parse failure (otherwise every size would be marked
  removed and the next good fetch would fire false restock alerts).
