import { Skeleton } from "@/components/ui/bits";

export default function Loading() {
  return (
    <div
      className="mx-auto grid w-full max-w-6xl gap-8 px-5 py-6 sm:px-6 sm:py-12 lg:grid-cols-[1fr_1.05fr] lg:gap-14 lg:px-8"
      aria-busy="true"
    >
      <Skeleton className="aspect-square rounded-2xl" />
      <div className="space-y-4">
        <Skeleton className="h-3 w-24 rounded-md" />
        <Skeleton className="h-10 w-4/5 rounded-lg" />
        <Skeleton className="h-8 w-40 rounded-lg" />
        <Skeleton className="h-16 rounded-2xl" />
        <div className="grid grid-cols-3 gap-2 pt-4 sm:grid-cols-4">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-16 rounded-xl" />
          ))}
        </div>
      </div>
    </div>
  );
}
