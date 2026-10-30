"use client";

import Link from "next/link";
import { useDevTools } from "@/lib/app-config";
import { useMe } from "@/lib/hooks";

/** 44px-tall tap target, text left-aligned with the column heading. */
const footerLink = "inline-flex min-h-11 items-center text-paper/80 hover:text-volt";

export function FooterAccountLinks() {
  const { user } = useMe();
  const devTools = useDevTools();
  return (
    <ul className="mt-2 text-[15px]">
      <li><Link className={footerLink} href="/dashboard">My watchlist</Link></li>
      <li><Link className={footerLink} href="/dashboard/settings">Alert settings</Link></li>
      {user ? null : <li><Link className={footerLink} href="/login">Log in</Link></li>}
      {user?.isAdmin ? <li><Link className={footerLink} href="/admin">Ops dashboard</Link></li> : null}
      {devTools ? <li><Link className={footerLink} href="/dev/outbox">Dev outbox</Link></li> : null}
    </ul>
  );
}
