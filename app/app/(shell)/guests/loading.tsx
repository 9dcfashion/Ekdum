import { FiltersSkeleton, PageHeaderSkeleton, TableSkeleton } from "@/components/shared/skeletons";
import { Skeleton } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <div aria-busy="true" aria-label="Loading guests">
      <PageHeaderSkeleton actions={1} />
      <div className="-mx-4 mb-4 flex gap-2 overflow-hidden px-4 sm:mx-0 sm:px-0">
        {[28, 32, 24, 28, 36, 16].map((w, i) => (
          <Skeleton key={i} className="h-11 shrink-0 rounded-full" style={{ width: `${w * 4}px` }} />
        ))}
      </div>
      <Skeleton className="mb-4 h-24 w-full rounded-xl" />
      <FiltersSkeleton count={1} />
      <TableSkeleton rows={8} columns={6} />
    </div>
  );
}
