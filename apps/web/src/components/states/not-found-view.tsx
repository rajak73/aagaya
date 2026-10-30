import { ArrowRight } from "lucide-react";
import { Sticker } from "@/components/ui/bits";
import { LinkButton } from "@/components/ui/button";

export function NotFoundView() {
  return (
    <div className="bg-dots flex flex-1 items-center">
      <div className="mx-auto w-full max-w-3xl px-4 py-20 text-center sm:px-6 sm:py-28">
        <Sticker tone="hot" rotate={-5}>
          Size not found
        </Sticker>
        <h1 className="display mt-6 text-[110px] leading-[0.85] sm:text-[180px]">404</h1>
        <p className="display mt-2 text-4xl sm:text-5xl">Yeh page sold out hai.</p>
        <p className="mx-auto mt-4 max-w-md text-lg text-ink/70">
          And unlike sneakers, it&apos;s not coming back. Let&apos;s get you somewhere useful.
        </p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <LinkButton href="/" variant="volt" size="lg">
            Track a product <ArrowRight className="size-5" aria-hidden />
          </LinkButton>
          <LinkButton href="/dashboard" variant="outline" size="lg">
            My watchlist
          </LinkButton>
        </div>
      </div>
    </div>
  );
}
