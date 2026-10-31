# AaGaya design system v2

**Quiet surfaces, one loud moment.** The brand (cream, ink, volt, Anton, Hinglish) stays. What changes is volume: hairlines instead of 2px borders, soft elevation instead of hard shadows, Anton only where a headline should hit, and volt reserved for the one action or one win on a screen. Tokens live in `apps/web/src/app/globals.css`, primitives in `src/components/ui/*`.

## Type

| Role | Face | Size / line-height | Use |
|---|---|---|---|
| Display XL | Anton, uppercase | 52/0.95 → 80 (sm) → 104 (lg) | Landing hero only |
| Display L | Anton | 40/1 → 56 (sm) | Marketing section titles, success moments (`#37`) |
| Display M | Anton | 36/1 → 48 (sm) | App page titles (Watchlist, Settings, Ops, Waitlist) |
| Title | DM Sans 600, −0.015em | 20/28 (`text-xl`) | Card & panel titles, product names |
| Subtitle | DM Sans 600 | 17/24 | List item titles, FAQ questions |
| Body L | DM Sans 400 | 18/28 | Marketing lead paragraphs, max 34em |
| Body | DM Sans 400 | 16/24 (marketing) · 15/22 (app) | Default |
| Small | DM Sans 400/500 | 14/20 | Helper text, table cells |
| Caption | DM Sans 500 | 13/18 | Meta, timestamps, chips |
| Eyebrow | DM Mono 500, uppercase, 0.12em | 12/16 | Section labels; one per section |

Anton never appears in panels, sheets, tables or buttons. Numbers in tables and stats use `tabular-nums`. Body text is held to 60–68ch.

## Space and grid

Spacing uses a 4pt base: 4 · 8 · 12 · 16 · 20 · 24 · 32 · 48 · 64 · 96 · 128.
- Container is `max-w-6xl` (1152) with 20px gutters on phones, 24px on `sm` and 32px on `lg`. Reading pages use `max-w-3xl`.
- Section rhythm is `py-16` on phones and `py-28` on desktop. A title sits 12px above its lead, and the lead sits 40px above the content.
- Card padding is 20 on phones and 24 on desktop; dense cards use 16. Gaps inside a card are 12 or 16, gaps between cards 16 or 24.

## Radii

`rounded-md` (6) is for badges. `rounded-xl` (12) covers buttons, inputs, size chips and tiles. `rounded-2xl` (16) is for app cards and table wrappers. `rounded-3xl` (24) is for marketing panels, sheets and the join card. `rounded-full` is for pills, avatars and switches. Nothing else.

## Elevation

| Level | Token | Use |
|---|---|---|
| 0 | 1px `line` border, no shadow | Rows, tables, inline panels |
| 1 | `shadow-e1` + 1px `line` | Cards on paper |
| 2 | `shadow-e2` | Hover lift, popovers, sticky bars |
| 3 | `shadow-e3` | Sheets, toasts, the hero phone |
| Signature | `shadow-hard` (6px ink offset) + 2px ink border | **At most one per page**: the join card, the waitlist success card |

## Colour roles

- **Ink `#121210`** is text, the default strong button, and dark sections. **Muted `#5d5b53`** is secondary text; **faint `#706d64`** is tertiary/meta (≥4.5:1 on paper).
- **Paper `#f4f1e8`** is the page, **paper-2 `#ebe6d7`** the sunken fill (input wells, skeletons), and **card `#fffdf7`** the raised surface. Hairlines are `line #e2dccb`, inputs use `line-strong #cfc8b4` at rest, and focus is ink.
- **Volt `#c6ff3d`** is the accent fill, only for: the primary conversion CTA (one per view), a selected state, the hero highlight swipe, and success badges. It never appears as text on light surfaces. It is fine as text on ink. Progress fills are ink on light surfaces and volt on ink.
- **Coral (`hot`) `#ff5a36`** marks sold-out and error fills; `hot-ink #b8321a` is the text form and `hot-soft` the background.
- **Mint `#16b26a`** marks in-stock; `mint-ink #0b6b3f` is the text form and `mint-soft` the background.
- WhatsApp green (`wa`) appears only on WhatsApp actions such as share. Store accents appear only in store marks.

## Components

- **Button.** `volt` is the conversion CTA, with a 2px ink border and a 3px ink "keycap" lip that collapses on press. `primary` is flat ink. `outline` is card fill with a 1px line border and `shadow-e1`. `ghost` is text only. Sizes: sm 36, md 44, lg 48, xl 56 (all `rounded-xl`). Every variant has hover, `active` (press), `focus-visible` (ink outline, volt on dark) and `disabled` (paper-2 fill, muted text, no lip; ≥4.5:1), and shows a spinner plus `aria-busy` while loading (the spinner replaces any trailing arrow). Icons are 16px in sm/md and 20px in lg/xl.
- **Input.** 48px tall (56 for hero fields), `rounded-xl`, card fill, a 1px `line-strong` border; hover darkens the border, focus turns it ink and adds a 4px volt/50 halo. An error turns the border `hot-ink`, switches the focus halo to the coral tint, and puts the message below with `role=alert`. Prefixes such as `+91` sit in a sunken segment.
- **Chip.** 36–40px, `rounded-full`, with a 1px line border; selected chips get ink border, volt fill and a small ink check badge on the corner (it never changes the chip's width, so nothing reflows on tap). Used for filters, survey answers and channels.
- **Size chip.** `rounded-xl`, 64px tall. A sold-out size is a dashed border on paper, in-stock is a mint tint, and selected is volt plus an ink border.
- **Badge.** 20–22px, `rounded-md` or pill, 12px semibold, a soft tint plus ink-coloured text. Badges carry no borders and no rotation.
- **Card.** card fill, 1px line, `shadow-e1`, `rounded-2xl` (app) or `rounded-3xl` (marketing). Hover lifts to `shadow-e2` only when the whole card is a link.
- **Header CTA (waitlist mode).** Ink, never volt: the page's join card owns the volt action. It hides while the in-page join card is on screen, is absent on `/waitlist` and `/login`, is 44px tall on phones, and focuses the number field. Nav collapses to the menu below `lg`.
- **Confirm dialog** (`ui/confirm.tsx`). Destructive actions only (delete account, leave the waitlist): Cancel is focused first, the coral button names the action.
- **Sheet.** Bottom sheet on phones, dialog on `sm` and up, `rounded-3xl`, `shadow-e3`, no ink border. The title is Title (DM Sans), not Anton.
- **Toast.** An ink pill with paper text and a volt icon/action, `shadow-e3`; no hard shadow.
- **Table.** 1px line wrapper, `rounded-2xl`, 13px headers in muted, 14px cells, right-aligned numbers, row hover `paper/60`.
- **Sticker** (signature). A rotated, uppercase volt tag. Allowed once per page, on hero or celebration moments only.
- **Waitlist pieces** (`src/components/waitlist/*`). The join card is the landing's signature surface. Founding progress has three phases so low counts never look empty: 0–9 pitches position ("You could be #4"), 10–99 shows a bar and spots left, and at the goal it reads "Founding 100 is full". The success card is the one ink celebration surface (volt `#37`, a single sticker); the survey uses Chips, saves as you go and shows "Saved" inline.

## Motion

Timings: 120ms press, 180ms hover/state, 240ms enter (ease `cubic-bezier(.2,.8,.2,1)`), and a spring (stiffness ~380, damping ~30) for sheets and celebratory entrances. Motion marks a change (alert landed, size selected, joined). Ambient loops are limited to the hero phone and one live dot per view, and the bell does a single nudge when a new alert arrives. Confetti is for joining the waitlist and creating a watch only. `prefers-reduced-motion` freezes loops on their final frame and drops transforms; MotionConfig is set to `reducedMotion="user"`.

## Imagery and illustration

Product imagery sits on card fill, `object-contain`, `rounded-2xl`, with no ink frames. Illustrations are flat, ink-outlined 2px, with one volt and one coral accent at most, as in the empty shoebox. The hero phone is a realistic device: thin bezel, true WhatsApp UI colours, soft `shadow-e3`; its stickers are limited to the single "In stock" tag. No stock photos and no gradients except the faint volt glow behind the hero.

## Copy

Mostly English with Hinglish at the emotional beats ("Aa gaya!", "Jaldi karo", "Seedha jawab"). Headlines carry no emoji. Buttons are verbs ("Join the waitlist", "Copy link"). The founder-editable waitlist copy (perks, share message) lives in `src/lib/waitlist-copy.ts`.
