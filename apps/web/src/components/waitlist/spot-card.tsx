"use client";

import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import useSWR, { useSWRConfig } from "swr";
import { toast } from "sonner";
import { Check, Copy, KeyRound, Link2, PencilLine, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm";
import { api, isApiError, keys } from "@/lib/api";
import type { StoreDTO, WaitlistMeDTO } from "@/lib/contracts";
import { displayHost, hostMatches, productNameFromUrl, storeLabelForHost } from "@/lib/links";
import { FALLBACK_STORES } from "@/lib/stores";
import { cn, extractUrl } from "@/lib/utils";
import { whatsappSelfHref } from "@/lib/waitlist-copy";
import { WhatsAppGlyph } from "./waitlist-status";

/** Domains we track on day one (API stores, or the launch list before adapters are registered). */
export function useDayOneDomains(): string[] {
  const { data } = useSWR<{ stores: StoreDTO[] }>("/api/stores", { revalidateOnFocus: false });
  const stores = data?.stores?.some((s) => s.adapter !== "demo") ? data.stores : FALLBACK_STORES;
  return stores.filter((s) => s.adapter !== "demo" && !/\s/.test(s.domain)).map((s) => s.domain);
}

/** "Waiting for: Air Jordan 1 Low · nike.com" + honest day-one status. */
export function wantedSummary(url: string, dayOne: string[]) {
  const host = displayHost(url);
  const name = productNameFromUrl(url);
  const store = storeLabelForHost(host) ?? host ?? "That store";
  const supported = hostMatches(host, dayOne);
  return {
    name: name ?? host ?? url,
    host,
    store,
    supported,
    note: supported ? "We'll track it on day one." : `${store} isn't on our day-one list yet. We've counted your vote.`,
  };
}

function WantedRow({ entry }: { entry: WaitlistMeDTO }) {
  const { mutate } = useSWRConfig();
  const dayOne = useDayOneDomains();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(entry.wantedUrl ?? "");
  const [busy, setBusy] = useState(false);
  const wanted = entry.wantedUrl ? wantedSummary(entry.wantedUrl, dayOne) : null;

  const save = async (next: string | null) => {
    setBusy(true);
    try {
      const { entry: updated } = await api.updateWaitlistMe({ wantedUrl: next });
      await mutate(keys.waitlistMe, { entry: updated }, { revalidate: false });
      setEditing(false);
      toast(next ? "Saved. That's the one we'll track for you." : "Removed.");
    } catch (err) {
      toast.error(isApiError(err, "BAD_REQUEST") ? "That doesn't look like a link. Paste the full product URL." : "Couldn't save that. Try again?");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="py-4 first:pt-0">
      <div className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-paper-2 text-ink" aria-hidden>
          <Link2 className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[12px] font-medium tracking-[0.02em] text-muted">Waiting for</p>
          {wanted ? (
            <>
              <p className="mt-0.5 text-[15px] leading-5 font-semibold break-words">{wanted.name}</p>
              <p className="mt-0.5 text-[13px] leading-[18px] text-muted">
                {wanted.host && wanted.name !== wanted.host ? <span className="font-medium text-ink/70">{wanted.host} · </span> : null}
                <span className={wanted.supported ? "text-mint-ink" : undefined}>{wanted.note}</span>
              </p>
            </>
          ) : (
            <p className="mt-0.5 text-[15px] leading-5 text-muted">Nothing yet. Add the product you want and we&apos;ll track it at launch.</p>
          )}
        </div>
        {!editing ? (
          <Button variant="ghost" size="sm" className="-mt-1 -mr-2 shrink-0 text-muted hover:text-ink" onClick={() => setEditing(true)}>
            {wanted ? <PencilLine aria-hidden /> : <Plus aria-hidden />}
            {wanted ? "Change" : "Add"}
          </Button>
        ) : null}
      </div>
      <AnimatePresence initial={false}>
        {editing ? (
          <motion.form
            key="edit"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
            onSubmit={(e) => {
              e.preventDefault();
              const v = value.trim();
              void save(v ? extractUrl(v).slice(0, 2000) : null);
            }}
          >
            <div className="flex flex-col gap-2 pt-3 sm:flex-row">
              <label htmlFor="wanted-edit" className="sr-only">
                Product link
              </label>
              <input
                id="wanted-edit"
                type="url"
                inputMode="url"
                autoFocus
                autoComplete="off"
                spellCheck={false}
                placeholder="Paste any product link"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                className="h-11 min-w-0 flex-1 rounded-xl border border-line-strong bg-card px-3 text-[15px] transition-[border-color,box-shadow] outline-none hover:border-ink/40 focus:border-ink focus:shadow-[0_0_0_4px_rgb(198_255_61/0.55)]"
              />
              <div className="flex gap-2">
                <Button type="submit" variant="primary" size="md" loading={busy} className="flex-1 sm:flex-none">
                  Save
                </Button>
                <Button type="button" variant="ghost" size="md" onClick={() => setEditing(false)} disabled={busy}>
                  Cancel
                </Button>
              </div>
            </div>
            {entry.wantedUrl ? (
              <button
                type="button"
                onClick={() => void save(null)}
                disabled={busy}
                className="mt-1 inline-flex min-h-11 items-center text-[13px] font-semibold text-muted underline decoration-ink/20 underline-offset-4 hover:text-ink"
              >
                Remove this link
              </button>
            ) : null}
          </motion.form>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

function SpotLinkRow({ entry }: { entry: WaitlistMeDTO }) {
  const [copied, setCopied] = useState(false);
  if (!entry.privateUrl) return null;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(entry.privateUrl);
      setCopied(true);
      toast("Spot link copied. Keep it somewhere safe.");
      setTimeout(() => setCopied(false), 2200);
    } catch {
      toast.error("Couldn't copy. Use “Send to myself” instead.");
    }
  };
  return (
    <div className="py-4 last:pb-0">
      <div className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-paper-2 text-ink" aria-hidden>
          <KeyRound className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[15px] leading-5 font-semibold">Save your spot link</p>
          <p className="mt-0.5 text-[13px] leading-[18px] text-muted">
            It brings your spot back on any device. It&apos;s private, so don&apos;t share this one.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <a
              href={whatsappSelfHref(entry.privateUrl)}
              target="_blank"
              rel="noopener"
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-line-strong bg-card px-3.5 text-[14px] font-semibold shadow-e1 transition hover:border-ink/40"
            >
              <WhatsAppGlyph className="size-[18px] text-[#1a9e55]" /> Send to myself
            </a>
            <button
              type="button"
              onClick={() => void copy()}
              className="inline-flex h-10 items-center gap-2 rounded-xl px-3 text-[14px] font-semibold text-muted transition hover:bg-ink/5 hover:text-ink"
            >
              {copied ? <Check className="size-4 text-mint-ink" aria-hidden /> : <Copy className="size-4" aria-hidden />}
              {copied ? "Copied" : "Copy link"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function LeaveRow({ entry }: { entry: WaitlistMeDTO }) {
  const [open, setOpen] = useState(false);
  const { mutate } = useSWRConfig();
  return (
    <div className="border-t border-line pt-3">
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex min-h-11 items-center text-[13px] font-semibold text-muted underline decoration-ink/20 underline-offset-4 hover:text-hot-ink"
      >
        Leave the waitlist
      </button>
      <ConfirmDialog
        open={open}
        onClose={() => setOpen(false)}
        title="Leave the waitlist?"
        description={`You'll lose spot #${entry.position.toLocaleString("en-IN")}${entry.isFoundingMember ? " and your founding-member status" : ""}. We'll delete your number, link and answers. Friends you invited keep their spots.`}
        confirmLabel="Leave the waitlist"
        cancelLabel="Stay"
        onConfirm={async () => {
          try {
            await api.leaveWaitlist();
            await mutate(keys.waitlistMe, { entry: null }, { revalidate: false });
            void mutate(keys.waitlistStats);
            toast("You've left the waitlist. Come back any time.");
            return true;
          } catch {
            toast.error("Couldn't remove you just now. Try again?");
            return false;
          }
        }}
      />
    </div>
  );
}

/** The housekeeping card under the status: what you're waiting for, your private spot link, leave. */
export function SpotCard({ entry, showLeave = false, className }: { entry: WaitlistMeDTO; showLeave?: boolean; className?: string }) {
  return (
    <section aria-label="Your spot" className={cn("surface rounded-2xl p-5 sm:p-6", className)}>
      <div className="divide-y divide-line">
        <WantedRow entry={entry} />
        <SpotLinkRow entry={entry} />
      </div>
      {showLeave ? <LeaveRow entry={entry} /> : null}
    </section>
  );
}
