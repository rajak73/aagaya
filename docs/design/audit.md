# AaGaya — design audit (pre-polish)

Screens: 390×844 and 1440×900, every page (`/`, `/track`, `/login`, `/dashboard`, `/dashboard/settings`, `/p/:id`, `/demo-store`, `/demo-store/p/:id`, `/dev/outbox`, `/admin`).
The bones are good: the core loop is fast, copy has a real voice, OTP UX and error copy are excellent, focus states and tap targets are solid, nothing overflows at 390px. What reads as amateur is almost entirely **visual volume control**: every element is shouting at the same level.

## P0 — fix first (these are what make it look "template")

1. **Everything has a 2px ink border and a hard offset shadow.** Header rule, buttons, inputs, cards, chips, store badges, size chips, price badges, stickers, the phone, settings panels, the inbox panel. When every surface is a sticker, nothing is the hero. Senior work reserves the signature for one or two moments per screen.
2. **The display face is used for every heading.** Anton uppercase appears on panel titles ("INBOX", "ALERTS GO TO", "YOU", "LIVE SIZES", "HISTORY", "WAITING 1"), sheet titles and empty states. Display type is a megaphone; in app UI it flattens hierarchy and slows reading. Hero: 120px on desktop and 3 lines at 76px on phones, so the headline takes the whole first screen.
3. **No type scale.** ~20 arbitrary sizes in use (`text-[26px]`, `[30px]`, `[34px]`, `[42px]`, `[44px]`, `[52px]`, 10/11/13/15/17px…). Eyebrows are 11px mono at 0.18em tracking, too small and too wide.
4. **Volt is spent everywhere.** Primary CTA, the secondary header CTA, selected chips, the "19% OFF" badge, the restock-radar card, the avatar, switches, stickers, link underlines. When volt is also decoration, the main action stops standing out. The disabled volt CTA (washed-out yellow with a grey hard shadow) looks broken.
5. **Rotation everywhere.** Stickers, step cards (`md:-rotate-1`), store tiles, boutique chips, the error icon tile and the 404 sticker are all tilted. One tilt per page is energy. Ten is noise.

## P1 — consistency

6. **Components drift.** There are four input treatments (paste box with hard shadow, OTP phone with a small hard shadow, settings input with a 2px/20% border on a sunken fill, a 1px demo-admin input) and three outline buttons (hard shadow, `ghost + border-ink/15`, plain). Chips use `border-ink/15` in one place and solid ink in another.
7. **Radii proliferate.** 8, 12, 16, 22, 24, 28, 32, 36 and 46px all appear, often on neighbouring surfaces.
8. **Surfaces compete inside one column.** The product page stacks a black "1 PERSON" banner, a volt "radar" card and a white bordered tile. The track page puts a mint box with a hard-shadow button above the price card, above a hard-shadow CTA.
9. **Spacing rhythm is ad hoc.** Card padding is 3.5, 4, 5, 6 or 7 units with no rule. Section padding switches between py-16, py-20 and py-24. Mobile gutter is 16px, which feels tight next to the large type.
10. **Ambient motion.** The bell wiggles forever while unread, several pulse rings run at once, size-chip skeletons throb, and the loading icon bounces. Motion should mark change, not decorate.

## P2 — finish

11. **Empty and zero states advertise emptiness.** The product page leads with a big volt card saying "NO RESTOCKS SPOTTED YET" next to a huge "0". Empty boxes are dashed everywhere. Admin shows walls of zeros at the same weight as real numbers.
12. **Emoji stand in for icons** in headings and eyebrows ("Hey sneakerhead 👋", "Aa gaya! 🎉" group title). Keep emoji in toasts and chat copy, not in structural UI.
13. **Icon sizes vary** (12, 14, 16, 18, 20, 24px) inside the same controls. The stroke weight is fine.
14. **Mobile ergonomics.** The hero phone is 540px tall, so on phones the proof sits under a full screen of mockup. The dashboard H1 wraps to two 64px lines. The sticky CTA's disabled state is low-contrast.
15. **Pre-launch mismatch.** "Track a link" is the main CTA everywhere, but in waitlist mode a real link can't be tracked. Header, hero, footer and empty states promise something the product won't do yet.

## Keep (QA-approved, and it's the brand)

Volt/ink/cream palette, Anton for headlines, the Hinglish voice ("Aa gaya!", "Jaldi karo"), the WhatsApp phone story, the OTP flow (paste/autofill, honest countdowns, dev-code helper), friendly error copy, the 44px tap targets, focus rings, undo-delete, and the demo store as a separate "real-looking" shop.
