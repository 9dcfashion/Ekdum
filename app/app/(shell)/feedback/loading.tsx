import { FiltersSkeleton, PageHeaderSkeleton, TableSkeleton } from "@/components/shared/skeletons";
import { Skeleton } from "@/components/ui/skeleton";

/** Header, filters, the average + star-spread cards, then the list. */
export default function Loading() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading feedback">
      <PageHeaderSkeleton />
      <FiltersSkeleton count={2} />
      <div className="mb-5 grid gap-3 md:grid-cols-[minmax(0,16rem)_minmax(0,1fr)]">
        <div className="rounded-xl border bg-card p-4 sm:p-5">
          <Skeleton className="h-3.5 w-24" />
          <Skeleton className="mt-2 h-10 w-20" />
          <Skeleton className="mt-3 h-5 w-32" />
          <Skeleton className="mt-3 h-11 w-full" />
        </div>
        <div className="grid gap-3 rounded-xl border bg-card p-4 sm:p-5">
          <Skeleton className="h-4 w-32" />
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-3 w-full" />
          ))}
        </div>
      </div>
      <TableSkeleton rows={6} columns={5} />
    </div>
  );
}
