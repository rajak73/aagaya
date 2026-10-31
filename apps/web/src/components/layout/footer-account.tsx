"use client";

import Link from "next/link";
import { useAppConfig } from "@/lib/app-config";
import { useMe } from "@/lib/hooks";

/** 44px-tall tap target, text left-aligned with the column heading. */
const footerLink = "inline-flex min-h-11 items-center text-paper/70 transition-colors hover:text-paper";

export function FooterAccountLinks() {
  const { user } = useMe();
  const { devTools, launchMode } = useAppConfig();
  return (
    <ul className="mt-3 text-[15px]">
      {launchMode === "waitlist" ? <li><Link className={footerLink} href="/waitlist">Your waitlist spot</Link></li> : null}
      <li><Link className={footerLink} href="/dashboard">My watchlist</Link></li>
      <li><Link className={footerLink} href="/dashboard/settings">Alert settings</Link></li>
      {user ? null : <li><Link className={footerLink} href="/login">Log in</Link></li>}
      {user?.isAdmin ? <li><Link className={footerLink} href="/admin">Ops dashboard</Link></li> : null}
      {user?.isAdmin ? <li><Link className={footerLink} href="/admin/waitlist">Waitlist dashboard</Link></li> : null}
      {devTools ? <li><Link className={footerLink} href="/dev/outbox">Dev outbox</Link></li> : null}
    </ul>
  );
}
