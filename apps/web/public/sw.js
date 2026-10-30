/* AaGaya web-push service worker.
 * Payload (JSON) = WebPushPayload from @aagaya/shared: { title, body, url, image?, tag? }.
 * Shows the alert, and on click focuses an open AaGaya tab on that URL or opens a new one.
 */

const ICON = "/icons/icon-192.png";
const BADGE = "/icons/badge-96.png";

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

function parsePayload(event) {
  if (!event.data) return null;
  try {
    return event.data.json();
  } catch {
    const text = event.data.text();
    return text ? { title: "AaGaya", body: text, url: "/dashboard" } : null;
  }
}

self.addEventListener("push", (event) => {
  const data = parsePayload(event) || {};
  const title = data.title || "Aa gaya! 🎉";
  const options = {
    body: data.body || "A size you're watching is back in stock.",
    icon: ICON,
    badge: BADGE,
    image: data.image || undefined,
    tag: data.tag || undefined,
    // Same tag replaces the older alert for that size; renotify makes the replacement buzz again.
    renotify: Boolean(data.tag),
    requireInteraction: false,
    timestamp: Date.now(),
    data: { url: data.url || "/dashboard" },
    actions: [{ action: "buy", title: "Buy now" }],
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const raw = (event.notification.data && event.notification.data.url) || "/dashboard";
  const target = new URL(raw, self.location.origin).href;

  event.waitUntil(
    (async () => {
      const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      // Reuse a tab that's already on the target URL.
      for (const client of all) {
        if (client.url === target && "focus" in client) return client.focus();
      }
      // Tracking redirects (/r/n/:id) go to the store, so always open those fresh.
      if (self.clients.openWindow) return self.clients.openWindow(target);
      return undefined;
    })(),
  );
});

// Browsers occasionally rotate subscriptions; re-subscribe and tell the API (cookie auth is same-origin).
self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(
    (async () => {
      try {
        const res = await fetch("/api/push/vapid", { credentials: "same-origin" });
        const { publicKey } = await res.json();
        if (!publicKey) return;
        const padding = "=".repeat((4 - (publicKey.length % 4)) % 4);
        const raw = atob((publicKey + padding).replace(/-/g, "+").replace(/_/g, "/"));
        const key = Uint8Array.from(raw, (c) => c.charCodeAt(0));
        const sub = await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
        const json = sub.toJSON();
        await fetch("/api/push/subscribe", {
          method: "POST",
          credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ endpoint: json.endpoint, keys: json.keys }),
        });
        if (event.oldSubscription) {
          await fetch("/api/push/unsubscribe", {
            method: "POST",
            credentials: "same-origin",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ endpoint: event.oldSubscription.endpoint }),
          });
        }
      } catch {
        // Nothing to do: the user can re-enable push from settings.
      }
    })(),
  );
});
