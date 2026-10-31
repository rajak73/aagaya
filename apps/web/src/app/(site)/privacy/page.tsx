import type { Metadata } from "next";
import { Fragment } from "react";
import { Email, GrievanceCard, Item, LegalPage, List, P, TextLink, type LegalSection } from "@/components/legal/legal-page";
import { LEGAL } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: `What ${LEGAL.company} collects, why, who sees it, how long we keep it, and how to delete it. Written for India's DPDP Act, 2023.`,
};

const r = LEGAL.retention;

const SUMMARY = [
  <Fragment key="collect">
    We collect only what we need to send your restock alerts: your phone number, the links and sizes you watch, and, if you choose,
    your email, name and survey answers.
  </Fragment>,
  <Fragment key="whatsapp">
    WhatsApp is only for login codes, alerts you set up and, if you&apos;re on the waitlist, one message when we launch. No promos.
  </Fragment>,
  <Fragment key="sell">We never sell or rent your personal data.</Fragment>,
  <Fragment key="buy">When you tap Buy, the store sees a click from {LEGAL.company}, not your phone number.</Fragment>,
  <Fragment key="delete">
    Delete your account in <TextLink href="/dashboard/settings">Settings</TextLink> or leave the waitlist on{" "}
    <TextLink href="/waitlist">your spot page</TextLink>, any time.
  </Fragment>,
  <Fragment key="contact">
    Questions or complaints: <Email />.
  </Fragment>,
];

const SECTIONS: LegalSection[] = [
  {
    id: "who-we-are",
    title: "Who we are",
    body: (
      <>
        <P>
          {LEGAL.company} (&ldquo;we&rdquo;, &ldquo;us&rdquo;) runs {LEGAL.website} and the {LEGAL.company} service: back-in-stock and
          price-drop alerts for shoppers in India.
        </P>
        <P>
          Under India&apos;s Digital Personal Data Protection Act, 2023 (the &ldquo;DPDP Act&rdquo;), we are the Data Fiduciary for the
          personal data described here: we decide why and how it&apos;s used. This policy covers the website, the waitlist, the demo
          store and alerts on every channel.
        </P>
      </>
    ),
  },
  {
    id: "what-we-collect",
    title: "What we collect",
    body: (
      <>
        <List>
          <Item title="Phone number.">
            Your login (we send a one-time code to it) and where WhatsApp alerts go. If you join the waitlist, it&apos;s how we reach
            you at launch.
          </Item>
          <Item title="Email address, if you add one.">For backup copies of your alerts. We confirm the address before we send anything to it.</Item>
          <Item title="Name, if you add one.">Only so we can greet you.</Item>
          <Item title="Links and sizes you watch.">
            The product links you paste, the sizes and price targets you pick, and the alerts we send you. On the waitlist, the link
            you tell us you&apos;re waiting for.
          </Item>
          <Item title="Waitlist survey answers.">Where you shop, how often your size sells out, and whether you&apos;d pay for faster alerts.</Item>
          <Item title="Referral and campaign source.">
            If you arrive through a friend&apos;s link or a post or ad with a campaign tag, we record that so we can credit referrals and
            see which channels work.
          </Item>
          <Item title="Device and usage data.">
            Your IP address and browser type (user agent) when you use the service, mainly to stop spam and limit how many sign-ups and
            login codes one network can request; and clicks on Buy links.
          </Item>
          <Item title="Cookies and browser storage.">
            A session cookie keeps you logged in. A waitlist cookie remembers your spot on this device. Your browser&apos;s local
            storage remembers a referral code or campaign tag until you join, plus small preferences like a dismissed banner. If you
            turn on browser alerts, your browser gives us a push subscription address so we can deliver them.
          </Item>
        </List>
        <P>We don&apos;t collect payment details, government IDs, your contacts or your location.</P>
      </>
    ),
  },
  {
    id: "why-we-use-it",
    title: "Why we use it",
    body: (
      <>
        <List>
          <Item title="To send the alerts you set up.">Your phone number, email, the links and sizes you watch, and your push subscription.</Item>
          <Item title="To log you in and keep your account secure.">Your phone number, session cookie and IP address.</Item>
          <Item title="To run the waitlist.">Your position, referrals, the launch message: your phone number, waitlist cookie and referral source.</Item>
          <Item title="To decide which stores and features to build next.">Survey answers, the links people are waiting for, and usage in aggregate.</Item>
          <Item title="To prevent spam, fraud and abuse.">IP address, user agent and rate limits.</Item>
          <Item title="To earn affiliate commission.">A record that a Buy link was clicked. The store isn&apos;t told who you are.</Item>
        </List>
        <P>
          We don&apos;t build advertising profiles, and we don&apos;t make automated decisions about you that have legal or similarly
          significant effects.
        </P>
      </>
    ),
  },
  {
    id: "consent",
    title: "Your consent, and taking it back",
    body: (
      <>
        <P>
          We use your data because you agree to it when you join the waitlist, log in or set up an alert, and for the legitimate uses
          the DPDP Act allows, such as keeping the service secure.
        </P>
        <P>
          You can withdraw consent at any time: switch off a channel in <TextLink href="/dashboard/settings">Settings</TextLink>,
          delete a watch, leave the waitlist, or delete your account. Withdrawing doesn&apos;t undo what we did before, but we&apos;ll
          stop anything that needs that data, like alerts on that channel.
        </P>
      </>
    ),
  },
  {
    id: "messages",
    title: "WhatsApp and other messages",
    body: (
      <>
        <P>We use WhatsApp only for three things:</P>
        <List>
          <Item>login codes you request;</Item>
          <Item>alerts you set up (a size is back, or the price dropped below your target);</Item>
          <Item>if you&apos;re on the waitlist, one message when we launch.</Item>
        </List>
        <P>
          No promotions, newsletters or daily digests. The same rule applies to Telegram, email and browser push. You can switch any
          channel off in Settings.
        </P>
      </>
    ),
  },
  {
    id: "sharing",
    title: "Who we share it with",
    body: (
      <>
        <P>
          We never sell or rent personal data, and we don&apos;t share it for anyone else&apos;s marketing. We share it only with
          service providers that help us run {LEGAL.company}, under terms that limit them to our instructions:
        </P>
        <List>
          <Item title="Hosting and database providers,">which store the data and run the app.</Item>
          <Item title="Messaging providers:">
            the WhatsApp Business Platform (Meta) for WhatsApp messages, Telegram for Telegram alerts, our email provider, and the
            browser push services run by Google, Apple and Mozilla.
          </Item>
          <Item title="Stores, only when you tap Buy.">
            We send you to the store through an affiliate link. The store and the affiliate network see that the click came from{" "}
            {LEGAL.company}, plus whatever the store itself collects when you visit it. They never get your phone number or email from
            us.
          </Item>
          <Item title="Authorities, only when Indian law requires it,">
            for example a valid legal order, or to protect people and the service from fraud or abuse.
          </Item>
        </List>
        <P>If {LEGAL.company} is merged or acquired, your data may move with it under this policy, and we&apos;ll tell you first.</P>
      </>
    ),
  },
  {
    id: "where-stored",
    title: "Where your data is stored",
    body: (
      <P>
        With our hosting and messaging providers, whose servers may be in India or abroad. We transfer data outside India only where
        the DPDP Act permits it, and the same protections described here apply wherever it&apos;s stored.
      </P>
    ),
  },
  {
    id: "retention",
    title: "How long we keep it",
    body: (
      <>
        <List>
          <Item title="Account data">(phone number, email, name, watches, alert history): until you delete your account.</Item>
          <Item title="Waitlist entries">
            (phone number, survey answers, referrals): until we launch and invite you, plus up to {r.waitlistAfterLaunchDays} days, or
            until you leave the waitlist, whichever comes first. If you create an account at launch, the account rules apply.
          </Item>
          <Item title="Server and security logs">(IP address, user agent): up to {r.logsDays} days.</Item>
        </List>
        <P>
          When you delete your account or leave the waitlist, we remove your data from our live systems straight away and from backups
          within {r.backupsDays} days. We may keep records the law requires, such as accounts of affiliate commission, without details
          that identify you.
        </P>
      </>
    ),
  },
  {
    id: "your-rights",
    title: "Your rights",
    body: (
      <>
        <P>Under the DPDP Act you can:</P>
        <List>
          <Item title="Access.">Ask what personal data we hold about you and how we use it.</Item>
          <Item title="Correct and update.">
            Change your name or email in <TextLink href="/dashboard/settings">Settings</TextLink>, or ask us to fix anything else.
          </Item>
          <Item title="Erase.">
            Delete your account in Settings → Delete my account, or leave the waitlist on <TextLink href="/waitlist">your spot page</TextLink>{" "}
            → Leave the waitlist. We erase your data unless the law requires us to keep some of it.
          </Item>
          <Item title="Withdraw consent.">As described above.</Item>
          <Item title="Complain.">
            To our Grievance Officer (below) and, if you&apos;re not satisfied with the answer, to the Data Protection Board of India.
          </Item>
          <Item title="Nominate.">Name someone to use these rights for you if you die or can&apos;t act yourself. Email us to set this up.</Item>
        </List>
        <P>
          To use any right, email <Email subject="My data" />. We may ask you to confirm it&apos;s you, for example with a code sent to
          your number, before we act.
        </P>
      </>
    ),
  },
  {
    id: "children",
    title: "Children",
    body: (
      <P>
        {LEGAL.company} is for people aged {LEGAL.minimumAge} and over. We don&apos;t knowingly collect data from children. If you think
        a child has signed up, email <Email /> and we&apos;ll delete it.
      </P>
    ),
  },
  {
    id: "security",
    title: "Security",
    body: (
      <P>
        Everything is served over HTTPS. Login codes expire within minutes and are rate-limited, there are no passwords to leak, the
        session cookie can&apos;t be read by scripts, and only people who need access to data get it. No system is perfectly secure:
        if a breach affects your data, we&apos;ll tell you and the Data Protection Board of India as the law requires.
      </P>
    ),
  },
  {
    id: "changes",
    title: "Changes to this policy",
    body: (
      <P>
        We&apos;ll update the date at the top whenever this policy changes. If a change matters, for example a new use of your data,
        we&apos;ll tell you on the site or by message before it applies.
      </P>
    ),
  },
  {
    id: "contact",
    title: "Grievance Officer and contact",
    body: (
      <>
        <P>
          Questions, requests or complaints about your data go to our Grievance Officer. For anything else, write to <Email />.
        </P>
        <GrievanceCard />
        <P>
          See also our <TextLink href="/terms">Terms of Use</TextLink>.
        </P>
      </>
    ),
  },
];

export default function PrivacyPage() {
  return (
    <LegalPage
      eyebrow="Legal"
      title="Privacy Policy"
      intro={
        <>
          The short version: we collect what we need to tell you when your size is back, we never sell it, and you can delete it any
          time. The details are below, in plain language.
        </>
      }
      summary={SUMMARY}
      sections={SECTIONS}
      related={{ href: "/terms", label: "Terms of Use", body: `The rules for using ${LEGAL.company} and the waitlist.` }}
    />
  );
}
