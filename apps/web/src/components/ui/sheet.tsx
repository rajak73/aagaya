"use client";

import { AnimatePresence, motion } from "motion/react";
import { X } from "lucide-react";
import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { useIsClient } from "@/lib/hooks";
import { cn } from "@/lib/utils";

/**
 * Bottom sheet on phones, centred dialog from `sm` up.
 * Focus is trapped while open, Escape / backdrop closes, focus returns to the opener.
 */
export function Sheet({
  open,
  onClose,
  title,
  description,
  children,
  className,
  side = "bottom",
  dismissible = true,
}: {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  /** "right" = slide-over panel on desktop (still a bottom sheet on phones). */
  side?: "bottom" | "right";
  dismissible?: boolean;
}) {
  const titleId = useId();
  const descId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<Element | null>(null);
  const isClient = useIsClient();

  useEffect(() => {
    if (!open) return;
    openerRef.current = document.activeElement;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const focusFirst = () => {
      const el = panelRef.current?.querySelector<HTMLElement>(
        "[data-autofocus], input:not([disabled]), button:not([disabled]):not([data-close]), [href], select, textarea",
      );
      (el ?? panelRef.current)?.focus();
    };
    const raf = requestAnimationFrame(focusFirst);

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && dismissible) {
        e.stopPropagation();
        onClose();
      }
      if (e.key !== "Tab" || !panelRef.current) return;
      const focusables = Array.from(
        panelRef.current.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.offsetParent !== null);
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
      if (openerRef.current instanceof HTMLElement) openerRef.current.focus();
    };
  }, [open, onClose, dismissible]);

  if (!isClient) return null;

  return createPortal(
    <AnimatePresence>
      {open ? (
        <div className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center sm:p-6" key="sheet">
          <motion.div
            className="absolute inset-0 bg-ink/55 backdrop-blur-[2px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={dismissible ? onClose : undefined}
            aria-hidden
          />
          <motion.div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            aria-describedby={description ? descId : undefined}
            tabIndex={-1}
            initial={{ y: "100%", opacity: 0.6 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: "100%", opacity: 0 }}
            transition={{ type: "spring", damping: 30, stiffness: 340 }}
            className={cn(
              "relative z-10 max-h-[92dvh] w-full overflow-y-auto rounded-t-[28px] border-2 border-b-0 border-ink bg-card pb-safe outline-none sm:max-w-md sm:rounded-[28px] sm:border-b-2 sm:shadow-hard-lg",
              side === "right" && "sm:ml-auto sm:h-[calc(100dvh-3rem)] sm:max-h-none",
              className,
            )}
          >
            <div className="sticky top-0 z-10 bg-card/95 px-5 pt-3 pb-2 backdrop-blur sm:px-6 sm:pt-5">
              <div className="mx-auto mb-3 h-1.5 w-11 rounded-full bg-line sm:hidden" aria-hidden />
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <h2 id={titleId} className="display text-[28px] leading-none">
                    {title}
                  </h2>
                  {description ? (
                    <p id={descId} className="mt-1.5 text-sm text-muted">
                      {description}
                    </p>
                  ) : null}
                </div>
                {dismissible ? (
                  <button
                    type="button"
                    data-close
                    onClick={onClose}
                    className="-mr-1 grid size-10 shrink-0 place-items-center rounded-full border-2 border-ink/10 text-ink transition hover:border-ink hover:bg-paper"
                    aria-label="Close"
                  >
                    <X className="size-5" aria-hidden />
                  </button>
                ) : null}
              </div>
            </div>
            <div className="px-5 pt-2 pb-4 sm:px-6 sm:pb-6">{children}</div>
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>,
    document.body,
  );
}
