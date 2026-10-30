"use client";

import { useEffect } from "react";
import { RefreshCw } from "lucide-react";
import { Sticker } from "@/components/ui/bits";
import { Button, LinkButton } from "@/components/ui/button";

export function ErrorView({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  const digest = error instanceof Error && "digest" in error ? String((error as Error & { digest?: string }).digest ?? "") : "";
  return (
    <div className="flex flex-1 items-center">
      <div className="mx-auto w-full max-w-xl px-4 py-20 text-center sm:px-6">
        <Sticker tone="hot" rotate={4}>
          Oops
        </Sticker>
        <h1 className="display mt-6 text-5xl sm:text-6xl">Kuch toh gadbad hai</h1>
        <p className="mt-3 text-lg text-ink/70">
          Something broke while loading this page. It&apos;s us, not you. Try again — your watches are safe.
        </p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Button variant="volt" size="lg" onClick={() => retry()}>
            <RefreshCw className="size-5" aria-hidden /> Try again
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
