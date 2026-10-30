"use client";

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { BatteryFull, CheckCheck, ChevronLeft, ShoppingBag, Signal, Wifi } from "lucide-react";
import { LogoMark } from "@/components/brand/logo";
import { usePrefersReducedMotion } from "@/lib/hooks";
import { cn } from "@/lib/utils";

/**
 * Hero phone: a WhatsApp-style chat where the restock alert lands, plus a lock-screen style banner.
 * Loops every ~10s; frozen on the final frame when the user prefers reduced motion.
 */
const STEPS = [0, 1400, 2900, 6200, 10500]; // idle → typing → alert → banner gone → restart

export function PhoneMockup({ className }: { className?: string }) {
  const reduced = usePrefersReducedMotion();
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (reduced) return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const run = () => {
      setStep(0);
      STEPS.slice(1, -1).forEach((t, i) => timers.push(setTimeout(() => setStep(i + 1), t)));
      timers.push(setTimeout(run, STEPS[STEPS.length - 1]));
    };
    run();
    return () => timers.forEach(clearTimeout);
  }, [reduced]);

  const s = reduced ? 3 : step;
  const showTyping = s === 1;
  const showAlert = s >= 2;
  const showBanner = s === 2;

  return (
    <div className={cn("relative mx-auto w-[288px] sm:w-[320px]", className)} aria-hidden>
      {/* phone body */}
      <div className="relative rounded-[46px] border-[3px] border-ink bg-ink p-[9px] shadow-[10px_10px_0_0_var(--color-ink)]">
        <div className="relative h-[540px] overflow-hidden rounded-[37px] bg-[#efe7dd] sm:h-[600px]">
          {/* status bar */}
          <div className="absolute inset-x-0 top-0 z-20 flex h-11 items-center justify-between bg-[#0b5f54] px-6 pt-1 text-[12px] font-semibold text-white">
            <span>9:41</span>
            <span className="absolute left-1/2 top-2 h-[22px] w-[86px] -translate-x-1/2 rounded-full bg-ink" />
            <span className="flex items-center gap-1">
              <Signal className="size-3.5" />
              <Wifi className="size-3.5" />
              <BatteryFull className="size-4" />
            </span>
          </div>
          {/* chat header */}
          <div className="absolute inset-x-0 top-11 z-10 flex items-center gap-2.5 bg-[#0b5f54] px-3 pb-2.5 text-white">
            <ChevronLeft className="size-5 opacity-90" />
            <span className="grid size-9 place-items-center rounded-full bg-paper">
              <LogoMark className="size-7" />
            </span>
            <span className="min-w-0">
              <span className="flex items-center gap-1 text-[15px] leading-tight font-semibold">
                AaGaya
                <svg viewBox="0 0 24 24" className="size-4 text-[#25d366]" fill="currentColor">
                  <path d="M12 1.5l2.6 1.9 3.2-.1 1 3 2.6 1.9-1 3.1 1 3-2.6 1.9-1 3-3.2-.1L12 22.5l-2.6-1.9-3.2.1-1-3L2.6 15.8l1-3-1-3.1 2.6-1.9 1-3 3.2.1z" />
                  <path d="M8 12.2l2.6 2.6L16.4 9" stroke="#fff" strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </span>
              <span className="block text-[12px] text-white/75">{showTyping ? "typing…" : "Business account"}</span>
            </span>
          </div>

          {/* wallpaper doodles */}
          <div
            className="absolute inset-0 opacity-[0.35]"
            style={{
              backgroundImage:
                "radial-gradient(circle at 20% 30%, #d9cdbd 2px, transparent 2.5px), radial-gradient(circle at 70% 80%, #d9cdbd 1.5px, transparent 2px)",
              backgroundSize: "34px 34px, 26px 26px",
            }}
          />

          {/* messages */}
          <div className="absolute inset-x-0 top-[104px] bottom-0 z-0 flex flex-col justify-end gap-2 overflow-hidden px-3 pb-4 [&>*]:shrink-0">
            <span className="mx-auto rounded-lg bg-white/80 px-2.5 py-1 text-[11px] font-medium text-ink/60 shadow-sm">
              YESTERDAY
            </span>
            <div className="max-w-[85%] self-start rounded-xl rounded-tl-sm bg-white px-3 py-2 text-[13.5px] leading-snug text-ink shadow-sm">
              Watching <b>Sunset Runner 2</b> in <b>UK 9</b> for you 👀 We&apos;ll ping you here the second it&apos;s back.
              <span className="mt-0.5 block text-right text-[10px] text-ink/45">10:12 PM</span>
            </div>
            <div className="max-w-[60%] self-end rounded-xl rounded-tr-sm bg-[#d9fdd3] px-3 py-2 text-[13.5px] text-ink shadow-sm">
              🙏 please jaldi batana
              <span className="mt-0.5 flex items-center justify-end gap-0.5 text-[10px] text-ink/45">
                10:13 PM <CheckCheck className="size-3.5 text-sky" />
              </span>
            </div>
            <span className="mx-auto mt-1 rounded-lg bg-white/80 px-2.5 py-1 text-[11px] font-medium text-ink/60 shadow-sm">TODAY</span>

            <AnimatePresence mode="popLayout">
              {showTyping ? (
                <motion.div
                  key="typing"
                  initial={{ opacity: 0, y: 8, scale: 0.9 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.9 }}
                  className="flex w-16 items-center justify-center gap-1 self-start rounded-xl rounded-tl-sm bg-white px-3 py-3 shadow-sm"
                >
                  {[0, 1, 2].map((i) => (
                    <motion.span
                      key={i}
                      className="size-1.5 rounded-full bg-ink/40"
                      animate={{ y: [0, -4, 0] }}
                      transition={{ repeat: Infinity, duration: 0.9, delay: i * 0.15 }}
                    />
                  ))}
                </motion.div>
              ) : null}
              {showAlert ? (
                <motion.div
                  key="alert"
                  initial={{ opacity: 0, y: 24, scale: 0.85, rotate: -2 }}
                  animate={{ opacity: 1, y: 0, scale: 1, rotate: 0 }}
                  transition={{ type: "spring", stiffness: 380, damping: 22 }}
                  className="w-[88%] origin-bottom-left self-start overflow-hidden rounded-xl rounded-tl-sm bg-white shadow-sm"
                >
                  <div className="p-1">
                    <div className="relative overflow-hidden rounded-lg bg-[#ffe3d6]">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src="/demo/sunset-runner-2.svg" alt="" className="aspect-[16/10] w-full object-cover" />
                      <span className="absolute top-2 left-2 rotate-[-4deg] rounded-md border-2 border-ink bg-volt px-1.5 py-0.5 text-[10px] font-black tracking-wide text-ink uppercase">
                        Back in stock
                      </span>
                    </div>
                  </div>
                  <div className="px-2.5 pt-1 pb-1.5 text-[13.5px] leading-snug text-ink">
                    <p className="font-bold">Aa gaya! 🎉 UK 9 is back</p>
                    <p className="mt-0.5">
                      Sunset Runner 2 · Coral/Cream is in stock at <b>₹6,499</b>. Jaldi karo — sizes go fast.
                    </p>
                    <span className="mt-0.5 block text-right text-[10px] text-ink/45">9:41 PM</span>
                  </div>
                  <div className="flex items-center justify-center gap-1.5 border-t border-ink/10 py-2 text-[13.5px] font-semibold text-[#027eb5]">
                    <ShoppingBag className="size-4" /> Buy now
                  </div>
                </motion.div>
              ) : null}
            </AnimatePresence>
          </div>

          {/* lock-screen style banner */}
          <AnimatePresence>
            {showBanner ? (
              <motion.div
                key="banner"
                initial={{ y: -90, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                exit={{ y: -90, opacity: 0 }}
                transition={{ type: "spring", stiffness: 300, damping: 26 }}
                className="absolute inset-x-2.5 top-2 z-30 flex items-start gap-2.5 rounded-[20px] bg-white/85 p-3 shadow-[0_12px_32px_-10px_rgba(0,0,0,0.45)] backdrop-blur-xl"
              >
                <span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-[#25d366]">
                  <svg viewBox="0 0 24 24" className="size-5 text-white" fill="currentColor">
                    <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm5.3 14.2c-.2.6-1.3 1.2-1.8 1.3-.5 0-1 .2-3.3-.7-2.8-1.1-4.5-3.9-4.7-4.1-.1-.2-1.1-1.5-1.1-2.8s.7-2 1-2.3c.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.9 2.1c.1.2.1.4 0 .5l-.3.5-.4.4c-.1.1-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.2 1 2.1 1.4 2.4 1.5.3.1.5.1.6-.1l.9-1c.2-.3.4-.2.6-.1l2 .9c.3.1.5.2.5.3.1.2.1.7-.1 1.3z" />
                  </svg>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between text-[11px] font-medium text-ink/55">
                    <span>WHATSAPP</span>
                    <span>now</span>
                  </span>
                  <span className="block text-[13.5px] leading-tight font-bold text-ink">AaGaya</span>
                  <span className="block truncate text-[13px] text-ink/80">Aa gaya! 🎉 UK 9 is back in stock</span>
                </span>
              </motion.div>
            ) : null}
          </AnimatePresence>
        </div>
      </div>

      {/* floating stickers */}
      <motion.span
        className="absolute -bottom-6 left-3 z-30 rounded-xl border-2 border-ink bg-card px-2.5 py-1.5 text-sm font-black shadow-hard-sm sm:-left-8"
        style={{ rotate: -10 }}
        animate={showAlert ? { scale: [1, 1.18, 1] } : { scale: 1 }}
        transition={{ duration: 0.45 }}
      >
        <span className={cn("transition-colors", showAlert ? "text-ink" : "text-faint line-through")}>UK 9</span>
      </motion.span>
      <motion.span
        // Hangs off the phone's bottom bezel: never over the chat, the alert or the lock-screen banner.
        className="absolute -right-2 -bottom-6 z-30 rounded-xl border-2 border-ink px-3 py-1.5 text-sm font-black tracking-wide uppercase shadow-hard-sm sm:-right-8"
        style={{ rotate: 8 }}
        animate={{ backgroundColor: showAlert ? "#c6ff3d" : "#ff5a36" }}
      >
        {showAlert ? "In stock" : "Sold out"}
      </motion.span>
    </div>
  );
}
