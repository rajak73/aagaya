# Waitlist playbook: Founding 100 in 14 days

Goal: find out whether people want AaGaya before paying for WhatsApp API, proxies and hosting.
The waitlist is live at `/` (`LAUNCH_MODE=waitlist`). Watch the results at `/admin/waitlist`.

## What "validated" means

The scorecard on `/admin/waitlist` tracks these four numbers.

| Signal | Target | Why it matters |
|---|---|---|
| Sign-ups | 100 | Enough real people to trust the other three numbers |
| Joined through a friend's link | ≥ 30% | People tell friends without being paid to, so growth can be cheap |
| Size sells out "often" or "always" | ≥ 40% | The pain is real and frequent, not a once-a-year annoyance |
| Would pay ₹49/month ("yes") | ≥ 20% | There's a business beyond affiliate commission |

Two more signals to read by hand:

- **"What are you waiting for?" links.** Real product links mean real intent.
- **"Where do you shop?" answers for stores we don't support.** These tell you which store to
  add first.

### Decide on day 14

| Result | What to do |
|---|---|
| All 4 targets met | Launch: invite the Founding 100 in batches from `/admin/waitlist` while still in waitlist mode (an invite gives early access; tell them yourself), buy the WhatsApp Cloud API number, a proxy and hosting, then switch `LAUNCH_MODE=open`. |
| Sign-ups ≥ 100 but low pain or low "would pay" | Launch free with affiliate revenue only. Watch retention before building a paid plan. |
| Under 50 sign-ups after real effort | Change the pitch before changing the product. Try one niche, e.g. "sneaker drops only" or "Myntra sale sizes only", and run another 7 days. |

## Where the first 100 come from

| Where | How | Expected |
|---|---|---|
| Your own network | Send personal WhatsApp messages to 40–50 friends who shop online. Not a broadcast: one message each. | 20–30 |
| College / hostel / office WhatsApp groups | Post once per group, with your referral link | 15–25 |
| Reddit: r/IndianSneakers, r/IndianFashionAddicts, r/indiasocial, city subs | Write a "built this because my size kept selling out" story post. Be honest, ask for feedback, link at the end. | 15–30 |
| Instagram sneaker and streetwear meme pages | DM 10 small pages (5k–50k followers). Offer to give their followers Founding spots first. | 10–30 |
| X (Twitter) sneaker community | Post a short demo video: paste link → restock in the demo store → WhatsApp ping | 5–15 |
| Referrals | Each person who joins gets "move up 5 spots per friend" plus a WhatsApp share button | +30% on top |

Always add UTM tags, so `/admin/waitlist` shows which channel works. The referral link already
counts itself.

`https://<your-domain>/?utm_source=reddit&utm_campaign=sneakers`
`https://<your-domain>/?utm_source=instagram&utm_campaign=<page-name>`

## Ready-to-send messages

**Personal WhatsApp (to friends):**
> Bhai ek cheez bana raha hoon: jab Myntra/AJIO pe tera size sold out ho, toh wapas aate hi
> WhatsApp pe ping aayega. Abhi waitlist khuli hai, pehle 100 ko early access. 2 second ka kaam
> hai, join kar le aur bata kaisa laga: <link>

**Group message:**
> Kisi ka bhi favourite sneaker/tee size sold out hota hai? 😩 Humne AaGaya banaya hai: link paste
> karo, size choose karo, restock hote hi WhatsApp ping. Launch se pehle Founding 100 ka waitlist
> chal raha hai 👉 <link>

**Reddit post title ideas:**
- "My size kept selling out on Myntra, so I built a WhatsApp restock alert. Looking for feedback"
- "Made a tool that pings you on WhatsApp when your sold-out sneaker size restocks (India)"

**Instagram DM to a page:**
> Hey! Love your page. We're launching AaGaya, which sends WhatsApp alerts when sold-out sneaker
> sizes restock on Myntra, AJIO, Superkicks and more. We'd love to give your followers first
> access to our Founding 100. Can we send you a link for a story? No paid promo, just early access
> for your community.

## Daily routine (15 minutes)

1. Open `/admin/waitlist` and note sign-ups, sources and the scorecard.
2. Read new "What are you waiting for?" links. Every week, reply to 3–5 people personally:
   "Saw you're waiting for X, which size?" These conversations are the real validation.
3. Post in one new place, and double down on whichever source shows the most sign-ups.
4. Click **Download CSV** every few days as a backup.

## Before switching to launch

See "Going live" in the README: the WhatsApp Cloud API templates, Telegram bot, a proxy for
AJIO, affiliate accounts, a CAPTCHA on OTP, privacy policy and terms, and `CLIENT_IP_HEADER` for
your host. Invite Founding members from `/admin/waitlist` first (in waitlist mode an invite is
early access; the app doesn't message them), then set `LAUNCH_MODE=open`.
