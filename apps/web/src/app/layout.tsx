import type { Metadata, Viewport } from "next";
import { Anton, DM_Mono, DM_Sans } from "next/font/google";
import { unstable_rethrow } from "next/navigation";
import { Providers } from "@/components/providers";
import { devToolsEnabled, launchMode, waitlistGoal } from "@/server/config";
import { getMyWaitlistEntry } from "@/server/data";
import { getCurrentUser } from "@/server/session";
import "./globals.css";

const anton = Anton({ variable: "--font-anton", weight: "400", subsets: ["latin"], display: "swap" });
const dmSans = DM_Sans({ variable: "--font-dm-sans", subsets: ["latin"], axes: ["opsz"], display: "swap" });
const dmMono = DM_Mono({ variable: "--font-dm-mono", weight: ["400", "500"], subsets: ["latin"], display: "swap" });

const appUrl = process.env.APP_URL || "http://localhost:3000";
const description =
  "Size sold out? Paste a Myntra, AJIO or sneaker-store link, pick your size, and get a WhatsApp ping the second it restocks. Free. The Founding 100 waitlist is open.";

export const metadata: Metadata = {
  metadataBase: new URL(appUrl),
  title: { default: "AaGaya — back-in-stock alerts for your size", template: "%s · AaGaya" },
  description,
  applicationName: "AaGaya",
  manifest: "/manifest.webmanifest",
  keywords: ["restock alert", "back in stock", "sneakers India", "Myntra size alert", "AJIO restock", "WhatsApp alert"],
  openGraph: {
    type: "website",
    siteName: "AaGaya",
    title: "AaGaya — your size is back. You hear first.",
    description,
    locale: "en_IN",
  },
  twitter: { card: "summary_large_image", title: "AaGaya — your size is back. You hear first.", description },
  appleWebApp: { capable: true, title: "AaGaya", statusBarStyle: "black-translucent" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: "#f4f1e8",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

async function safeCurrentUser() {
  try {
    return await getCurrentUser();
  } catch (err) {
    unstable_rethrow(err);
    // DB down or session invalid: render logged-out instead of crashing every page.
    console.error("[layout] getCurrentUser failed", err);
    return null;
  }
}

/** The visitor's waitlist entry (cookie), so the header and panels know "you're #37" on first paint. */
async function safeWaitlistEntry() {
  if (launchMode() !== "waitlist") return null;
  try {
    return await getMyWaitlistEntry();
  } catch (err) {
    unstable_rethrow(err);
    console.error("[layout] getMyWaitlistEntry failed", err);
    return null;
  }
}

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const [user, waitlistEntry] = await Promise.all([safeCurrentUser(), safeWaitlistEntry()]);
  return (
    <html lang="en-IN" className={`${anton.variable} ${dmSans.variable} ${dmMono.variable} h-full antialiased`}>
      <body className="flex min-h-dvh flex-col bg-paper text-ink">
        <Providers
          initialUser={user}
          initialWaitlistEntry={waitlistEntry}
          config={{ devTools: devToolsEnabled(), launchMode: launchMode(), waitlistGoal: waitlistGoal() }}
        >
          {children}
        </Providers>
      </body>
    </html>
  );
}
