"use client";

import Link from "next/link";
import { useMe } from "@/lib/hooks";

const isDev = process.env.NODE_ENV !== "production";
const cls = "text-paper/80 hover:text-volt";

export function FooterAccountLinks() {
  const { user } = useMe();
  return (
    <ul className="mt-4 space-y-2.5 text-[15px]">
      <li><Link className={cls} href="/dashboard">My watchlist</Link></li>
      <li><Link className={cls} href="/dashboard/settings">Alert settings</Link></li>
      {user ? null : <li><Link className={cls} href="/login">Log in</Link></li>}
      {user?.isAdmin ? <li><Link className={cls} href="/admin">Ops dashboard</Link></li> : null}
      {isDev ? <li><Link className={cls} href="/dev/outbox">Dev outbox</Link></li> : null}
    </ul>
  );
}
