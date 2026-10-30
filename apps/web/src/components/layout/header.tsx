"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { ArrowUpRight, LogOut, Menu, Settings, UserRound } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { NotificationBell } from "@/components/inbox";
import { LinkButton } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { useDevTools } from "@/lib/app-config";
import { useMe } from "@/lib/hooks";
import { useLogout } from "@/lib/session-client";
import { cn } from "@/lib/utils";

function navLinks(loggedIn: boolean, isAdmin: boolean, isDev: boolean) {
  return [
    { href: "/#how", label: "How it works" },
    { href: "/demo-store", label: "Demo store" },
    ...(loggedIn ? [{ href: "/dashboard", label: "Dashboard" }] : []),
    ...(isDev ? [{ href: "/dev/outbox", label: "Outbox", dev: true }] : []),
    ...(isAdmin ? [{ href: "/admin", label: "Admin" }] : []),
  ] as { href: string; label: string; dev?: boolean }[];
}

export function Header() {
  const { user } = useMe();
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const logout = useLogout();
  const devTools = useDevTools();
  const links = navLinks(Boolean(user), Boolean(user?.isAdmin), devTools);
  const loginHref = pathname && pathname !== "/" && pathname !== "/login" ? `/login?next=${encodeURIComponent(pathname)}` : "/login";
  // Whole code point, not [0]: a name starting with an emoji would yield half a surrogate pair.
  const initial = Array.from(user?.name?.trim() ?? "")[0]?.toUpperCase() ?? null;

  return (
    <header className="sticky top-0 z-40 border-b-2 border-ink bg-paper/92 backdrop-blur-md supports-[backdrop-filter]:bg-paper/80">
      <a
        href="#main"
        className="sr-only z-50 rounded-lg bg-ink px-3 py-2 text-paper focus:not-sr-only focus:absolute focus:top-2 focus:left-2"
      >
        Skip to content
      </a>
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-2 px-4 sm:px-6">
        <Logo className="mr-2 shrink-0" />

        <nav aria-label="Main" className="hidden items-center gap-1 md:flex">
          {links
            .filter((l) => l.href !== "/dashboard")
            .map((l) => {
              const active = pathname === l.href || (l.href !== "/" && !l.href.startsWith("/#") && pathname?.startsWith(l.href));
              return (
                <Link
                  key={l.href}
                  href={l.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-[15px] font-semibold text-ink/75 transition hover:bg-ink/[0.06] hover:text-ink",
                    active && "text-ink underline decoration-volt decoration-[5px] underline-offset-[6px]",
                  )}
                >
                  {l.label}
                  {l.dev ? (
                    <span className="rounded border border-ink/30 px-1 font-mono text-[9px] tracking-wider text-muted uppercase">dev</span>
                  ) : null}
                </Link>
              );
            })}
        </nav>

        <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
          {user ? (
            <>
              <NotificationBell />
              <LinkButton href="/dashboard" size="sm" variant="primary" className="hidden sm:inline-flex">
                My watchlist
              </LinkButton>
              <Link
                href="/dashboard/settings"
                className="ml-1 hidden size-10 place-items-center rounded-full border-2 border-ink bg-volt font-bold shadow-hard-sm transition hover:-translate-y-0.5 sm:grid"
                aria-label="Settings"
                title="Settings"
              >
                {initial ?? <UserRound className="size-5" aria-hidden />}
              </Link>
            </>
          ) : (
            <>
              <Link
                href={loginHref}
                className="rounded-lg px-3 py-2 text-[15px] font-semibold text-ink/80 transition hover:bg-ink/[0.06] hover:text-ink"
              >
                Log in
              </Link>
              <LinkButton href="/#track" size="sm" variant="volt" className="hidden sm:inline-flex">
                Track a link
              </LinkButton>
            </>
          )}
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            className="grid size-11 place-items-center rounded-xl border-2 border-transparent transition hover:border-ink hover:bg-card md:hidden"
            aria-label="Open menu"
            aria-expanded={menuOpen}
          >
            <Menu className="size-6" aria-hidden />
          </button>
        </div>
      </div>

      <Sheet open={menuOpen} onClose={() => setMenuOpen(false)} title="Menu">
        <nav aria-label="Mobile">
          <ul className="divide-y-2 divide-ink/10">
            {links.map((l) => (
              <li key={l.href}>
                <Link
                  href={l.href}
                  onClick={() => setMenuOpen(false)}
                  className="group flex items-center justify-between py-3.5"
                >
                  <span className="display text-[30px] leading-none">
                    {l.label}
                    {l.dev ? <span className="ml-2 align-middle font-mono text-xs tracking-wider text-muted">DEV</span> : null}
                  </span>
                  <ArrowUpRight className="size-6 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
          <div className="mt-5 grid gap-2.5">
            {user ? (
              <>
                <LinkButton href="/dashboard/settings" variant="outline" size="lg" onClick={() => setMenuOpen(false)}>
                  <Settings className="size-5" aria-hidden /> Settings & alerts
                </LinkButton>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    void logout();
                  }}
                  className="inline-flex h-12 items-center justify-center gap-2 rounded-2xl font-semibold text-muted hover:text-ink"
                >
                  <LogOut className="size-5" aria-hidden /> Log out
                </button>
              </>
            ) : (
              <>
                <LinkButton href="/#track" variant="volt" size="lg" onClick={() => setMenuOpen(false)}>
                  Track a link
                </LinkButton>
                <LinkButton href={loginHref} variant="outline" size="lg" onClick={() => setMenuOpen(false)}>
                  Log in with WhatsApp
                </LinkButton>
              </>
            )}
          </div>
        </nav>
      </Sheet>
    </header>
  );
}
