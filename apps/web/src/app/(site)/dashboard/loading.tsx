import { Skeleton } from "@/components/ui/bits";

export default function Loading() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-12" aria-busy="true" aria-label="Loading your watchlist">
      <Skeleton className="h-3 w-32" />
      <Skeleton className="mt-4 h-16 w-72" />
      <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:w-[calc(100%-380px)]">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-44 rounded-3xl" />
        ))}
      </div>
    </div>
  );
}
