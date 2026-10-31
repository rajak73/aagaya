"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { ArrowRight, ChevronRight, LogOut, Menu, Settings, UserRound } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { NotificationBell } from "@/components/inbox";
import { LinkButton } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { useAppConfig } from "@/lib/app-config";
import { useMe } from "@/lib/hooks";
import { useLogout } from "@/lib/session-client";
import { cn } from "@/lib/utils";
import { focusJoinForm, useJoinCardVisible, useWaitlistMe } from "@/lib/waitlist";

function navLinks(loggedIn: boolean, isAdmin: boolean, isDev: boolean, waitlist: boolean) {
  return [
    { href: "/#how", label: "How it works" },
    { href: "/demo-store", label: "Demo store" },
    ...(waitlist ? [{ href: "/#faq", label: "FAQ" }] : []),
    ...(loggedIn ? [{ href: "/dashboard", label: "Watchlist" }] : []),
    ...(isDev ? [{ href: "/dev/outbox", label: "Outbox", dev: true }] : []),
    ...(isAdmin ? [{ href: "/admin", label: "Admin" }] : []),
  ] as { href: string; label: string; dev?: boolean }[];
}

/**
 * Waitlist-mode header CTA: join, or your spot once you're in. Ink, not volt: the page's join card
 * owns the one volt action. Lands on the number field (B4).
 */
function WaitlistCta({ className, size = "sm", onClick }: { className?: string; size?: "sm" | "lg"; onClick?: () => void }) {
  const { entry } = useWaitlistMe();
  if (entry) {
    return (
      <LinkButton href="/waitlist" variant="outline" size={size} className={className} onClick={onClick}>
        <span className="tabular-nums">You&apos;re #{entry.position.toLocaleString("en-IN")}</span>
      </LinkButton>
    );
  }
  return (
    <LinkButton
      href="/#join"
      variant="primary"
      size={size}
      className={className}
      onClick={(e) => {
        onClick?.();
        // Already on a page with the join card: scroll + focus instead of a no-op navigation.
        if (focusJoinForm()) e.preventDefault();
      }}
    >
      Join the waitlist
      {size === "lg" ? <ArrowRight aria-hidden /> : null}
    </LinkButton>
  );
}

/** Pages where the header CTA would only repeat what's on the page. */
const NO_HEADER_CTA = new Set(["/waitlist", "/login"]);

export function Header() {
  const { user } = useMe();
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const logout = useLogout();
  const { devTools, launchMode } = useAppConfig();
  const waitlist = launchMode === "waitlist";
  const links = navLinks(Boolean(user), Boolean(user?.isAdmin), devTools, waitlist);
  const loginHref = pathname && pathname !== "/" && pathname !== "/login" ? `/login?next=${encodeURIComponent(pathname)}` : "/login";
  // Whole code point, not [0]: a name starting with an emoji would yield half a surrogate pair.
  const initial = Array.from(user?.name?.trim() ?? "")[0]?.toUpperCase() ?? null;
  const { entry: waitlistEntry } = useWaitlistMe();
  // Only the "Join" CTA steps aside; "You're #7" is a status pill, not a competing action.
  const joinVisible = useJoinCardVisible(pathname) && !waitlistEntry;
  const showCta = waitlist && !NO_HEADER_CTA.has(pathname ?? "");
  // Steps aside while the page's own join card is on screen (one volt-level action per view).
  const ctaClass = cn("h-11 whitespace-nowrap sm:h-10", joinVisible && "!hidden");

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-paper/[0.97] backdrop-blur-md print:hidden">
      <a
        href="#main"
        className="sr-only z-50 rounded-lg bg-ink px-3 py-2 text-paper focus:not-sr-only focus:absolute focus:top-2 focus:left-2"
      >
        Skip to content
      </a>
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-2 px-5 sm:px-6 lg:px-8">
        <Logo className="mr-4 shrink-0" />

        <nav aria-label="Main" className="hidden items-center gap-0.5 lg:flex">
          {links
            .filter((l) => l.href !== "/dashboard" || waitlist)
            .map((l) => {
              const active = pathname === l.href || (l.href !== "/" && !l.href.startsWith("/#") && pathname?.startsWith(l.href));
              return (
                <Link
                  key={l.href}
                  href={l.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "relative inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-[14px] font-medium whitespace-nowrap text-ink/65 transition-colors hover:bg-ink/[0.05] hover:text-ink",
                    active && "text-ink after:absolute after:inset-x-3 after:-bottom-[14px] after:h-0.5 after:rounded-full after:bg-ink",
                  )}
                >
                  {l.label}
                  {l.dev ? (
                    <span className="rounded bg-paper-2 px-1 font-mono text-[9px] tracking-wider text-muted uppercase">dev</span>
                  ) : null}
                </Link>
              );
            })}
        </nav>

        <div className="ml-auto flex items-center gap-1 sm:gap-2">
          {user ? (
            <>
              <NotificationBell />
              {waitlist ? (
                showCta ? <WaitlistCta className={cn(ctaClass, "hidden sm:inline-flex")} /> : null
              ) : (
                <LinkButton href="/dashboard" size="sm" variant="primary" className="hidden sm:inline-flex">
                  My watchlist
                </LinkButton>
              )}
              <Link
                href="/dashboard/settings"
                className="ml-1 hidden size-9 place-items-center rounded-full bg-ink text-[14px] font-semibold text-volt transition hover:bg-ink-3 sm:grid"
                aria-label="Settings"
                title="Settings"
              >
                {initial ?? <UserRound className="size-[18px]" aria-hidden />}
              </Link>
            </>
          ) : (
            <>
              <Link
                href={loginHref}
                className={cn(
                  "h-9 items-center rounded-lg px-3 text-[14px] font-medium whitespace-nowrap text-ink/70 transition-colors hover:bg-ink/[0.05] hover:text-ink",
                  waitlist ? "hidden lg:inline-flex" : "inline-flex",
                )}
              >
                Log in
              </Link>
              {waitlist ? (
                showCta ? <WaitlistCta className={ctaClass} /> : null
              ) : (
                <LinkButton href="/#track" size="sm" variant="volt" className="hidden sm:inline-flex">
                  Track a link
                </LinkButton>
              )}
            </>
          )}
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            className="-mr-2 grid size-11 shrink-0 place-items-center rounded-xl transition hover:bg-ink/[0.05] lg:hidden"
            aria-label="Open menu"
            aria-expanded={menuOpen}
          >
            <Menu className="size-[22px]" aria-hidden />
          </button>
        </div>
      </div>

      <Sheet open={menuOpen} onClose={() => setMenuOpen(false)} title="Menu">
        <nav aria-label="Mobile">
          <ul className="-mx-1">
            {links.map((l) => (
              <li key={l.href}>
                <Link
                  href={l.href}
                  onClick={() => setMenuOpen(false)}
                  className="group flex min-h-13 items-center justify-between rounded-xl px-3 text-[17px] font-semibold transition-colors hover:bg-paper"
                >
                  <span>
                    {l.label}
                    {l.dev ? <span className="ml-2 align-middle font-mono text-[10px] tracking-wider text-muted">DEV</span> : null}
                  </span>
                  <ChevronRight className="size-5 text-faint transition group-hover:translate-x-0.5 group-hover:text-ink" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
          <div className="mt-4 grid gap-2.5 border-t border-line pt-5">
            {showCta ? <WaitlistCta size="lg" className="w-full" onClick={() => setMenuOpen(false)} /> : null}
            {user ? (
              <>
                <LinkButton href="/dashboard/settings" variant="outline" size="lg" onClick={() => setMenuOpen(false)}>
                  <Settings aria-hidden /> Settings &amp; alerts
                </LinkButton>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    void logout();
                  }}
                  className="inline-flex h-12 items-center justify-center gap-2 rounded-xl font-semibold text-muted hover:text-ink"
                >
                  <LogOut className="size-5" aria-hidden /> Log out
                </button>
              </>
            ) : (
              <>
                {!waitlist ? (
                  <LinkButton href="/#track" variant="volt" size="lg" onClick={() => setMenuOpen(false)}>
                    Track a link
                  </LinkButton>
                ) : null}
                <LinkButton href={loginHref} variant="outline" size="lg" onClick={() => setMenuOpen(false)}>
                  Log in{waitlist ? "" : " with WhatsApp"}
                </LinkButton>
              </>
            )}
          </div>
        </nav>
      </Sheet>
    </header>
  );
}
