import type { Metadata } from "next";
import Link from "next/link";
import { PasteLinkForm } from "@/components/paste-link-form";
import { SectionLabel } from "@/components/ui/bits";
import { TrackFlow } from "@/components/track/track-flow";
import { demoProductUrl } from "@/lib/demo";
import { firstParam } from "@/lib/utils";
import { launchMode } from "@/server/config";

export const metadata: Metadata = {
  title: "Track a product",
  description: "Pick the sold-out sizes you want and get pinged the second they restock.",
  robots: { index: false },
};

export default async function TrackPage(props: PageProps<"/track">) {
  const sp = await props.searchParams;
  const url = firstParam(sp.url)?.trim();
  const variants = firstParam(sp.variants)?.split(",").map(Number).filter(Number.isSafeInteger);

  if (!url) {
    const waitlist = launchMode() === "waitlist";
    return (
      <div className="mx-auto w-full max-w-2xl px-5 py-14 sm:px-6 sm:py-20">
        <SectionLabel>Track a product</SectionLabel>
        <h1 className="display mt-3 text-[40px] sm:text-[56px]">Paste a link</h1>
        <p className="mt-3 text-[17px] leading-[26px] text-muted">
          Copy a product link from Myntra, AJIO or a sneaker store and drop it here.
        </p>
        <PasteLinkForm className="mt-8" autoFocus demoUrl={demoProductUrl()} />
        {waitlist ? (
          <p className="mt-8 border-t border-line pt-5 text-sm leading-5 text-muted">
            Pre-launch: real stores open at launch,{" "}
            <Link href="/#join" className="font-semibold text-ink underline decoration-ink/25 underline-offset-4 hover:decoration-ink">
              join the waitlist
            </Link>{" "}
            to be first. The demo store works end to end today.
          </p>
        ) : null}
      </div>
    );
  }

  // Keyed by URL so pasting a new link starts a fresh flow.
  return <TrackFlow key={url} url={url} preselect={variants} />;
}
