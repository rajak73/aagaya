import { Skeleton } from "@/components/ui/bits";

export default function Loading() {
  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 px-5 py-8 sm:px-6 sm:py-12" aria-busy="true" aria-label="Loading settings">
      <Skeleton className="h-4 w-24 rounded-md" />
      <Skeleton className="h-12 w-56 rounded-lg" />
      <Skeleton className="mt-6 h-96 rounded-2xl" />
      <Skeleton className="h-64 rounded-2xl" />
    </div>
  );
}
