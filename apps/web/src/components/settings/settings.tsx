"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useSWRConfig } from "swr";
import { ArrowLeft, ArrowRight, BellRing, Inbox, LogOut, Mail, MailCheck, MailWarning, MessageCircle, RefreshCw, Send, X } from "lucide-react";
import { api, isApiError } from "@/lib/api";
import type { UpdateMeBody, UserDTO } from "@/lib/contracts";
import { useAppConfig, useDevTools } from "@/lib/app-config";
import { flashToast } from "@/lib/flash";
import { useChannels, useMe } from "@/lib/hooks";
import { useLogout } from "@/lib/session-client";
import { cn, formatDate } from "@/lib/utils";
import { useWaitlistMe } from "@/lib/waitlist";
import { pushStateCopy, PushSwitch, usePush, useTelegramConnect } from "@/components/channels/channel-controls";
import { Button, LinkButton } from "@/components/ui/button";
import { Badge, Skeleton } from "@/components/ui/bits";
import { ConfirmDialog } from "@/components/ui/confirm";
import { Switch } from "@/components/ui/switch";

/** "+919876543210" -> "+91 98765 43210". It's the user's own number: no masking on their own settings page. */
function formatPhone(e164: string): string {
  const local = e164.replace(/^\+91/, "");
  return local.length === 10 ? `+91 ${local.slice(0, 5)} ${local.slice(5)}` : e164;
}

function DevBadge() {
  const isDev = useDevTools();
  const label = (
    <Badge tone="outline" className="h-5 rounded px-1.5 font-mono text-[10px] font-medium tracking-wider uppercase">
      dev outbox
    </Badge>
  );
  return isDev ? (
    <Link href="/dev/outbox" title="No real provider configured here — messages land in the dev outbox" className="rounded hover:opacity-80">
      {label}
    </Link>
  ) : (
    <span title="Not configured on this server">{label}</span>
  );
}

function ChannelRow({
  icon,
  tone,
  title,
  devMode,
  description,
  control,
  children,
}: {
  icon: React.ReactNode;
  tone: string;
  title: string;
  devMode?: boolean;
  description: React.ReactNode;
  control?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <li className="py-5 first:pt-0 last:pb-0">
      <div className="flex items-start gap-3.5">
        <span className={cn("grid size-10 shrink-0 place-items-center rounded-xl [&_svg]:size-[18px]", tone)} aria-hidden>
          {icon}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex min-h-6 flex-wrap items-center gap-2">
            <h3 className="text-[15px] font-semibold">{title}</h3>
            {devMode ? <DevBadge /> : null}
          </div>
          <div className="mt-0.5 text-sm text-muted">{description}</div>
        </div>
        {control ? <div className="shrink-0 pt-1">{control}</div> : null}
      </div>
      {children ? <div className="mt-3 sm:pl-[54px]">{children}</div> : null}
    </li>
  );
}

function Panel({ title, description, children, id }: { title: string; description?: string; children: React.ReactNode; id: string }) {
  return (
    <section aria-labelledby={id} className="surface rounded-2xl p-5 sm:p-6">
      <h2 id={id} className="text-lg font-semibold tracking-[-0.015em]">
        {title}
      </h2>
      {description ? <p className="mt-0.5 text-sm text-muted">{description}</p> : null}
      <div className="mt-5 border-t border-line pt-5">{children}</div>
    </section>
  );
}

const inputCls =
  "h-11 min-w-0 flex-1 rounded-xl border border-line-strong bg-card px-3.5 text-[15px] transition-[border-color,box-shadow] placeholder:text-faint hover:border-ink/40 focus:border-ink focus:shadow-[0_0_0_4px_rgb(198_255_61/0.5)] focus:outline-none";
/** Error state: border and focus halo both switch to the error tint. */
const inputErrorCls =
  "border-hot-ink hover:border-hot-ink focus:border-hot-ink focus:shadow-[0_0_0_4px_rgb(255_90_54/0.22)]";

const EMAIL_RE = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)*\.[a-z]{2,}$/i;

function emailProblem(v: string): string | null {
  if (!v) return null;
  if (!EMAIL_RE.test(v)) return "That email doesn't look right. Check for typos, like a missing @ or .com";
  return null;
}

/** Outcome of the emailed confirmation link (/api/me/email/confirm redirects here with ?email=). */
function EmailBanner({ status, onClose }: { status: "verified" | "invalid"; onClose: () => void }) {
  const ok = status === "verified";
  return (
    <div
      role="status"
      className={cn("mt-6 flex items-start gap-3 rounded-2xl border p-4", ok ? "border-mint/30 bg-mint-soft" : "border-hot/30 bg-hot-soft")}
    >
      <span
        className={cn("grid size-9 shrink-0 place-items-center rounded-xl bg-card", ok ? "text-mint-ink" : "text-hot-ink")}
        aria-hidden
      >
        {ok ? <MailCheck className="size-[18px]" /> : <MailWarning className="size-[18px]" />}
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{ok ? "Email confirmed" : "That link didn't work"}</p>
        <p className="text-sm text-ink/75">
          {ok
            ? "Alert copies will land in your inbox (if email alerts are on below)."
            : "It may have expired (links last 24 hours) or your email changed since. Send yourself a fresh one below."}
        </p>
      </div>
      <button type="button" onClick={onClose} className="-m-1.5 grid size-11 shrink-0 place-items-center rounded-xl hover:bg-ink/10" aria-label="Dismiss">
        <X className="size-5" aria-hidden />
      </button>
    </div>
  );
}

/** Guests (demo accounts) get in-app + push only; point them at the waitlist for WhatsApp at launch. */
function GuestNudge() {
  const { launchMode } = useAppConfig();
  const { entry } = useWaitlistMe();
  const waitlist = launchMode === "waitlist";
  return (
    <section aria-labelledby="s-guest" className="surface flex flex-col gap-4 rounded-2xl p-5 sm:flex-row sm:items-center sm:p-6">
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-wa text-white [&_svg]:size-[18px]" aria-hidden>
        <MessageCircle />
      </span>
      <div className="min-w-0 flex-1">
        <h2 id="s-guest" className="text-[15px] font-semibold">
          {entry
            ? `You're #${entry.position.toLocaleString("en-IN")} on the waitlist`
            : waitlist
              ? "Join the waitlist to get WhatsApp alerts at launch"
              : "Log in with your number for WhatsApp alerts"}
        </h2>
        <p className="mt-0.5 text-sm text-muted">
          {entry
            ? "We'll WhatsApp you the day we launch. Until then, guest alerts land here and as browser push."
            : "Guest accounts are for the demo store: alerts land in the inbox and as browser push."}
        </p>
      </div>
      {entry ? null : waitlist ? (
        <LinkButton href="/#join" variant="primary" size="md" className="shrink-0">
          Join the waitlist <ArrowRight aria-hidden />
        </LinkButton>
      ) : (
        <LinkButton href="/login?next=/dashboard/settings" variant="primary" size="md" className="shrink-0">
          Log in <ArrowRight aria-hidden />
        </LinkButton>
      )}
    </section>
  );
}

/** Quiet danger zone at the bottom of settings. */
function DeleteAccount({ guest }: { guest: boolean }) {
  const [open, setOpen] = useState(false);
  const { mutate } = useSWRConfig();
  return (
    <section aria-labelledby="s-delete" className="mt-10 border-t border-line pt-6">
      <h2 id="s-delete" className="text-[15px] font-semibold">
        Delete {guest ? "guest account" : "account"}
      </h2>
      <p className="mt-0.5 max-w-[34em] text-sm text-muted">
        Removes your watches, alert history, connected channels and settings for good. Your waitlist spot is separate — leave
        it from{" "}
        <Link href="/waitlist" className="font-medium text-ink underline decoration-ink/25 underline-offset-4 hover:decoration-ink">
          your waitlist page
        </Link>
        .
      </p>
      <Button
        variant="outline"
        className="mt-4 text-hot-ink hover:border-hot-ink/50 hover:bg-hot-soft/40"
        onClick={() => setOpen(true)}
      >
        Delete my account
      </Button>
      <ConfirmDialog
        open={open}
        onClose={() => setOpen(false)}
        title={guest ? "Delete your guest account?" : "Delete your account?"}
        description="This can't be undone."
        confirmLabel="Delete account"
        onConfirm={async () => {
          try {
            await api.deleteMe();
          } catch {
            toast.error("Couldn't delete your account. Try again?");
            return false;
          }
          await mutate(() => true, undefined, { revalidate: false });
          flashToast("Account deleted. Phir milenge 👋");
          // Full page load: drops every per-user cache in memory (same as logout).
          // eslint-disable-next-line @next/next/no-location-assign-relative-destination
          window.location.assign("/");
          return true;
        }}
      >
        <ul className="space-y-2 text-[15px] leading-[22px] text-ink/80">
          {[
            "Every watch, and the alerts we've sent you",
            guest ? "Browser push on this device" : "Your login number, email and connected channels",
            "Your name and settings",
          ].map((t) => (
            <li key={t} className="flex gap-2.5">
              <span className="mt-[9px] size-1.5 shrink-0 rounded-full bg-hot" aria-hidden />
              {t}
            </li>
          ))}
        </ul>
        <p className="mt-4 rounded-xl bg-paper-2/70 px-3.5 py-2.5 text-sm text-muted">
          Your waitlist spot isn&apos;t touched. You can leave the waitlist from your waitlist page.
        </p>
      </ConfirmDialog>
    </section>
  );
}

export function Settings({ emailStatus }: { emailStatus?: "verified" | "invalid" }) {
  const { user, mutate, isLoading } = useMe();
  const { data: channels } = useChannels();
  const logout = useLogout();
  const push = usePush();
  const tg = useTelegramConnect();
  const devTools = useDevTools();
  const [name, setName] = useState<string | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [savingField, setSavingField] = useState<string | null>(null);
  const [banner, setBanner] = useState(emailStatus ?? null);
  const [devVerifyUrl, setDevVerifyUrl] = useState<string | null>(null);
  const [resending, setResending] = useState(false);

  // Show the confirmation outcome once: drop ?email= from the URL so a refresh doesn't repeat it,
  // and re-read the account (it may have been confirmed in another tab or browser).
  useEffect(() => {
    if (!emailStatus) return;
    window.history.replaceState(null, "", "/dashboard/settings");
    void mutate();
  }, [emailStatus, mutate]);

  if (!user) {
    return (
      <div className="mx-auto w-full max-w-3xl space-y-4 px-5 py-10 sm:px-6">
        <Skeleton className="h-12 w-56 rounded-lg" />
        <Skeleton className="h-48 rounded-2xl" />
        <Skeleton className="h-80 rounded-2xl" />
        {!isLoading ? <p className="text-muted">You&apos;re logged out.</p> : null}
      </div>
    );
  }

  const save = async (body: UpdateMeBody, field: string, ok?: string) => {
    setSavingField(field);
    try {
      let dev: string | undefined;
      await mutate(
        async () => {
          const res = await api.updateMe(body);
          dev = res.devVerifyUrl;
          return { user: res.user };
        },
        { optimisticData: (cur) => ({ user: cur?.user ? ({ ...cur.user, ...body } as UserDTO) : null }), rollbackOnError: true, revalidate: false },
      );
      if (body.email !== undefined) setDevVerifyUrl(dev ?? null);
      if (ok) toast(ok);
      return true;
    } catch (err) {
      toast.error(isApiError(err, "BAD_REQUEST") ? "That doesn't look right — check and try again." : "Couldn't save. Try again?");
      return false;
    } finally {
      setSavingField(null);
    }
  };

  const resend = async () => {
    setResending(true);
    try {
      const res = await api.sendEmailVerification();
      setDevVerifyUrl(res.devVerifyUrl ?? null);
      toast("Fresh link sent 📬", { description: `Check ${user.email} (and the spam folder).` });
    } catch (err) {
      if (isApiError(err, "RATE_LIMITED")) {
        const mins = err.retryAfterSec ? Math.ceil(err.retryAfterSec / 60) : null;
        toast.error("Thoda ruko — we've sent a few already", {
          description: `Check your inbox and spam folder${mins ? `, or try again in ${mins} min` : ""}.`,
        });
      } else {
        toast.error("Couldn't send the link. Try again?");
      }
    } finally {
      setResending(false);
    }
  };

  const nameValue = name ?? user.name ?? "";
  const emailValue = email ?? user.email ?? "";
  const nameDirty = name !== null && name.trim() !== (user.name ?? "");
  const emailDirty = email !== null && email.trim() !== (user.email ?? "");
  const telegramAvailable = Boolean(channels?.telegram || channels?.telegramBotUsername);
  const guest = user.isGuest === true;
  // Developer-facing details (dev outbox badges, "bot isn't set up") only where dev tools are on.
  const devBadge = (configured: boolean | undefined) => devTools && channels !== undefined && !configured;

  return (
    <div className="mx-auto w-full max-w-3xl px-5 py-8 sm:px-6 sm:py-12">
      <Link href="/dashboard" className="-my-2 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink">
        <ArrowLeft className="size-4" aria-hidden /> Watchlist
      </Link>
      <h1 className="display mt-2 text-[36px] sm:text-5xl">Settings</h1>
      <p className="mt-3 text-[15px] text-muted">
        {guest
          ? "You're trying AaGaya as a guest. Demo alerts land in your inbox and as browser push."
          : <>Choose where your &ldquo;Aa gaya!&rdquo; pings land. Turn on two — restocks don&apos;t wait.</>}
      </p>
      {banner ? <EmailBanner status={banner} onClose={() => setBanner(null)} /> : null}

      <div className="mt-8 space-y-4 sm:space-y-6">
        {guest ? <GuestNudge /> : null}
        <Panel title="Alerts go to" description="Every restock pings each channel that's on." id="s-channels">
          <ul className="divide-y divide-line">
            {guest ? null : (
            <ChannelRow
              icon={<MessageCircle />}
              tone="bg-wa text-white"
              title="WhatsApp"
              devMode={devBadge(channels?.whatsapp)}
              description={user.phone ? <>To {formatPhone(user.phone)}</> : "No phone number on your account"}
              control={
                <Switch
                  label="WhatsApp alerts"
                  checked={user.whatsappOptIn}
                  disabled={!user.phone || savingField === "wa"}
                  onChange={(v) => void save({ whatsappOptIn: v }, "wa", v ? "WhatsApp alerts on" : "WhatsApp alerts off")}
                />
              }
            />
            )}
            {/* Telegram: hidden for guests, and (outside dev) wherever the bot isn't set up. */}
            {guest || (!telegramAvailable && !user.telegramLinked && !devTools) ? null : (
            <ChannelRow
              icon={<Send />}
              tone="bg-sky text-white"
              title="Telegram"
              devMode={devBadge(channels?.telegram) && telegramAvailable}
              description={
                user.telegramLinked
                  ? `Connected${user.telegramUsername ? ` as @${user.telegramUsername}` : ""}`
                  : telegramAvailable
                    ? `Get alerts from ${channels?.telegramBotUsername ? `@${channels.telegramBotUsername}` : "our bot"}. One tap to connect.`
                    : "The Telegram bot isn't set up on this server yet."
              }
              control={
                user.telegramLinked ? (
                  <Button variant="outline" size="sm" loading={tg.busy} onClick={() => void tg.unlink()}>
                    Disconnect
                  </Button>
                ) : (
                  <Button variant="outline" size="sm" loading={tg.busy} disabled={!telegramAvailable} onClick={() => void tg.connect()}>
                    {tg.waiting ? "Waiting…" : "Connect"}
                  </Button>
                )
              }
            >
              {tg.waiting ? (
                <p className="rounded-xl bg-paper-2/60 px-3 py-2 text-sm text-muted">
                  Tap <b>Start</b> in Telegram — this updates by itself once the bot confirms.
                </p>
              ) : null}
            </ChannelRow>
            )}
            <ChannelRow
              icon={<BellRing />}
              tone="bg-ink text-volt"
              title="Browser push"
              devMode={devBadge(channels?.webpush)}
              description={
                <>
                  {pushStateCopy(push.state)}
                  {user.pushSubscriptions > 0 ? ` On for ${user.pushSubscriptions} browser${user.pushSubscriptions === 1 ? "" : "s"} in total.` : ""}
                </>
              }
              control={<PushSwitch push={push} />}
            />
            {guest ? null : (
            <ChannelRow
              icon={<Mail />}
              tone="bg-paper-2 text-ink"
              title="Email"
              devMode={devBadge(channels?.email)}
              description={
                !user.email ? (
                  "Add an email for a backup copy of every alert."
                ) : user.emailVerified ? (
                  <span className="inline-flex flex-wrap items-center gap-x-2">
                    <span className="break-all">To {user.email}</span>
                    <span className="inline-flex items-center gap-1 font-semibold text-mint-ink">
                      <MailCheck className="size-3.5" aria-hidden /> Confirmed
                    </span>
                  </span>
                ) : (
                  <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="break-all">To {user.email}</span>
                    <Badge tone="hot" className="h-5">
                      Not confirmed
                    </Badge>
                  </span>
                )
              }
              control={
                <Switch
                  label="Email alerts"
                  checked={user.emailOptIn}
                  disabled={!user.email || savingField === "email-opt"}
                  onChange={(v) =>
                    void save(
                      { emailOptIn: v },
                      "email-opt",
                      v ? (user.emailVerified ? "Email alerts on" : "Email alerts on — they start once you confirm your address") : "Email alerts off",
                    )
                  }
                />
              }
            >
              {user.email && !user.emailVerified ? (
                <div className="mb-3 rounded-xl bg-paper-2/60 px-3.5 py-3 text-sm">
                  <p className="text-ink/80">
                    We sent a confirmation link to <b className="break-all">{user.email}</b>. Tap it to start getting email alerts.
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3">
                    <button
                      type="button"
                      onClick={() => void resend()}
                      disabled={resending}
                      className="inline-flex min-h-11 items-center gap-1.5 font-semibold underline decoration-2 underline-offset-4 disabled:opacity-50"
                    >
                      <RefreshCw className={cn("size-4", resending && "animate-spin")} aria-hidden /> {resending ? "Sending…" : "Resend link"}
                    </button>
                    {devTools && devVerifyUrl ? (
                      <a
                        href={devVerifyUrl}
                        className="inline-flex min-h-11 items-center gap-2 font-semibold text-ink hover:opacity-80"
                        title="Email isn't configured here, so the link isn't really sent"
                      >
                        <Badge tone="ink" className="h-5 rounded px-1.5 font-mono text-[10px] font-medium tracking-wider text-volt uppercase">dev</Badge>
                        Open the confirmation link
                      </a>
                    ) : null}
                  </div>
                </div>
              ) : null}
              <form
                noValidate
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const v = emailValue.trim();
                  const problem = emailProblem(v);
                  setEmailError(problem);
                  if (problem) {
                    document.getElementById("email")?.focus();
                    return;
                  }
                  void save(
                    { email: v || null, ...(v && !user.email ? { emailOptIn: true } : {}) },
                    "email",
                    v ? "Saved! Check your inbox for a confirmation link 📬" : "Email removed",
                  ).then((ok) => ok && setEmail(null));
                }}
              >
                <label htmlFor="email" className="sr-only">
                  Email address
                </label>
                <input
                  id="email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  autoCapitalize="off"
                  spellCheck={false}
                  placeholder="you@example.com"
                  value={emailValue}
                  aria-invalid={emailError ? true : undefined}
                  aria-describedby={emailError ? "email-error" : undefined}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (emailError) setEmailError(null);
                  }}
                  onBlur={() => emailDirty && setEmailError(emailProblem(emailValue.trim()))}
                  className={cn(inputCls, emailError && inputErrorCls)}
                />
                <Button type="submit" variant="outline" size="md" disabled={!emailDirty} loading={savingField === "email"}>
                  Save
                </Button>
              </form>
              {emailError ? (
                <p id="email-error" role="alert" className="mt-2 text-sm font-medium text-hot-ink">
                  {emailError}
                </p>
              ) : null}
            </ChannelRow>
            )}
            <ChannelRow
              icon={<Inbox />}
              tone="bg-paper-2 text-ink"
              title="In-app inbox"
              description="Every alert also lands in the bell up top. Always on."
              control={<Badge tone="outline">Always on</Badge>}
            />
          </ul>
        </Panel>

        <Panel title="You" description={guest ? "Your guest account and how we greet you." : "Your login and how we greet you."} id="s-profile">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void save({ name: nameValue.trim() || null }, "name", "Name saved").then((ok) => ok && setName(null));
            }}
          >
            <label htmlFor="name" className="text-sm font-medium">
              What should we call you?
            </label>
            <div className="mt-2 flex gap-2">
              <input
                id="name"
                autoComplete="given-name"
                maxLength={60}
                placeholder="Your name"
                value={nameValue}
                onChange={(e) => setName(e.target.value)}
                className={inputCls}
              />
              <Button type="submit" variant="outline" disabled={!nameDirty} loading={savingField === "name"}>
                Save
              </Button>
            </div>
          </form>
          <dl className="mt-6 grid grid-cols-2 gap-4 text-sm">
            <div>
              <dt className="text-muted">{guest ? "Account" : "Login number"}</dt>
              <dd className="mt-0.5 font-medium tabular-nums">{guest ? "Guest (demo)" : user.phone ? formatPhone(user.phone) : "—"}</dd>
            </div>
            <div>
              <dt className="text-muted">Member since</dt>
              <dd className="mt-0.5 font-medium">{formatDate(user.createdAt)}</dd>
            </div>
          </dl>
          <div className="mt-6 border-t border-line pt-5">
            <Button variant="outline" onClick={() => void logout()}>
              <LogOut aria-hidden /> {guest ? "End guest session" : "Log out"}
            </Button>
          </div>
        </Panel>
      </div>

      <DeleteAccount guest={guest} />
    </div>
  );
}
