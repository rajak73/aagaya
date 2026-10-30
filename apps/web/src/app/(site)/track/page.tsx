import type { Metadata } from "next";
import { PasteLinkForm } from "@/components/paste-link-form";
import { TrackFlow } from "@/components/track/track-flow";
import { firstParam } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Track a product",
  description: "Pick the sold-out sizes you want and get pinged the second they restock.",
  robots: { index: false },
};

export default async function TrackPage(props: PageProps<"/track">) {
  const sp = await props.searchParams;
  const url = firstParam(sp.url)?.trim();
  const sizes = firstParam(sp.sizes)?.split(",").filter(Boolean);

  if (!url) {
    return (
      <div className="mx-auto w-full max-w-2xl px-4 py-14 sm:px-6 sm:py-20">
        <h1 className="display text-6xl sm:text-7xl">Paste a link</h1>
        <p className="mt-3 text-lg text-ink/70">Copy a product link from Myntra, AJIO or a sneaker store and drop it here.</p>
        <PasteLinkForm className="mt-8" autoFocus />
      </div>
    );
  }

  // Keyed by URL so pasting a new link starts a fresh flow.
  return <TrackFlow key={url} url={url} preselectSizes={sizes} />;
}
