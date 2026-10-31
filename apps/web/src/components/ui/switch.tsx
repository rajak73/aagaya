"use client";

import { motion } from "motion/react";
import { cn } from "@/lib/utils";

export function Switch({
  checked,
  onChange,
  disabled,
  label,
  className,
  id,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  /** Accessible name (visually hidden). */
  label: string;
  className?: string;
  id?: string;
}) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative inline-flex h-7 w-12 shrink-0 items-center rounded-full p-[3px] transition-colors duration-200 disabled:opacity-45",
        checked ? "bg-ink" : "bg-[#aaa38f] hover:bg-[#9a9380]",
        className,
      )}
    >
      <motion.span
        layout
        transition={{ type: "spring", stiffness: 600, damping: 34 }}
        className={cn(
          "block size-[22px] rounded-full shadow-[0_1px_2px_rgb(18_18_16/0.25)]",
          checked ? "ml-auto bg-volt" : "ml-0 bg-card",
        )}
      />
    </button>
  );
}
