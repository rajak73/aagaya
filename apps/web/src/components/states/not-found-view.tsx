import { ArrowRight } from "lucide-react";
import { SectionLabel } from "@/components/ui/bits";
import { LinkButton } from "@/components/ui/button";

export function NotFoundView() {
  return (
    <div className="flex flex-1 items-center">
      <div className="mx-auto w-full max-w-3xl px-5 py-20 text-center sm:px-6 sm:py-28">
        <SectionLabel>Error 404 · size not found</SectionLabel>
        <p aria-hidden className="display mt-5 text-[120px] leading-[0.85] text-ink sm:text-[176px]">
          <span className="relative inline-block">
            <span className="absolute inset-x-[-0.08em] top-[0.18em] bottom-[0.04em] -z-0 -rotate-2 rounded-[0.06em] bg-volt" />
            <span className="relative">404</span>
          </span>
        </p>
        <h1 className="mt-6 text-2xl font-semibold tracking-[-0.02em] sm:text-[28px]">Yeh page sold out hai.</h1>
        <p className="mx-auto mt-2 max-w-md text-[17px] leading-7 text-muted">
          And unlike sneakers, it&apos;s not coming back. Let&apos;s get you somewhere useful.
        </p>
        <div className="mx-auto mt-8 flex max-w-xs flex-col gap-3 sm:max-w-none sm:flex-row sm:justify-center">
          <LinkButton href="/" variant="volt" size="lg">
            Go home <ArrowRight aria-hidden />
          </LinkButton>
          <LinkButton href="/demo-store" variant="outline" size="lg">
            Try the demo store
          </LinkButton>
        </div>
      </div>
    </div>
  );
}
