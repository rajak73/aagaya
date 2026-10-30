"use client";

import { api, ApiClientError } from "./api";

export type PushState = "unsupported" | "needs-install" | "denied" | "off" | "on";

const SW_URL = "/sw.js";

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const b64 = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function isIos() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}

function isStandalone() {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export function pushSupported() {
  return typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

async function registration() {
  const existing = await navigator.serviceWorker.getRegistration(SW_URL);
  if (existing) return existing;
  await navigator.serviceWorker.register(SW_URL, { scope: "/" });
  return navigator.serviceWorker.ready;
}

/** Current push state for *this* browser. */
export async function getPushState(): Promise<PushState> {
  if (typeof window === "undefined") return "unsupported";
  if (!pushSupported()) return isIos() && !isStandalone() ? "needs-install" : "unsupported";
  if (Notification.permission === "denied") return "denied";
  const reg = await navigator.serviceWorker.getRegistration(SW_URL);
  const sub = await reg?.pushManager.getSubscription();
  return sub ? "on" : "off";
}

async function vapidKey(): Promise<string | null> {
  const fromEnv = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  if (fromEnv) return fromEnv;
  try {
    return (await api.vapid()).publicKey;
  } catch {
    return null;
  }
}

export type PushFailure = "unsupported" | "private" | "service" | "denied" | "no-key" | "failed";

export class PushError extends Error {
  constructor(
    public readonly reason: PushFailure,
    message: string,
  ) {
    super(message);
  }
}

const COPY: Record<PushFailure, string> = {
  unsupported: "This browser can't do push notifications. Chrome, Firefox, Edge or Safari can — or use Telegram / WhatsApp alerts.",
  private: "Push doesn't work in private / incognito windows. Open AaGaya in a normal window to turn it on.",
  service:
    "Your browser's push service isn't reachable (common in Brave, or phones without Google services). WhatsApp and Telegram alerts still work.",
  denied:
    "Notifications are blocked here: either in this site's settings (allow them, then try again) or because this is a private / incognito window.",
  "no-key": "Push isn't configured on this server yet.",
  failed: "Couldn't turn on browser alerts. Please try again.",
};

const fail = (reason: PushFailure) => new PushError(reason, COPY[reason]);

/** Map what browsers throw while registering / subscribing to something a person can act on. */
function classify(err: unknown, stage: "register" | "subscribe"): PushError {
  if (err instanceof PushError) return err;
  const name = err instanceof DOMException || err instanceof Error ? err.name : "";
  const message = err instanceof Error ? err.message : String(err);
  if (name === "NotAllowedError") return fail(Notification.permission === "denied" ? "denied" : "private");
  // Firefox private windows / storage blocked: service workers are disabled ("The operation is insecure").
  if (stage === "register" && (name === "SecurityError" || /insecure|private|disabled|not allowed/i.test(message))) {
    return fail("private");
  }
  if (name === "NotSupportedError") return fail("unsupported");
  // Chrome refusing at the push-service step because notifications are off for this profile/window.
  if (name === "AbortError" && /permission/i.test(message)) return fail("denied");
  // Chrome without a push service (Brave by default, de-Googled Android): AbortError "push service error".
  if (name === "AbortError" || /push service/i.test(message)) return fail("service");
  if (name === "InvalidStateError") return fail("private");
  return fail("failed");
}

/** Ask permission, subscribe this browser and register it with the API. */
export async function enablePush(): Promise<void> {
  if (!pushSupported()) throw fail("unsupported");
  const key = await vapidKey();
  if (!key) throw fail("no-key");
  let permission: NotificationPermission;
  try {
    permission = await Notification.requestPermission();
  } catch (err) {
    throw classify(err, "register");
  }
  // Some private modes answer "denied" without ever asking.
  if (permission !== "granted") throw fail("denied");
  let reg: ServiceWorkerRegistration;
  try {
    reg = await registration();
  } catch (err) {
    throw classify(err, "register");
  }
  let sub: PushSubscription | null;
  try {
    sub = await reg.pushManager.getSubscription();
    if (!sub) {
      // Some browsers (no push service, private windows) never settle; don't spin forever.
      sub = await Promise.race([
        reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(key) }),
        new Promise<never>((_, reject) => setTimeout(() => reject(fail("service")), 15_000)),
      ]);
    }
  } catch (err) {
    throw classify(err, "subscribe");
  }
  const json = sub.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) throw fail("failed");
  try {
    await api.pushSubscribe({ endpoint: json.endpoint, keys: { p256dh: json.keys.p256dh, auth: json.keys.auth } });
  } catch (err) {
    // Our server refused this push service (not one we deliver to): say so instead of "try again".
    if (err instanceof ApiClientError && err.code === "BAD_REQUEST") {
      await sub.unsubscribe().catch(() => {});
      throw fail("service");
    }
    throw err;
  }
}

export async function disablePush(): Promise<void> {
  if (!pushSupported()) return;
  const reg = await navigator.serviceWorker.getRegistration(SW_URL);
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  try {
    await api.pushUnsubscribe(sub.endpoint);
  } finally {
    await sub.unsubscribe();
  }
}
