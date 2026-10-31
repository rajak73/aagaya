/**
 * Founder-editable waitlist copy. Everything a founder might want to tweak before launch lives
 * here: perks, the share message, the privacy line. Keep it honest — only promise what we'll do.
 */
import { WAITLIST_REFERRAL_BONUS } from "@aagaya/shared";

/** What a founding member gets. Shown on the landing (FAQ + join card) and the success state. */
export const FOUNDING_PERKS = [
  { title: "First in line", body: "Early access before the public launch — your alerts go live first." },
  { title: "Founding-member badge", body: "A permanent badge on your AaGaya account. You were here first." },
] as const;

/** One-line version of the perks, for tight spaces. */
export const FOUNDING_PERKS_LINE = "Early access + a founding-member badge";

/** Under the join form. The promise we keep: one WhatsApp at launch, nothing else. */
export const PRIVACY_LINE = "No spam. One WhatsApp when we launch.";

/** Referral explainer on the success card. */
export const REFERRAL_LINE = `Every friend who joins with your link moves you up ${WAITLIST_REFERRAL_BONUS} spots.`;

/**
 * WhatsApp share message (wa.me/?text=). Short, natural Hinglish; the link goes last so WhatsApp
 * renders the preview card under it.
 */
export function shareMessage(referralUrl: string): string {
  return `Yeh dekh 👀 AaGaya WhatsApp pe bata deta hai jab tera sold-out size wapas aata hai. Myntra, AJIO, sneaker stores sab. Pehle 100 mein aa ja, mere link se: ${referralUrl}`;
}

export const whatsappShareHref = (referralUrl: string) => `https://wa.me/?text=${encodeURIComponent(shareMessage(referralUrl))}`;

/** "Send to myself on WhatsApp": the private spot link, so they can restore the spot on any device. */
export const spotLinkMessage = (privateUrl: string) =>
  `My AaGaya waitlist spot. Keep this link private, it brings my spot back on any device: ${privateUrl}`;
export const whatsappSelfHref = (privateUrl: string) => `https://wa.me/?text=${encodeURIComponent(spotLinkMessage(privateUrl))}`;

export const SURVEY = {
  stores: { title: "Where do you shop?", hint: "Pick all that apply — we'll launch with the top ones." },
  soldOutFrequency: {
    title: "How often is your size sold out?",
    options: { rarely: "Rarely", sometimes: "Sometimes", often: "Often", always: "Always 😩" },
  },
  wouldPay: {
    title: "Would you pay ₹49/month for instant alerts?",
    hint: "Free stays free. This is for the fastest-possible pings on hyped drops.",
    options: { yes: "Yes", maybe: "Maybe", no: "No" },
  },
} as const;
