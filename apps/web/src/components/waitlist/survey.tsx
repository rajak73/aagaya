"use client";

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { useSWRConfig } from "swr";
import { toast } from "sonner";
import { Check, LoaderCircle, PencilLine } from "lucide-react";
import { SOLD_OUT_FREQUENCIES, WAITLIST_STORE_OPTIONS, WOULD_PAY_OPTIONS } from "@aagaya/shared";
import { Chip } from "@/components/ui/bits";
import { api, isApiError, keys } from "@/lib/api";
import type { SoldOutFrequency, WaitlistMeDTO, WaitlistSurveyBody, WouldPay } from "@/lib/contracts";
import { cn } from "@/lib/utils";
import { SURVEY } from "@/lib/waitlist-copy";

type SaveState = "idle" | "saving" | "saved";

function Saved({ state }: { state: SaveState }) {
  return (
    <span className="inline-flex h-5 items-center gap-1 text-[12px] font-medium text-muted" aria-live="polite">
      <AnimatePresence mode="wait" initial={false}>
        {state === "saving" ? (
          <motion.span key="saving" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="inline-flex items-center gap-1">
            <LoaderCircle className="size-3.5 animate-spin" aria-hidden /> Saving
          </motion.span>
        ) : state === "saved" ? (
          <motion.span key="saved" initial={{ opacity: 0, y: 3 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="inline-flex items-center gap-1 text-mint-ink">
            <Check className="size-3.5" strokeWidth={3} aria-hidden /> Saved
          </motion.span>
        ) : null}
      </AnimatePresence>
    </span>
  );
}

function Question({
  n,
  title,
  hint,
  answered,
  save,
  children,
}: {
  n: number;
  title: string;
  hint?: string;
  answered: boolean;
  save: SaveState;
  children: React.ReactNode;
}) {
  return (
    <fieldset className="border-t border-line pt-5 first-of-type:border-t-0 first-of-type:pt-0">
      <div className="flex items-start justify-between gap-3">
        <legend className="flex items-start gap-2.5 text-[15px] leading-[22px] font-semibold">
          <span
            className={cn(
              "mt-px grid size-5 shrink-0 place-items-center rounded-full text-[11px] font-bold transition-colors",
              answered ? "bg-ink text-volt" : "bg-paper-2 text-muted",
            )}
            aria-hidden
          >
            {answered ? <Check className="size-3" strokeWidth={3.5} /> : n}
          </span>
          {title}
        </legend>
        <Saved state={save} />
      </div>
      {hint ? <p className="mt-1 pl-[30px] text-[13px] leading-[18px] text-muted">{hint}</p> : null}
      <div className="mt-3 flex flex-wrap gap-2 pl-[30px]">{children}</div>
    </fieldset>
  );
}

/**
 * Three one-tap questions, each saved as you go (PATCH /api/waitlist/me). Stores are multi-select,
 * so they're saved after a short pause; the other two save on tap.
 */
export function WaitlistSurvey({ entry, className }: { entry: WaitlistMeDTO; className?: string }) {
  const { mutate } = useSWRConfig();
  const [stores, setStores] = useState<string[]>(entry.stores);
  const [freq, setFreq] = useState<SoldOutFrequency | null>(entry.soldOutFrequency);
  const [pay, setPay] = useState<WouldPay | null>(entry.wouldPay);
  const [saving, setSaving] = useState<Record<string, SaveState>>({});
  const [editing, setEditing] = useState(!entry.surveyDone);
  const storeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savedTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  useEffect(() => {
    const timers = savedTimers.current;
    return () => {
      if (storeTimer.current) clearTimeout(storeTimer.current);
      Object.values(timers).forEach(clearTimeout);
    };
  }, []);

  const answered = (stores.length > 0 ? 1 : 0) + (freq ? 1 : 0) + (pay ? 1 : 0);
  const allDone = answered === 3;

  const persist = async (key: "stores" | "soldOutFrequency" | "wouldPay", body: WaitlistSurveyBody, rollback: () => void) => {
    setSaving((s) => ({ ...s, [key]: "saving" }));
    try {
      const { entry: next } = await api.updateWaitlistMe(body);
      await mutate(keys.waitlistMe, { entry: next }, { revalidate: false });
      setSaving((s) => ({ ...s, [key]: "saved" }));
      clearTimeout(savedTimers.current[key]);
      savedTimers.current[key] = setTimeout(() => setSaving((s) => ({ ...s, [key]: "idle" })), 1800);
    } catch (err) {
      rollback();
      setSaving((s) => ({ ...s, [key]: "idle" }));
      if (isApiError(err, "UNAUTHORIZED")) {
        toast.error("We lost your spot on this device", { description: "Join again with the same number — you won't lose your place." });
        void mutate(keys.waitlistMe);
      } else {
        toast.error("Couldn't save that answer. Try again?");
      }
    }
  };

  const toggleStore = (id: string) => {
    const prev = stores;
    const next = prev.includes(id) ? prev.filter((s) => s !== id) : [...prev, id];
    setStores(next);
    if (storeTimer.current) clearTimeout(storeTimer.current);
    setSaving((s) => ({ ...s, stores: "idle" }));
    storeTimer.current = setTimeout(() => void persist("stores", { stores: next }, () => setStores(entry.stores)), 700);
  };

  const pickFreq = (v: SoldOutFrequency) => {
    const prev = freq;
    setFreq(v);
    void persist("soldOutFrequency", { soldOutFrequency: v }, () => setFreq(prev));
  };

  const pickPay = (v: WouldPay) => {
    const prev = pay;
    setPay(v);
    void persist("wouldPay", { wouldPay: v }, () => setPay(prev));
  };

  if (!editing) {
    return (
      <section className={cn("surface flex items-center gap-4 rounded-2xl p-4 sm:p-5", className)} aria-label="Survey">
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-ink text-volt" aria-hidden>
          <Check className="size-5" strokeWidth={3} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold">Survey done. Shukriya!</p>
          <p className="text-[13px] leading-[18px] text-muted">Your answers help decide which stores we launch with.</p>
        </div>
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="-mr-2 inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-sm font-semibold text-muted hover:bg-ink/5 hover:text-ink"
        >
          <PencilLine className="size-4" aria-hidden /> Edit
        </button>
      </section>
    );
  }

  return (
    <section className={cn("surface rounded-2xl p-5 sm:p-6", className)} aria-labelledby="survey-title">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 id="survey-title" className="text-xl leading-7 font-semibold tracking-[-0.015em]">
            3 quick questions
          </h3>
          <p className="mt-0.5 text-sm leading-5 text-muted">One tap each. It decides which stores we launch with.</p>
        </div>
        <div className="flex shrink-0 items-center gap-1 pt-2" aria-label={`${answered} of 3 answered`} role="img">
          {[0, 1, 2].map((i) => (
            <span key={i} className={cn("h-1.5 w-5 rounded-full transition-colors duration-300", i < answered ? "bg-ink" : "bg-paper-2")} />
          ))}
        </div>
      </div>

      <div className="mt-5 space-y-5">
        <Question n={1} title={SURVEY.stores.title} hint={SURVEY.stores.hint} answered={stores.length > 0} save={saving.stores ?? "idle"}>
          {WAITLIST_STORE_OPTIONS.map((o) => (
            <Chip key={o.id} size="sm" pressed={stores.includes(o.id)} onClick={() => toggleStore(o.id)}>
              {o.label}
            </Chip>
          ))}
        </Question>

        <Question n={2} title={SURVEY.soldOutFrequency.title} answered={Boolean(freq)} save={saving.soldOutFrequency ?? "idle"}>
          {SOLD_OUT_FREQUENCIES.map((v) => (
            <Chip key={v} size="sm" pressed={freq === v} onClick={() => pickFreq(v)}>
              {SURVEY.soldOutFrequency.options[v]}
            </Chip>
          ))}
        </Question>

        <Question n={3} title={SURVEY.wouldPay.title} hint={SURVEY.wouldPay.hint} answered={Boolean(pay)} save={saving.wouldPay ?? "idle"}>
          {WOULD_PAY_OPTIONS.map((v) => (
            <Chip key={v} size="sm" pressed={pay === v} onClick={() => pickPay(v)} className="min-w-16 justify-center">
              {SURVEY.wouldPay.options[v]}
            </Chip>
          ))}
        </Question>
      </div>

      <AnimatePresence initial={false}>
        {allDone ? (
          <motion.div
            key="done"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.28, ease: [0.2, 0.8, 0.2, 1] }}
            className="overflow-hidden"
          >
            <div className="mt-6 flex items-center gap-3 rounded-xl bg-volt-soft p-3.5 pr-2" role="status">
              <motion.span
                initial={{ scale: 0, rotate: -30 }}
                animate={{ scale: 1, rotate: 0 }}
                transition={{ type: "spring", stiffness: 500, damping: 18, delay: 0.1 }}
                className="grid size-9 shrink-0 place-items-center rounded-full bg-ink text-volt"
                aria-hidden
              >
                <Check className="size-5" strokeWidth={3} />
              </motion.span>
              <p className="min-w-0 flex-1 text-sm leading-5">
                <b className="font-semibold">Shukriya! That&apos;s all three.</b>{" "}
                <span className="text-ink/70">Change an answer any time.</span>
              </p>
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="inline-flex min-h-11 shrink-0 items-center rounded-lg px-3 text-sm font-semibold hover:bg-ink/5"
              >
                Done
              </button>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </section>
  );
}
