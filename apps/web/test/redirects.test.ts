import { signedNotificationPath } from "@aagaya/shared/signing";
import { beforeEach, describe, expect, it } from "vitest";
import { clicks, eq, notifications, products, stores } from "@aagaya/db";
import { GET as notificationRedirect } from "@/app/r/n/[id]/route";
import { GET as productRedirect, HEAD as productRedirectHead } from "@/app/r/p/[id]/route";
import { safeOutbound } from "@/server/redirects";
import { db, idCtx, makeEvent, makeNotification, makeProduct, makeStore, makeUser, request, resetState, snapshot } from "./helpers";

const BROWSER = { "user-agent": "Mozilla/5.0 (Linux; Android 14) Chrome/130 Mobile Safari/537.36" };

let fixture: Awaited<ReturnType<typeof makeProduct>>;

beforeEach(async () => {
  await resetState();
  const store = await makeStore({ affiliateTemplate: "https://aff.example/go?u={url}&id=7" });
  fixture = await makeProduct(store, snapshot("kicks", { "UK 9": false }, { url: "https://teststore.example/products/kicks" }));
});

describe("/r/p/:id", () => {
  it("302s to the affiliate-wrapped stored URL and logs the click with its source", async () => {
    const user = await makeUser();
    const res = await productRedirect(
      request(`/r/p/${fixture.product.id}?s=dashboard`, { token: user.token, headers: BROWSER }),
      idCtx(fixture.product.id),
    );
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(
      `https://aff.example/go?u=${encodeURIComponent("https://teststore.example/products/kicks")}&id=7`,
    );
    const [click] = await db().select().from(clicks);
    expect(click).toMatchObject({ productId: fixture.product.id, userId: user.id, source: "dashboard", notificationId: null });
  });

  it("ignores attacker-supplied targets: only the stored product URL is ever used", async () => {
    const res = await productRedirect(
      request(`/r/p/${fixture.product.id}?s=https://evil.example&url=https://evil.example&next=//evil.example`, { headers: BROWSER }),
      idCtx(fixture.product.id),
    );
    expect(res.headers.get("location")).toMatch(/^https:\/\/aff\.example\/go\?u=https%3A%2F%2Fteststore\.example/);
    const [click] = await db().select().from(clicks);
    expect(click!.source).toBe("product_page"); // unknown source falls back
  });

  it("unknown or malformed ids go home", async () => {
    for (const id of ["999999", "abc", "0", "-1", "1e3", "../../etc"]) {
      const res = await productRedirect(request(`/r/p/${id}`, { headers: BROWSER }), idCtx(id));
      expect(res.status).toBe(302);
      expect(res.headers.get("location")).toBe("/");
    }
    expect(await db().select().from(clicks)).toHaveLength(0);
  });

  it("refuses non-http(s) product URLs even if one got stored", async () => {
    await db().update(products).set({ url: "javascript:alert(1)" });
    await db().update(stores).set({ affiliateTemplate: null });
    const res = await productRedirect(request(`/r/p/${fixture.product.id}`, { headers: BROWSER }), idCtx(fixture.product.id));
    expect(res.headers.get("location")).toBe("/");
    expect(safeOutbound("data:text/html,hi", null)).toBeNull();
    expect(safeOutbound("https://ok.example/p", null)).toBe("https://ok.example/p");
  });

  it("link-preview bots and HEAD requests are redirected but not counted", async () => {
    const bot = await productRedirect(
      request(`/r/p/${fixture.product.id}`, { headers: { "user-agent": "WhatsApp/2.23.20.0 A" } }),
      idCtx(fixture.product.id),
    );
    expect(bot.status).toBe(302);
    const head = await productRedirectHead(
      request(`/r/p/${fixture.product.id}`, { method: "HEAD", headers: BROWSER }),
      idCtx(fixture.product.id),
    );
    expect(head.status).toBe(302);
    expect(await db().select().from(clicks)).toHaveLength(0);
  });
});

const SECRET = process.env.SESSION_SECRET!;

describe("/r/n/:id", () => {
  it("logs the click and marks the recipient's in-app notifications for that event read", async () => {
    const alice = await makeUser("+919800000001");
    const bob = await makeUser("+919800000002");
    const { product, variants } = fixture;
    const event = await makeEvent(product.id, variants["UK 9"]!.id);
    const base = { productId: product.id, eventId: event.id };
    const whatsapp = await makeNotification({ ...base, userId: alice.id, channel: "whatsapp" });
    const aliceInapp = await makeNotification({ ...base, userId: alice.id, channel: "inapp" });
    const bobInapp = await makeNotification({ ...base, userId: bob.id, channel: "inapp" });

    // tapped in WhatsApp, not logged in
    const segment = signedNotificationPath(whatsapp.id, SECRET).split("/").pop()!;
    const res = await notificationRedirect(request(`/r/n/${segment}`, { headers: BROWSER }), idCtx(segment));
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toMatch(/^https:\/\/aff\.example\/go\?u=/);

    const [click] = await db().select().from(clicks);
    expect(click).toMatchObject({ productId: product.id, notificationId: whatsapp.id, userId: alice.id, source: "notification" });
    const readAt = async (id: number) =>
      (await db().select({ r: notifications.readAt }).from(notifications).where(eq(notifications.id, id)))[0]!.r;
    expect(await readAt(aliceInapp.id)).not.toBeNull();
    expect(await readAt(bobInapp.id)).toBeNull();
  });

  it("unsigned or forged links still redirect but record nothing", async () => {
    const alice = await makeUser("+919800000001");
    const { product, variants } = fixture;
    const event = await makeEvent(product.id, variants["UK 9"]!.id);
    const base = { productId: product.id, eventId: event.id, userId: alice.id };
    const whatsapp = await makeNotification({ ...base, channel: "whatsapp" });
    const inapp = await makeNotification({ ...base, channel: "inapp" });

    for (const segment of [`${whatsapp.id}`, `${whatsapp.id}.AAAAAAAAAAAAAAAA`, `${whatsapp.id}.`]) {
      const res = await notificationRedirect(request(`/r/n/${segment}`, { headers: BROWSER }), idCtx(segment));
      expect(res.status).toBe(302);
      if (!segment.endsWith(".")) expect(res.headers.get("location")).toMatch(/^https:\/\/aff\.example\/go\?u=/);
    }
    expect(await db().select().from(clicks)).toHaveLength(0);
    const [row] = await db().select({ r: notifications.readAt }).from(notifications).where(eq(notifications.id, inapp.id));
    expect(row!.r).toBeNull();
  });

  it("unknown notification -> home", async () => {
    const res = await notificationRedirect(request(`/r/n/424242`, { headers: BROWSER }), idCtx(424242));
    expect(res.headers.get("location")).toBe("/");
  });
});
