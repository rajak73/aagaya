import { describe, expect, it } from "vitest";
import { displayColor } from "@aagaya/shared";
import {
  alertCopy,
  displaySize,
  isPublicUrl,
  productName,
  renderEmail,
  renderTelegram,
  renderVerifyEmail,
  renderWebPush,
  whatsappAlertParams,
  type AlertContext,
} from "../src/messages";

const ctx = (over: Partial<AlertContext> = {}): AlertContext => ({
  kind: "restock",
  productTitle: "Court Classic Lo 'Masala'",
  brand: "Gully Sole",
  colorLabel: "Turmeric / White",
  sizeLabel: "UK 9",
  storeName: "Myntra",
  pricePaise: 429_900,
  oldPricePaise: null,
  mrpPaise: 429_900,
  targetPricePaise: null,
  ...over,
});

describe("alert copy", () => {
  it("restock", () => {
    expect(alertCopy(ctx())).toEqual({
      title: "Aa gaya! UK 9 is back 🎉",
      body: "Gully Sole Court Classic Lo 'Masala' (Turmeric / White) — UK 9 is back in stock on Myntra at ₹4,299. Jaldi karo, it may not last!",
    });
  });

  it("restock with a discount and without a known price", () => {
    expect(alertCopy(ctx({ pricePaise: 649_900, mrpPaise: 799_900 })).body).toContain("at ₹6,499 (19% off).");
    expect(alertCopy(ctx({ pricePaise: null })).body).toContain("is back in stock on Myntra. Jaldi karo");
  });

  it("price drop", () => {
    expect(alertCopy(ctx({ kind: "price_drop", pricePaise: 349_900, oldPricePaise: 429_900, targetPricePaise: 350_000 }))).toEqual({
      title: "Price drop! UK 9 now ₹3,499 📉",
      body: "Gully Sole Court Classic Lo 'Masala' (Turmeric / White) — UK 9 dropped from ₹4,299 to ₹3,499 on Myntra, within your ₹3,500 budget. Mauka hai, grab it before it's gone!",
    });
  });

  it("sizes and names read naturally", () => {
    expect(displaySize("M")).toBe("Size M");
    expect(displaySize("32")).toBe("Size 32");
    expect(displaySize("UK 9")).toBe("UK 9");
    expect(displaySize("EU42")).toBe("EU42");
    expect(displaySize("Free Size")).toBe("Free Size");
    expect(productName({ productTitle: "Gully Sole Retro Hi", brand: "gully sole", colorLabel: null })).toBe("Gully Sole Retro Hi");
    expect(productName({ productTitle: "Tee - Black", brand: null, colorLabel: "Black" })).toBe("Tee - Black");
  });
});

describe("multi-colour listings", () => {
  const v = (colorLabel: string | null, sizeLabel: string, optionValues: Record<string, string>) => ({ colorLabel, sizeLabel, optionValues });

  it("uses the listing colour when there is one, else what sets the size apart", () => {
    expect(displayColor("Black", v("Black", "UK 9", { Size: "UK 9" }))).toBe("Black");
    expect(displayColor(null, v("Almond Buff", "M", { Color: "Almond Buff", Size: "M" }))).toBe("Almond Buff");
    expect(displayColor(null, v("Almond Buff", "M", { Color: "Almond Buff", Fit: "Oversized", Size: "M" }))).toBe("Almond Buff / Oversized");
    // No size option: the other options already are the size label.
    expect(displayColor(null, v(null, "Oversized / Black", { Fit: "Oversized", Shade: "Black" }))).toBeNull();
    // Size scales (Myntra) and size-like option names are not "other options".
    expect(displayColor(null, v(null, "UK 8", { Size: "UK 8", UK: "8", US: "9", EURO: "42", "Shoe Size (UK)": "8" }))).toBeNull();
    expect(displayColor(null, v(null, "M", {}))).toBeNull();
  });

  it("flows into the copy and the WhatsApp product param", () => {
    const c = ctx({ productTitle: "Classic Hoodie", brand: "Nobero", colorLabel: "Almond Buff", sizeLabel: "M", storeName: "Nobero" });
    expect(alertCopy(c).body).toMatch(/^Nobero Classic Hoodie \(Almond Buff\) — Size M is back/);
    expect(whatsappAlertParams(c)[0]).toBe("Nobero Classic Hoodie (Almond Buff)");
  });

  it("doesn't repeat a brand the title already starts with", () => {
    expect(productName({ productTitle: "Puma Skyrocket Lite 2", brand: "Puma", colorLabel: null })).toBe("Puma Skyrocket Lite 2");
  });
});

describe("channel renderers", () => {
  it("WhatsApp params never contain newlines or empty values", () => {
    const params = whatsappAlertParams(ctx({ productTitle: "Line one\n\nline   two", storeName: "  ", pricePaise: null }));
    expect(params).toHaveLength(5);
    for (const p of params) {
      expect(p).not.toMatch(/[\n\t]| {4}/);
      expect(p.length).toBeGreaterThan(0);
    }
    expect(params[4]).toBe("check the price on the site");
    expect(whatsappAlertParams(ctx({ kind: "price_drop", pricePaise: 300_000, oldPricePaise: 400_000 }))[2]).toBe("just dropped in price");
  });

  it("Telegram escapes HTML and respects the caption limit", () => {
    const html = renderTelegram({ title: "A <b>", body: "x & y".repeat(400) }, "https://aagaya.in/r/n/1", { maxLength: 1024 });
    expect(html.startsWith("<b>A &lt;b&gt;</b>")).toBe(true);
    const visible = html.replace(/<\/?b>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
    expect(visible.length).toBeLessThanOrEqual(1024);
    expect(visible.endsWith("…")).toBe(true);
  });

  it("email has a Buy now button, a text part, and only shows public images", () => {
    const e = renderEmail(alertCopy(ctx()), { url: "https://aagaya.in/r/n/9", imageUrl: "http://localhost:3000/x.svg", appUrl: "https://aagaya.in" });
    expect(e.subject).toBe("Aa gaya! UK 9 is back 🎉");
    expect(e.html).toContain('href="https://aagaya.in/r/n/9"');
    expect(e.html).not.toContain("<img");
    expect(e.html).toContain("Gully Sole Court Classic Lo 'Masala' (Turmeric / White)");
    expect(e.text).toContain("Buy now: https://aagaya.in/r/n/9");
  });

  it("confirmation email has the link as a button and in plain text", () => {
    const url = "https://aagaya.in/verify-email?t=abc.def";
    const e = renderVerifyEmail({ url, appUrl: "https://aagaya.in" });
    expect(e.subject).toBe("Confirm your email for AaGaya alerts");
    expect(e.html).toContain(`href="${url}"`);
    expect(e.html).toContain(">Confirm email</a>");
    expect(e.text).toContain(`Confirm: ${url}`);
    expect(e.text).toMatch(/ignore this email/);
  });

  it("web push payload matches the service worker contract", () => {
    expect(renderWebPush({ title: "t", body: "b" }, { url: "https://a/r/n/1", imageUrl: null, appUrl: "https://a", tag: "x" })).toEqual({
      title: "t",
      body: "b",
      url: "https://a/r/n/1",
      tag: "x",
    });
  });

  it("isPublicUrl", () => {
    expect(isPublicUrl("https://aagaya.in/r/n/1")).toBe(true);
    expect(isPublicUrl("http://aagaya.in")).toBe(false);
    expect(isPublicUrl("https://localhost:3000")).toBe(false);
    expect(isPublicUrl("https://127.0.0.1/x")).toBe(false);
    expect(isPublicUrl("not a url")).toBe(false);
  });
});
