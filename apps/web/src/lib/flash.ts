"use client";

const KEY = "aagaya:flash-toast";

/** Queue a toast for the next page load (survives a hard navigation). Best effort. */
export function flashToast(message: string) {
  try {
    window.sessionStorage.setItem(KEY, message);
  } catch {
    // storage unavailable: the toast is simply skipped
  }
}

/** The queued toast, if any (removed once read). */
export function takeFlashToast(): string | null {
  try {
    const msg = window.sessionStorage.getItem(KEY);
    if (msg) window.sessionStorage.removeItem(KEY);
    return msg;
  } catch {
    return null;
  }
}
