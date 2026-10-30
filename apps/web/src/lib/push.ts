"use client";

import { api } from "./api";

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

export class PushError extends Error {
  constructor(
    public readonly reason: "unsupported" | "denied" | "no-key" | "failed",
    message: string,
  ) {
    super(message);
  }
}

/** Ask permission, subscribe this browser and register it with the API. */
export async function enablePush(): Promise<void> {
  if (!pushSupported()) throw new PushError("unsupported", "This browser can't do push notifications.");
  const key = await vapidKey();
  if (!key) throw new PushError("no-key", "Push isn't configured on this server yet.");
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new PushError("denied", "Notifications are blocked for this site.");
  const reg = await registration();
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    // Some browsers (no push service, private windows) never settle; don't spin forever.
    sub = await Promise.race([
      reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(key) }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new PushError("failed", "The browser's push service didn't respond. Try again, or use Chrome / Firefox / Safari.")), 15_000),
      ),
    ]);
  }
  const json = sub.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
    throw new PushError("failed", "The browser returned an incomplete subscription.");
  }
  await api.pushSubscribe({ endpoint: json.endpoint, keys: { p256dh: json.keys.p256dh, auth: json.keys.auth } });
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
