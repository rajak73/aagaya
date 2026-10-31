"use client";

import { useState } from "react";
import { Button } from "./button";
import { Sheet } from "./sheet";

/**
 * Confirmation for destructive actions (delete account, leave the waitlist). Bottom sheet on
 * phones, dialog from `sm`. The confirm button shows a spinner while `onConfirm` runs; the sheet
 * closes on success and stays open (with the error shown by the caller, e.g. a toast) on failure.
 */
export function ConfirmDialog({
  open,
  onClose,
  title,
  description,
  confirmLabel,
  cancelLabel = "Cancel",
  onConfirm,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  /** Return false (or throw) to keep the dialog open. */
  onConfirm: () => Promise<boolean | void>;
  children?: React.ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Sheet open={open} onClose={busy ? () => {} : onClose} title={title} description={description} dismissible={!busy}>
      {children}
      <div className="mt-5 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
        <Button variant="ghost" size="lg" onClick={onClose} disabled={busy} data-autofocus>
          {cancelLabel}
        </Button>
        <Button
          variant="danger"
          size="lg"
          loading={busy}
          onClick={async () => {
            setBusy(true);
            try {
              const ok = await onConfirm();
              if (ok !== false) onClose();
            } catch {
              // caller reports the error
            } finally {
              setBusy(false);
            }
          }}
        >
          {confirmLabel}
        </Button>
      </div>
    </Sheet>
  );
}
