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
        "relative inline-flex h-8 w-14 shrink-0 items-center rounded-full border-2 border-ink p-0.5 transition-colors duration-200 disabled:opacity-50",
        checked ? "bg-volt" : "bg-paper-2",
        className,
      )}
    >
      <motion.span
        layout
        transition={{ type: "spring", stiffness: 600, damping: 34 }}
        className={cn(
          "block size-6 rounded-full border-2 border-ink bg-card shadow-hard-sm",
          checked ? "ml-auto" : "ml-0",
        )}
      />
    </button>
  );
}
