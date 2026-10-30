import { Skeleton } from "@/components/ui/bits";

export default function Loading() {
  return (
    <div className="mx-auto w-full max-w-3xl space-y-5 px-4 py-8 sm:px-6 sm:py-12" aria-busy="true" aria-label="Loading settings">
      <Skeleton className="h-4 w-24" />
      <Skeleton className="h-16 w-64" />
      <Skeleton className="h-96 rounded-[28px]" />
      <Skeleton className="h-64 rounded-[28px]" />
    </div>
  );
}
