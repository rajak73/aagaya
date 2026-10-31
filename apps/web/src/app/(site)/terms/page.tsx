import type { Metadata } from "next";
import { Fragment } from "react";
import { WAITLIST_REFERRAL_BONUS } from "@aagaya/shared";
import { Email, GrievanceCard, Item, LegalPage, List, P, TextLink, type LegalSection } from "@/components/legal/legal-page";
import { courtsPhrase, LEGAL } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Terms of Use",
  description: `The rules for using ${LEGAL.company}: free restock alerts, affiliate links, the waitlist and Founding 100, fair use, and Indian law.`,
};

const SUMMARY = [
  <Fragment key="what">
    {LEGAL.company} watches sold-out sizes and tells you when they&apos;re back. It&apos;s free for shoppers.
  </Fragment>,
  <Fragment key="money">We may earn a small affiliate commission when you buy through our links. You pay the store&apos;s price.</Fragment>,
  <Fragment key="guarantee">We try hard, but we can&apos;t guarantee stock, prices, or that an alert beats the crowd.</Fragment>,
  <Fragment key="waitlist">The waitlist is free. Positions move with referrals, and perks and the launch date may change.</Fragment>,
  <Fragment key="fair">Play fair: no bots, fake sign-ups or fake referrals.</Fragment>,
  <Fragment key="law">
    Indian law applies. Questions go to <Email />.
  </Fragment>,
];

const SECTIONS: LegalSection[] = [
  {
    id: "about",
    title: `What ${LEGAL.company} is`,
    body: (
      <>
        <P>
          {LEGAL.company} (&ldquo;we&rdquo;, &ldquo;us&rdquo;) lets you paste a product link from a supported store, pick the sizes you
          want, and get an alert on WhatsApp, Telegram, browser push, email or in the app when a size comes back or the price drops.
          Before launch it also runs a waitlist and a demo store.
        </P>
        <P>
          By using {LEGAL.company} you agree to these terms and to our <TextLink href="/privacy">Privacy Policy</TextLink>. If you
          don&apos;t agree, please don&apos;t use the service.
        </P>
      </>
    ),
  },
  {
    id: "eligibility",
    title: "Who can use it",
    body: (
      <P>
        You must be {LEGAL.minimumAge} or older, able to enter a binding contract under Indian law, and use an Indian mobile number that
        you control. One account per person.
      </P>
    ),
  },
  {
    id: "accounts",
    title: "Your account and login codes",
    body: (
      <>
        <P>
          You log in with a one-time code sent to your number. Keep codes to yourself: anyone with a code can get into your account,
          and you&apos;re responsible for what happens in it. If you think someone else got in, email <Email subject="Account access" />.
        </P>
        <P>We may limit how many codes we send to one number or network, to stop abuse. In the demo, a guest session can use the demo store only.</P>
      </>
    ),
  },
  {
    id: "free",
    title: "Free for shoppers, and how we make money",
    body: (
      <>
        <P>
          {LEGAL.company} is free for shoppers. When you tap Buy, we send you to the store through an affiliate link, and the store
          may pay us a small commission if you buy. You pay exactly the store&apos;s price; the affiliate link never adds to it.
        </P>
        <P>
          We don&apos;t sell products. Your order, payment, delivery, returns and refunds are between you and the store. If we ever offer
          paid features, we&apos;ll show the price up front and you&apos;ll choose whether to pay.
        </P>
      </>
    ),
  },
  {
    id: "best-effort",
    title: "Alerts are best effort",
    body: (
      <>
        <P>
          We check listings regularly, but stores change their pages, block checks or go down, and messaging services have delays. An
          alert can be late, missed or, rarely, wrong.
        </P>
        <P>
          Stock, sizes and prices are set by the store and can change in seconds. Hyped drops can sell out before you tap. Always
          check the store&apos;s own page before you buy.
        </P>
      </>
    ),
  },
  {
    id: "waitlist",
    title: "The waitlist and Founding 100",
    body: (
      <List>
        <Item>Joining is free, and you can leave at any time from <TextLink href="/waitlist">your spot page</TextLink>.</Item>
        <Item>
          Your position is based on when you joined. Each friend who joins with your link moves you up {WAITLIST_REFERRAL_BONUS} spots,
          and other people&apos;s referrals can move you down. Positions are shown as they are and may change.
        </Item>
        <Item>
          Founding-member perks (early access and a founding-member badge) and the launch date may change. There is no fixed launch
          date.
        </Item>
        <Item>Before launch, we&apos;ll send you one WhatsApp message: the day we go live.</Item>
        <Item>We may remove entries or referrals that look automated, duplicated or fake.</Item>
      </List>
    ),
  },
  {
    id: "demo",
    title: "The demo store",
    body: (
      <P>
        Gully Market, our demo store, is fictional. Its brands, products, prices and stock are made up and nothing can be bought.
        Anyone using the demo can change its stock. Demo alerts are real messages from {LEGAL.company} to you, about pretend products.
      </P>
    ),
  },
  {
    id: "fair-use",
    title: "Play fair",
    body: (
      <>
        <P>Please don&apos;t:</P>
        <List>
          <Item>use bots or scripts to sign up, join the waitlist or refer people;</Item>
          <Item>create fake or duplicate accounts, entries or referrals;</Item>
          <Item>scrape {LEGAL.company}, overload it, or try to get around its limits;</Item>
          <Item>try to break its security or access anyone else&apos;s data;</Item>
          <Item>use it to harass anyone, resell alerts, or do anything unlawful.</Item>
        </List>
        <P>If you do, we may limit or suspend your account, remove waitlist entries or referrals, or block access.</P>
      </>
    ),
  },
  {
    id: "stores",
    title: "Stores and other services",
    body: (
      <P>
        Myntra, AJIO and the other stores we track are independent businesses, and their own terms and privacy policies apply when you
        visit them. We aren&apos;t affiliated with or endorsed by them unless we say so. The same goes for WhatsApp, Telegram and other
        services we use. Their names and trademarks belong to their owners.
      </P>
    ),
  },
  {
    id: "our-content",
    title: "Our content",
    body: (
      <P>
        The {LEGAL.company} name, logo, design and software belong to us. You may use the service for personal, non-commercial
        shopping. Product names and images belong to their owners; we show them only to help you recognise the product.
      </P>
    ),
  },
  {
    id: "liability",
    title: "Liability",
    body: (
      <>
        <P>
          {LEGAL.company} is provided &ldquo;as is&rdquo; and &ldquo;as available&rdquo;. As far as Indian law allows, we aren&apos;t
          liable for indirect or consequential losses, such as a sale you missed, a better price you could have found, or lost profits.
        </P>
        <P>
          Our total liability for any claim about {LEGAL.company} is limited to ₹1,000 or the amount you paid us in the 12 months
          before the claim, whichever is higher. Nothing here limits your rights under the Consumer Protection Act, 2019, or any
          liability the law doesn&apos;t allow us to limit.
        </P>
      </>
    ),
  },
  {
    id: "ending",
    title: "Ending things",
    body: (
      <P>
        You can stop any time: delete your account in <TextLink href="/dashboard/settings">Settings</TextLink> or leave the waitlist.
        We may suspend or end your access if you break these terms, or if we have to stop the service; where it&apos;s reasonable,
        we&apos;ll tell you first.
      </P>
    ),
  },
  {
    id: "law",
    title: "Governing law",
    body: (
      <P>
        These terms are governed by the laws of India. Any dispute will be decided by {courtsPhrase()}, without affecting any right you
        have to approach a consumer commission.
      </P>
    ),
  },
  {
    id: "contact",
    title: "Questions and complaints",
    body: (
      <>
        <P>
          Write to <Email />. For complaints, including about your data, contact our Grievance Officer:
        </P>
        <GrievanceCard />
      </>
    ),
  },
  {
    id: "changes",
    title: "Changes to these terms",
    body: (
      <P>
        We may update these terms as {LEGAL.company} grows. We&apos;ll change the date at the top, and if a change matters we&apos;ll
        tell you on the site or by message before it applies. If you keep using {LEGAL.company} after that, the new terms apply.
      </P>
    ),
  },
];

export default function TermsPage() {
  return (
    <LegalPage
      eyebrow="Legal"
      title="Terms of Use"
      intro={
        <>
          The rules for using {LEGAL.company}, its alerts and the waitlist, in plain language. Please also read our{" "}
          <TextLink href="/privacy">Privacy Policy</TextLink>.
        </>
      }
      summary={SUMMARY}
      sections={SECTIONS}
      related={{ href: "/privacy", label: "Privacy Policy", body: "What we collect, why, and how to delete it." }}
    />
  );
}
