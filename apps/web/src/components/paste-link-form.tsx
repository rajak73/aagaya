"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useSyncExternalStore, useTransition } from "react";
import { ArrowRight, ClipboardPaste, Link2, Sparkles } from "lucide-react";
import { cn, trackHref } from "@/lib/utils";

const noop = () => () => {};

/** Pulls the first http(s) link out of pasted share text ("Check this out on Myntra! https://…"). */
export function extractUrl(text: string): string {
  const m = text.match(/https?:\/\/[^\s<>"']+/i);
  return (m ? m[0] : text).trim();
}

export function PasteLinkForm({
  className,
  demoUrl,
  autoFocus,
  size = "lg",
  tone = "light",
  onResubmit,
}: {
  className?: string;
  /** If set, shows a "try a demo link" shortcut. */
  demoUrl?: string;
  autoFocus?: boolean;
  size?: "md" | "lg";
  tone?: "light" | "dark";
  /**
   * Called with the link before navigating; return true if it was handled in place (e.g. the
   * track page retrying the link it is already showing, where a push to the same URL is a no-op).
   */
  onResubmit?: (url: string) => boolean;
}) {
  const router = useRouter();
  const id = useId();
  const [value, setValue] = useState("");
  const [hint, setHint] = useState<string | null>(null);
  // Pending only while the navigation is in flight; a push that goes nowhere ends it too.
  const [busy, startNavigation] = useTransition();
  const canPaste = useSyncExternalStore(
    noop,
    () => typeof navigator !== "undefined" && Boolean(navigator.clipboard?.readText),
    () => false,
  );

  const go = (raw: string) => {
    const url = extractUrl(raw);
    if (!url) {
      setHint("Pehle link paste karo — copy it from the Myntra / Ajio / store app's Share button.");
      return;
    }
    if (!/[.]/.test(url) && !url.startsWith("http")) {
      setHint("That doesn't look like a link. Paste the full product URL (it starts with https://).");
      return;
    }
    setHint(null);
    if (onResubmit?.(url)) return;
    startNavigation(() => router.push(trackHref(url)));
  };

  const pasteFromClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        setHint("Clipboard khaali hai. Copy a product link first.");
        return;
      }
      setValue(text.trim());
      go(text);
    } catch {
      setHint("Couldn't read your clipboard — long-press the box and paste instead.");
    }
  };

  const dark = tone === "dark";

  return (
    // action/method/name make it a plain GET to /track before hydration (or without JS).
    <form
      action="/track"
      method="get"
      className={cn("w-full", className)}
      onSubmit={(e) => {
        e.preventDefault();
        go(value);
      }}
      noValidate
    >
      <label htmlFor={id} className="sr-only">
        Product link from Myntra, Ajio or a sneaker store
      </label>
      <div
        className={cn(
          "group flex items-center gap-2 rounded-[22px] border-2 border-ink bg-card p-1.5 pl-4 shadow-hard transition-shadow focus-within:shadow-[5px_5px_0_0_var(--color-volt),5px_5px_0_2px_var(--color-ink)] sm:shadow-hard-lg sm:focus-within:shadow-[7px_7px_0_0_var(--color-volt),7px_7px_0_2px_var(--color-ink)]",
          size === "md" && "rounded-2xl shadow-hard",
        )}
      >
        <Link2 className="size-5 shrink-0 text-muted" aria-hidden />
        <input
          id={id}
          name="url"
          type="url"
          inputMode="url"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          autoFocus={autoFocus}
          enterKeyHint="go"
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            if (hint) setHint(null);
          }}
          onPaste={(e) => {
            const text = e.clipboardData.getData("text");
            if (text && /https?:\/\//i.test(text)) {
              e.preventDefault();
              setValue(extractUrl(text));
            }
          }}
          placeholder="Paste a product link"
          aria-describedby={hint ? `${id}-hint` : undefined}
          aria-invalid={hint ? true : undefined}
          className={cn(
            "min-w-0 flex-1 bg-transparent py-3 text-base font-medium text-ink placeholder:text-faint outline-none focus:outline-none",
            size === "lg" && "sm:text-lg",
          )}
        />
        <button
          type="submit"
          disabled={busy}
          className={cn(
            "inline-flex shrink-0 items-center gap-1.5 rounded-2xl border-2 border-ink bg-volt font-bold text-ink transition hover:bg-volt-2 active:scale-[0.97] disabled:opacity-70",
            size === "lg" ? "h-12 px-4 text-base sm:h-13 sm:px-6" : "h-11 px-4 text-[15px]",
          )}
        >
          Track<span className="hidden sm:inline"> it</span>
          <ArrowRight className={cn("size-5 transition-transform group-focus-within:translate-x-0.5", busy && "animate-pulse")} aria-hidden />
        </button>
      </div>

      {hint ? (
        <p id={`${id}-hint`} role="alert" className={cn("mt-3 text-sm font-medium", dark ? "text-hot" : "text-hot-ink")}>
          {hint}
        </p>
      ) : null}

      {canPaste || demoUrl ? (
        <div className="mt-3.5 flex flex-wrap items-center gap-1.5 sm:gap-2">
          {canPaste ? (
            <button
              type="button"
              onClick={pasteFromClipboard}
              className={cn(
                "inline-flex h-10 items-center gap-1.5 rounded-full border-2 px-3 text-[13px] font-semibold transition sm:px-3.5 sm:text-sm",
                dark ? "border-paper/25 text-paper hover:border-paper/60" : "border-ink/15 bg-card/60 hover:border-ink",
              )}
            >
              <ClipboardPaste className="size-4" aria-hidden /> Paste from clipboard
            </button>
          ) : null}
          {demoUrl ? (
            <button
              type="button"
              onClick={() => {
                setValue(demoUrl);
                go(demoUrl);
              }}
              className={cn(
                "inline-flex h-10 items-center gap-1.5 rounded-full border-2 px-3 text-[13px] font-semibold transition sm:px-3.5 sm:text-sm",
                dark ? "border-paper/25 text-paper hover:border-paper/60" : "border-ink/15 bg-card/60 hover:border-ink",
              )}
            >
              <Sparkles className="size-4" aria-hidden /> Try a demo link
            </button>
          ) : null}
        </div>
      ) : null}
    </form>
  );
}
