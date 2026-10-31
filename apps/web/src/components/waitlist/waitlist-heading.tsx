"use client";

import type { WaitlistMeDTO } from "@/lib/contracts";
import { useWaitlistMe } from "@/lib/waitlist";
import { SectionLabel } from "@/components/ui/bits";

/** /waitlist title: follows the shared entry, so it flips to "Your spot" the moment you join. */
export function WaitlistHeading({ initialEntry }: { initialEntry: WaitlistMeDTO | null }) {
  const { entry } = useWaitlistMe(initialEntry);
  return (
    <div>
      <SectionLabel>AaGaya waitlist</SectionLabel>
      <h1 className="display mt-3 text-[40px] sm:text-5xl">{entry ? "Your spot" : "Get in line"}</h1>
      <p className="mt-3 text-[17px] leading-[26px] text-muted">
        {entry
          ? entry.surveyDone
            ? "Your place in line, your link to bring friends, and the link that keeps your spot safe."
            : "Your place in line, your link to bring friends, and three quick questions."
          : "Back-in-stock alerts on WhatsApp for Myntra, AJIO and sneaker stores. Launching soon."}
      </p>
    </div>
  );
}
