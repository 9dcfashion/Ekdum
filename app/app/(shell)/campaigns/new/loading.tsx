import { PageHeaderSkeleton } from "@/components/shared/skeletons";
import { Skeleton } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <div aria-busy="true" aria-label="Loading your guest groups">
      <PageHeaderSkeleton back />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_23rem]">
        <div className="grid gap-4">
          <div className="rounded-xl border bg-card p-4 sm:p-5">
            <Skeleton className="mb-4 h-5 w-48" />
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {Array.from({ length: 6 }, (_, i) => (
                <Skeleton key={i} className="h-24 rounded-xl" />
              ))}
            </div>
          </div>
          <div className="rounded-xl border bg-card p-4 sm:p-5">
            <Skeleton className="mb-4 h-5 w-36" />
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {Array.from({ length: 9 }, (_, i) => (
                <Skeleton key={i} className="h-16 rounded-xl" />
              ))}
            </div>
            <Skeleton className="mt-4 h-10 w-full" />
            <Skeleton className="mt-4 h-32 w-full" />
          </div>
        </div>
        <div className="grid gap-4">
          <Skeleton className="h-72 w-full rounded-xl" />
          <Skeleton className="h-56 w-full rounded-xl" />
        </div>
      </div>
    </div>
  );
}
