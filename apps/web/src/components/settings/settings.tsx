"use client";

import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, BellRing, Inbox, LogOut, Mail, MessageCircle, Send } from "lucide-react";
import { maskPhone } from "@aagaya/shared";
import { api, isApiError } from "@/lib/api";
import type { UpdateMeBody, UserDTO } from "@/lib/contracts";
import { useChannels, useMe } from "@/lib/hooks";
import { useLogout } from "@/lib/session-client";
import { cn, formatDate } from "@/lib/utils";
import { pushStateCopy, PushSwitch, usePush, useTelegramConnect } from "@/components/channels/channel-controls";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/bits";
import { Switch } from "@/components/ui/switch";

const isDev = process.env.NODE_ENV !== "production";

function DevBadge() {
  const label = (
    <span className="rounded-md border border-ink/25 bg-paper px-1.5 py-0.5 font-mono text-[10px] tracking-wider text-muted uppercase">
      dev outbox
    </span>
  );
  return isDev ? (
    <Link href="/dev/outbox" title="No real provider configured here — messages land in the dev outbox" className="hover:opacity-80">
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
    <li className="py-5 first:pt-1 last:pb-1">
      <div className="flex items-start gap-3.5">
        <span className={cn("grid size-11 shrink-0 place-items-center rounded-2xl border-2 border-ink", tone)} aria-hidden>
          {icon}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-bold">{title}</h3>
            {devMode ? <DevBadge /> : null}
          </div>
          <div className="mt-0.5 text-sm text-muted">{description}</div>
        </div>
        {control ? <div className="shrink-0 pt-1">{control}</div> : null}
      </div>
      {children ? <div className="mt-3 sm:pl-[58px]">{children}</div> : null}
    </li>
  );
}

function Panel({ title, children, id }: { title: string; children: React.ReactNode; id: string }) {
  return (
    <section aria-labelledby={id} className="rounded-[28px] border-2 border-ink bg-card p-5 shadow-hard sm:p-7">
      <h2 id={id} className="display text-3xl">
        {title}
      </h2>
      <div className="mt-4">{children}</div>
    </section>
  );
}

export function Settings() {
  const { user, mutate, isLoading } = useMe();
  const { data: channels } = useChannels();
  const logout = useLogout();
  const push = usePush();
  const tg = useTelegramConnect();
  const [name, setName] = useState<string | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  const [savingField, setSavingField] = useState<string | null>(null);

  if (!user) {
    return (
      <div className="mx-auto w-full max-w-3xl space-y-5 px-4 py-10 sm:px-6">
        <Skeleton className="h-14 w-72" />
        <Skeleton className="h-48 rounded-[28px]" />
        <Skeleton className="h-80 rounded-[28px]" />
        {!isLoading ? <p className="text-muted">You&apos;re logged out.</p> : null}
      </div>
    );
  }

  const save = async (body: UpdateMeBody, field: string, ok?: string) => {
    setSavingField(field);
    try {
      await mutate(
        async () => {
          const res = await api.updateMe(body);
          return { user: res.user };
        },
        { optimisticData: (cur) => ({ user: cur?.user ? ({ ...cur.user, ...body } as UserDTO) : null }), rollbackOnError: true, revalidate: false },
      );
      if (ok) toast(ok);
      return true;
    } catch (err) {
      toast.error(isApiError(err, "BAD_REQUEST") ? "That doesn't look right — check and try again." : "Couldn't save. Try again?");
      return false;
    } finally {
      setSavingField(null);
    }
  };

  const nameValue = name ?? user.name ?? "";
  const emailValue = email ?? user.email ?? "";
  const nameDirty = name !== null && name.trim() !== (user.name ?? "");
  const emailDirty = email !== null && email.trim() !== (user.email ?? "");
  const telegramAvailable = Boolean(channels?.telegram || channels?.telegramBotUsername);

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6 sm:py-12">
      <Link href="/dashboard" className="inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink">
        <ArrowLeft className="size-4" aria-hidden /> Watchlist
      </Link>
      <h1 className="display mt-3 text-6xl sm:text-7xl">Settings</h1>
      <p className="mt-2 text-muted">Choose where your &ldquo;Aa gaya!&rdquo; pings land. Turn on two — restocks don&apos;t wait.</p>

      <div className="mt-8 space-y-6">
        <Panel title="Alerts go to" id="s-channels">
          <ul className="divide-y-2 divide-ink/10">
            <ChannelRow
              icon={<MessageCircle className="size-5 text-white" />}
              tone="bg-wa"
              title="WhatsApp"
              devMode={channels ? !channels.whatsapp : false}
              description={user.phone ? <>To {maskPhone(user.phone)}</> : "No phone number on your account"}
              control={
                <Switch
                  label="WhatsApp alerts"
                  checked={user.whatsappOptIn}
                  disabled={!user.phone || savingField === "wa"}
                  onChange={(v) => void save({ whatsappOptIn: v }, "wa", v ? "WhatsApp alerts on" : "WhatsApp alerts off")}
                />
              }
            />
            <ChannelRow
              icon={<Send className="size-5 text-white" />}
              tone="bg-sky"
              title="Telegram"
              devMode={channels ? !channels.telegram && telegramAvailable : false}
              description={
                user.telegramLinked
                  ? `Connected${user.telegramUsername ? ` as @${user.telegramUsername}` : ""}`
                  : telegramAvailable
                    ? `Get alerts from ${channels?.telegramBotUsername ? `@${channels.telegramBotUsername}` : "our bot"}. One tap to connect.`
                    : "The Telegram bot isn't set up on this server yet."
              }
              control={
                user.telegramLinked ? (
                  <Button variant="ghost" size="sm" className="border-2 border-ink/15" loading={tg.busy} onClick={() => void tg.unlink()}>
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
                <p className="rounded-xl bg-paper px-3 py-2 text-sm text-muted">
                  Tap <b>Start</b> in Telegram — this updates by itself once the bot confirms.
                </p>
              ) : null}
            </ChannelRow>
            <ChannelRow
              icon={<BellRing className="size-5 text-ink" />}
              tone="bg-volt"
              title="Browser push"
              devMode={channels ? !channels.webpush : false}
              description={
                <>
                  {pushStateCopy(push.state)}
                  {user.pushSubscriptions > 0 ? ` On for ${user.pushSubscriptions} browser${user.pushSubscriptions === 1 ? "" : "s"} in total.` : ""}
                </>
              }
              control={<PushSwitch push={push} />}
            />
            <ChannelRow
              icon={<Mail className="size-5 text-white" />}
              tone="bg-ink"
              title="Email"
              devMode={channels ? !channels.email : false}
              description={user.email ? `To ${user.email}` : "Add an email for a backup copy of every alert."}
              control={
                <Switch
                  label="Email alerts"
                  checked={user.emailOptIn}
                  disabled={!user.email || savingField === "email-opt"}
                  onChange={(v) => void save({ emailOptIn: v }, "email-opt", v ? "Email alerts on" : "Email alerts off")}
                />
              }
            >
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const v = emailValue.trim();
                  void save({ email: v || null, ...(v && !user.email ? { emailOptIn: true } : {}) }, "email", v ? "Email saved" : "Email removed").then(
                    (ok) => ok && setEmail(null),
                  );
                }}
              >
                <label htmlFor="email" className="sr-only">
                  Email address
                </label>
                <input
                  id="email"
                  type="email"
                  autoComplete="email"
                  placeholder="you@example.com"
                  value={emailValue}
                  onChange={(e) => setEmail(e.target.value)}
                  className="h-11 min-w-0 flex-1 rounded-xl border-2 border-ink/20 bg-paper px-3 text-[15px] focus:border-ink focus:bg-card"
                />
                <Button type="submit" variant="outline" size="md" disabled={!emailDirty} loading={savingField === "email"}>
                  Save
                </Button>
              </form>
            </ChannelRow>
            <ChannelRow
              icon={<Inbox className="size-5 text-ink" />}
              tone="bg-paper-2"
              title="In-app inbox"
              description="Every alert also lands in the bell up top. Always on."
              control={<span className="rounded-full border-2 border-ink/15 px-2.5 py-1 text-xs font-semibold text-muted">Always on</span>}
            />
          </ul>
        </Panel>

        <Panel title="You" id="s-profile">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void save({ name: nameValue.trim() || null }, "name", "Name saved").then((ok) => ok && setName(null));
            }}
          >
            <label htmlFor="name" className="text-sm font-semibold">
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
                className="h-11 min-w-0 flex-1 rounded-xl border-2 border-ink/20 bg-paper px-3 text-[15px] focus:border-ink focus:bg-card"
              />
              <Button type="submit" variant="outline" disabled={!nameDirty} loading={savingField === "name"}>
                Save
              </Button>
            </div>
          </form>
          <dl className="mt-6 grid grid-cols-2 gap-4 text-sm">
            <div>
              <dt className="text-muted">Login number</dt>
              <dd className="mt-0.5 font-semibold tabular-nums">{user.phone ? maskPhone(user.phone) : "—"}</dd>
            </div>
            <div>
              <dt className="text-muted">Member since</dt>
              <dd className="mt-0.5 font-semibold">{formatDate(user.createdAt)}</dd>
            </div>
          </dl>
          <div className="mt-6 border-t-2 border-dashed border-ink/15 pt-5">
            <Button variant="outline" onClick={() => void logout()}>
              <LogOut className="size-4" aria-hidden /> Log out
            </Button>
          </div>
        </Panel>
      </div>
    </div>
  );
}
