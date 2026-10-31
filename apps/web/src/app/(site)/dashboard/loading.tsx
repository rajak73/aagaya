import { Skeleton } from "@/components/ui/bits";

export default function Loading() {
  return (
    <div className="mx-auto w-full max-w-6xl px-5 py-8 sm:px-6 sm:py-12 lg:px-8" aria-busy="true" aria-label="Loading your watchlist">
      <Skeleton className="h-4 w-32 rounded-md" />
      <Skeleton className="mt-3 h-11 w-64 rounded-lg sm:h-12" />
      <div className="mt-10 grid gap-10 lg:grid-cols-[1fr_340px]">
        <div className="grid content-start gap-4 sm:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-44 rounded-2xl" />
          ))}
        </div>
        <Skeleton className="hidden h-56 rounded-2xl lg:block" />
      </div>
    </div>
  );
}
