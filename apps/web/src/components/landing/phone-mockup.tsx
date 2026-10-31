"use client";

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { BatteryFull, Camera, CheckCheck, ChevronLeft, Link2, Mic, Phone, Plus, Signal, Video, Wifi } from "lucide-react";
import { LogoMark } from "@/components/brand/logo";
import { usePrefersReducedMotion } from "@/lib/hooks";
import { cn } from "@/lib/utils";

/**
 * Hero phone: current iOS WhatsApp, where the restock alert lands (lock-screen banner first, then
 * the business message). Loops every ~10s; frozen on the final frame for reduced motion.
 */
const STEPS = [0, 1500, 3000, 6400, 10500]; // idle → typing → alert + banner → banner gone → restart

const WA_GREEN = "#1daa61";

/** Subtle WhatsApp-style doodle wallpaper (tiny inline SVG, tiled). */
const WALLPAPER = `url("data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns='http://www.w3.org/2000/svg' width='120' height='120' fill='none' stroke='#cfc6b6' stroke-width='1.3' stroke-linecap='round' stroke-linejoin='round' opacity='.38'><path d='M14 20c4-6 12-6 16 0M22 14v12'/><circle cx='86' cy='22' r='6'/><path d='M60 58l6 6 10-12'/><path d='M14 84h16v14H14zM18 84v-4h8v4'/><path d='M84 82c0-6 10-6 10 0 0 6-10 12-10 12s-10-6-10-12c0-6 10-6 10 0'/><path d='M44 104l4-8 4 8M58 30l3 3 3-3'/></svg>`,
)}")`;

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
    <div className={cn("relative mx-auto w-[272px] sm:w-[300px]", className)} aria-hidden>
      {/* body: thin titanium-ish frame, soft real-world shadow */}
      <div className="relative rounded-[50px] bg-[#1a1a18] p-[10px] shadow-[0_0_0_1.5px_#3a3934,0_2px_0_2px_#0c0c0b,0_40px_80px_-24px_rgb(18_18_16/0.45),0_18px_36px_-18px_rgb(18_18_16/0.35)]">
        {/* side buttons */}
        <span className="absolute top-[118px] -left-[3px] h-8 w-[3px] rounded-l bg-[#2b2a26]" />
        <span className="absolute top-[166px] -left-[3px] h-14 w-[3px] rounded-l bg-[#2b2a26]" />
        <span className="absolute top-[150px] -right-[3px] h-20 w-[3px] rounded-r bg-[#2b2a26]" />

        <div className="relative h-[540px] overflow-hidden rounded-[40px] bg-[#efeae2] sm:h-[600px]">
          {/* status bar + dynamic island */}
          <div className="absolute inset-x-0 top-0 z-20 flex h-12 items-center justify-between px-7 pt-1 text-[13px] font-semibold text-ink">
            <span className="tabular-nums">9:41</span>
            <span className="absolute top-[11px] left-1/2 h-[26px] w-[88px] -translate-x-1/2 rounded-full bg-black" />
            <span className="flex items-center gap-1">
              <Signal className="size-3.5" strokeWidth={2.5} />
              <Wifi className="size-3.5" strokeWidth={2.5} />
              <BatteryFull className="size-[18px]" strokeWidth={2} />
            </span>
          </div>

          {/* chat header (iOS WhatsApp: light, translucent) */}
          <div className="absolute inset-x-0 top-12 z-10 flex items-center gap-2 border-b border-black/[0.06] bg-[#f6f5f3]/95 px-2.5 pb-2 backdrop-blur">
            <ChevronLeft className="size-6 shrink-0" style={{ color: WA_GREEN }} strokeWidth={2.4} />
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-paper">
              <LogoMark className="size-6" />
            </span>
            <span className="min-w-0 flex-1 leading-tight">
              <span className="flex items-center gap-1 text-[14px] font-semibold text-ink">
                AaGaya
                <svg viewBox="0 0 24 24" className="size-[14px]" style={{ color: WA_GREEN }} fill="currentColor">
                  <path d="M12 1.5l2.6 1.9 3.2-.1 1 3 2.6 1.9-1 3.1 1 3-2.6 1.9-1 3-3.2-.1L12 22.5l-2.6-1.9-3.2.1-1-3L2.6 15.8l1-3-1-3.1 2.6-1.9 1-3 3.2.1z" />
                  <path d="M8 12.2l2.6 2.6L16.4 9" stroke="#fff" strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </span>
              <span className="block truncate text-[11px] text-ink/50">{showTyping ? "typing…" : "Business account"}</span>
            </span>
            <Video className="size-[19px] shrink-0 text-ink/80" strokeWidth={2} />
            <Phone className="mx-1 size-[17px] shrink-0 text-ink/80" strokeWidth={2} />
          </div>

          {/* wallpaper */}
          <div className="absolute inset-0" style={{ backgroundImage: WALLPAPER, backgroundSize: "120px 120px" }} />

          {/* messages */}
          <div className="absolute inset-x-0 top-[100px] bottom-[52px] z-0 flex flex-col justify-end gap-1.5 overflow-hidden px-2.5 pb-3 [&>*]:shrink-0">
            <span className="mx-auto mb-1 rounded-md bg-white/85 px-2 py-0.5 text-[11px] font-medium text-ink/55 shadow-[0_1px_0.5px_rgb(0_0_0/0.08)]">
              Yesterday
            </span>
            <div className="max-w-[84%] self-start rounded-[10px] rounded-tl-[3px] bg-white px-2.5 py-1.5 text-[13px] leading-[17px] text-ink shadow-[0_1px_0.5px_rgb(0_0_0/0.12)]">
              Watching <b>Sunset Runner 2</b> in <b>UK 9</b> for you 👀 We&apos;ll ping you here the second it&apos;s back.
              <span className="mt-0.5 block text-right text-[10px] text-ink/45">10:12 PM</span>
            </div>
            <div className="max-w-[60%] self-end rounded-[10px] rounded-tr-[3px] bg-[#d9fdd3] px-2.5 py-1.5 text-[13px] leading-[17px] text-ink shadow-[0_1px_0.5px_rgb(0_0_0/0.12)]">
              please jaldi batana 🙏
              <span className="mt-0.5 flex items-center justify-end gap-0.5 text-[10px] text-ink/45">
                10:13 PM <CheckCheck className="size-3.5 text-[#53bdeb]" />
              </span>
            </div>
            <span className="mx-auto my-1 rounded-md bg-white/85 px-2 py-0.5 text-[11px] font-medium text-ink/55 shadow-[0_1px_0.5px_rgb(0_0_0/0.08)]">
              Today
            </span>

            <AnimatePresence mode="popLayout">
              {showTyping ? (
                <motion.div
                  key="typing"
                  initial={{ opacity: 0, y: 8, scale: 0.9 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.9 }}
                  className="flex w-14 items-center justify-center gap-1 self-start rounded-[10px] rounded-tl-[3px] bg-white px-3 py-2.5 shadow-[0_1px_0.5px_rgb(0_0_0/0.12)]"
                >
                  {[0, 1, 2].map((i) => (
                    <motion.span
                      key={i}
                      className="size-1.5 rounded-full bg-ink/35"
                      animate={{ y: [0, -3, 0] }}
                      transition={{ repeat: Infinity, duration: 0.9, delay: i * 0.15 }}
                    />
                  ))}
                </motion.div>
              ) : null}
              {showAlert ? (
                <motion.div
                  key="alert"
                  initial={{ opacity: 0, y: 20, scale: 0.92 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  transition={{ type: "spring", stiffness: 360, damping: 26 }}
                  className="w-[86%] origin-bottom-left self-start overflow-hidden rounded-[10px] rounded-tl-[3px] bg-white shadow-[0_1px_0.5px_rgb(0_0_0/0.12)]"
                >
                  <div className="p-[3px]">
                    <div className="relative overflow-hidden rounded-[8px] bg-[#ffe3d6]">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src="/demo/sunset-runner-2.svg" alt="" className="aspect-[2/1] w-full object-cover" />
                    </div>
                  </div>
                  <div className="px-2.5 pt-1 pb-1.5 text-[13px] leading-[17px] text-ink">
                    <p className="font-semibold">Aa gaya! 🎉 UK 9 is back in stock</p>
                    <p className="mt-0.5 text-ink/85">
                      Sunset Runner 2 · Coral/Cream at <b>₹6,499</b>. Jaldi karo — sizes go fast.
                    </p>
                    <span className="mt-0.5 block text-right text-[10px] text-ink/45">9:41 PM</span>
                  </div>
                  <div className="flex items-center justify-center gap-1.5 border-t border-black/[0.07] py-2 text-[13px] font-medium text-[#027eb5]">
                    <Link2 className="size-3.5" /> Buy now
                  </div>
                </motion.div>
              ) : null}
            </AnimatePresence>
          </div>

          {/* input bar */}
          <div className="absolute inset-x-0 bottom-0 z-10 flex h-[52px] items-center gap-2 border-t border-black/[0.06] bg-[#f6f5f3] px-3 pb-2">
            <Plus className="size-5 shrink-0" style={{ color: WA_GREEN }} strokeWidth={2.2} />
            <span className="h-8 flex-1 rounded-full border border-black/10 bg-white" />
            <Camera className="size-5 shrink-0" style={{ color: WA_GREEN }} strokeWidth={2} />
            <Mic className="size-5 shrink-0" style={{ color: WA_GREEN }} strokeWidth={2} />
          </div>
          <span className="absolute bottom-1.5 left-1/2 z-20 h-1 w-28 -translate-x-1/2 rounded-full bg-ink/80" />

          {/* lock-screen style banner */}
          <AnimatePresence>
            {showBanner ? (
              <motion.div
                key="banner"
                initial={{ y: -90, opacity: 0, scale: 0.96 }}
                animate={{ y: 0, opacity: 1, scale: 1 }}
                exit={{ y: -90, opacity: 0 }}
                transition={{ type: "spring", stiffness: 320, damping: 28 }}
                className="absolute inset-x-2 top-2 z-30 flex items-start gap-2.5 rounded-[22px] bg-white/80 p-2.5 pr-3 shadow-[0_14px_36px_-12px_rgb(0_0_0/0.4)] ring-1 ring-black/5 backdrop-blur-xl"
              >
                <span className="grid size-[38px] shrink-0 place-items-center rounded-[10px] bg-[#25d366]">
                  <svg viewBox="0 0 24 24" className="size-[22px] text-white" fill="currentColor">
                    <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm5.3 14.2c-.2.6-1.3 1.2-1.8 1.3-.5 0-1 .2-3.3-.7-2.8-1.1-4.5-3.9-4.7-4.1-.1-.2-1.1-1.5-1.1-2.8s.7-2 1-2.3c.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.9 2.1c.1.2.1.4 0 .5l-.3.5-.4.4c-.1.1-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.2 1 2.1 1.4 2.4 1.5.3.1.5.1.6-.1l.9-1c.2-.3.4-.2.6-.1l2 .9c.3.1.5.2.5.3.1.2.1.7-.1 1.3z" />
                  </svg>
                </span>
                <span className="min-w-0 flex-1 pt-px">
                  <span className="flex items-center justify-between text-[13px] leading-4">
                    <span className="font-semibold text-ink">AaGaya</span>
                    <span className="text-[11px] text-ink/45">now</span>
                  </span>
                  <span className="mt-0.5 block truncate text-[13px] leading-4 text-ink/80">Aa gaya! 🎉 UK 9 is back in stock</span>
                </span>
              </motion.div>
            ) : null}
          </AnimatePresence>
        </div>
      </div>

      {/* the one sticker: the size, flipping from sold out to in stock */}
      <motion.span
        className="absolute -right-3 bottom-16 z-30 inline-flex items-center gap-1.5 rounded-lg border-2 border-ink px-2.5 py-1 text-[13px] font-bold tracking-wide uppercase shadow-hard-sm sm:-right-10"
        style={{ rotate: 6 }}
        animate={{ backgroundColor: showAlert ? "#c6ff3d" : "#ffe4dc", scale: showAlert && !reduced ? [1, 1.12, 1] : 1 }}
        transition={{ duration: 0.4 }}
      >
        <span className={cn(showAlert ? "text-ink" : "text-hot-ink")}>UK 9</span>
        <span className="h-3.5 w-px bg-ink/25" />
        <span className="text-ink">{showAlert ? "In stock" : "Sold out"}</span>
      </motion.span>
    </div>
  );
}
