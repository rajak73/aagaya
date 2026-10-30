import { discountPercent, formatPaise, type WebPushPayload } from "@aagaya/shared";

/**
 * Alert copy. Written once as plain text (title + body, stored on every notification row and
 * shown in the in-app inbox / dev outbox), then rendered per channel below.
 */

export type AlertKind = "restock" | "price_drop";

export interface AlertContext {
  kind: AlertKind;
  productTitle: string;
  brand: string | null;
  colorLabel: string | null;
  sizeLabel: string;
  storeName: string;
  /** Current selling price of the size. */
  pricePaise: number | null;
  /** Price before a drop (price_drop only). */
  oldPricePaise: number | null;
  mrpPaise: number | null;
  /** The watcher's own price target, if they set one. */
  targetPricePaise: number | null;
}

export interface AlertCopy {
  title: string;
  body: string;
}

/** "M" -> "Size M"; "UK 9", "EU 42", "Free Size" stay as they are. */
export function displaySize(label: string): string {
  const s = label.trim();
  if (/size/i.test(s) || /^(uk|us|eu|ind?|fr|jp)\s*\d/i.test(s)) return s;
  return `Size ${s}`;
}

/** "Gully Sole Court Classic Lo 'Masala' (Turmeric / White)", without repeating the brand or colour. */
export function productName(ctx: Pick<AlertContext, "productTitle" | "brand" | "colorLabel">): string {
  const title = ctx.productTitle.trim();
  const brand = ctx.brand?.trim();
  let name = brand && !title.toLowerCase().startsWith(brand.toLowerCase()) ? `${brand} ${title}` : title;
  const color = ctx.colorLabel?.trim();
  if (color && !name.toLowerCase().includes(color.toLowerCase())) name += ` (${color})`;
  return name;
}

function priceWithDiscount(price: number, mrp: number | null): string {
  const pct = discountPercent(price, mrp);
  return pct && pct >= 5 ? `${formatPaise(price)} (${pct}% off)` : formatPaise(price);
}

export function alertCopy(ctx: AlertContext): AlertCopy {
  const size = displaySize(ctx.sizeLabel);
  const name = productName(ctx);

  if (ctx.kind === "restock") {
    const at = ctx.pricePaise != null ? ` at ${priceWithDiscount(ctx.pricePaise, ctx.mrpPaise)}` : "";
    return {
      title: `Aa gaya! ${size} is back 🎉`,
      body: `${name} — ${size} is back in stock on ${ctx.storeName}${at}. Jaldi karo, it may not last!`,
    };
  }

  const now = formatPaise(ctx.pricePaise);
  const move =
    ctx.oldPricePaise != null && ctx.oldPricePaise > (ctx.pricePaise ?? 0)
      ? `dropped from ${formatPaise(ctx.oldPricePaise)} to ${now}`
      : `is now ${now}`;
  const target = ctx.targetPricePaise != null ? `, within your ${formatPaise(ctx.targetPricePaise)} budget` : "";
  return {
    title: `Price drop! ${size} now ${now} 📉`,
    body: `${name} — ${size} ${move} on ${ctx.storeName}${target}. Mauka hai, grab it before it's gone!`,
  };
}

// ---------------------------------------------------------------- per-channel renderers

/** A URL a third party (Telegram button, email client) can open: https and not a local host. */
export function isPublicUrl(url: string | null | undefined): url is string {
  if (!url) return false;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && !/^(localhost|127\.|0\.0\.0\.0|\[::1\])/.test(u.hostname);
  } catch {
    return false;
  }
}

/** Resolve a possibly relative image path (demo store) against the app URL. */
export function absoluteUrl(url: string | null | undefined, base: string): string | null {
  if (!url) return null;
  try {
    return new URL(url, base).toString();
  } catch {
    return null;
  }
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const truncate = (s: string, max: number) => (s.length <= max ? s : `${s.slice(0, max - 1)}…`);

/**
 * WhatsApp template body params for WHATSAPP_RESTOCK_TEMPLATE (see README for the template text):
 * {{1}} product, {{2}} size, {{3}} what happened, {{4}} store, {{5}} price line.
 * Meta rejects params containing newlines, tabs or 4+ consecutive spaces.
 */
export function whatsappAlertParams(ctx: AlertContext): string[] {
  const clean = (s: string) => truncate(s.replace(/\s+/g, " ").trim(), 120) || "-";
  const price =
    ctx.pricePaise == null
      ? "check the price on the site"
      : ctx.kind === "price_drop" && ctx.oldPricePaise != null && ctx.oldPricePaise > ctx.pricePaise
        ? `now ${formatPaise(ctx.pricePaise)} (was ${formatPaise(ctx.oldPricePaise)})`
        : `now ${priceWithDiscount(ctx.pricePaise, ctx.mrpPaise)}`;
  return [
    clean(productName(ctx)),
    clean(ctx.sizeLabel),
    ctx.kind === "restock" ? "is back in stock" : "just dropped in price",
    clean(ctx.storeName),
    clean(price),
  ];
}

/**
 * Telegram HTML caption/message. The link goes inline when it can't be an inline button.
 * Telegram's limits (1024 caption / 4096 text) count visible characters after HTML parsing.
 */
export function renderTelegram(copy: AlertCopy, url: string | null, opts: { maxLength: number }): string {
  const link = url && !isPublicUrl(url) ? `\n\nBuy now: ${url}` : "";
  const room = opts.maxLength - copy.title.length - 2 - link.length;
  return `<b>${escapeHtml(copy.title)}</b>\n\n${escapeHtml(truncate(copy.body, Math.max(room, 20)))}${escapeHtml(link)}`;
}

export function renderEmail(
  copy: AlertCopy,
  opts: { url: string | null; imageUrl: string | null; appUrl: string },
): { subject: string; html: string; text: string } {
  const url = opts.url ?? opts.appUrl;
  const manage = `${opts.appUrl}/dashboard`;
  const img = isPublicUrl(opts.imageUrl)
    ? `<img src="${escapeHtml(opts.imageUrl)}" alt="" width="240" style="display:block;max-width:100%;border-radius:12px;margin:0 0 20px">`
    : "";
  const html = `<!doctype html>
<html><body style="margin:0;padding:24px;background:#f6f6f4;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#111">
<div style="max-width:480px;margin:0 auto;background:#fff;border-radius:16px;padding:28px">
<p style="margin:0 0 16px;font-size:13px;letter-spacing:.04em;text-transform:uppercase;color:#666">AaGaya alert</p>
${img}<h1 style="margin:0 0 12px;font-size:22px;line-height:1.3">${escapeHtml(copy.title)}</h1>
<p style="margin:0 0 24px;font-size:16px;line-height:1.5">${escapeHtml(copy.body)}</p>
<a href="${escapeHtml(url)}" style="display:inline-block;background:#111;color:#fff;text-decoration:none;padding:12px 22px;border-radius:999px;font-weight:600">Buy now</a>
<p style="margin:28px 0 0;font-size:12px;color:#888;line-height:1.5">You're getting this because you asked AaGaya to watch this size. <a href="${escapeHtml(manage)}" style="color:#888">Manage your alerts</a>.</p>
</div></body></html>`;
  const text = `${copy.title}\n\n${copy.body}\n\nBuy now: ${url}\n\n—\nYou're getting this because you asked AaGaya to watch this size. Manage your alerts: ${manage}`;
  return { subject: copy.title, html, text };
}

export function renderWebPush(
  copy: AlertCopy,
  opts: { url: string | null; imageUrl: string | null; appUrl: string; tag: string | null },
): WebPushPayload {
  return {
    title: copy.title,
    body: copy.body,
    url: opts.url ?? opts.appUrl,
    ...(opts.imageUrl ? { image: opts.imageUrl } : {}),
    ...(opts.tag ? { tag: opts.tag } : {}),
  };
}

/** One readable line for the dev outbox log. */
export function devOutboxLine(channel: string, to: string, copy: AlertCopy, url: string | null): string {
  return `[dev outbox] ${channel} → ${to} · ${copy.title} · ${copy.body}${url ? ` · ${url}` : ""}`;
}
