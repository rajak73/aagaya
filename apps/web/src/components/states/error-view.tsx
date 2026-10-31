"use client";

import { useEffect } from "react";
import { RefreshCw } from "lucide-react";
import { SectionLabel } from "@/components/ui/bits";
import { Button, LinkButton } from "@/components/ui/button";

export function ErrorView({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  const digest = error instanceof Error && "digest" in error ? String((error as Error & { digest?: string }).digest ?? "") : "";
  return (
    <div className="flex flex-1 items-center">
      <div className="mx-auto w-full max-w-xl px-5 py-20 text-center sm:px-6 sm:py-28">
        <SectionLabel>Something broke</SectionLabel>
        <h1 className="display mt-4 text-[40px] sm:text-[56px]">Kuch toh gadbad hai</h1>
        <p className="mx-auto mt-4 max-w-md text-[17px] leading-7 text-muted">
          Something broke while loading this page. It&apos;s us, not you. Try again — your watches are safe.
        </p>
        <div className="mx-auto mt-8 flex max-w-xs flex-col gap-3 sm:max-w-none sm:flex-row sm:justify-center">
          <Button variant="volt" size="lg" onClick={() => retry()}>
            <RefreshCw aria-hidden /> Try again
          </Button>
          <LinkButton href="/" variant="outline" size="lg">
            Go home
          </LinkButton>
        </div>
        {digest ? <p className="mt-6 font-mono text-xs text-faint">ref: {digest}</p> : null}
      </div>
    </div>
  );
}
