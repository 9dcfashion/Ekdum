import { FiltersSkeleton, TableSkeleton } from "@/components/shared/skeletons";
import { Skeleton } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <div aria-busy="true" aria-label="Loading sales">
      <div className="mb-5 flex items-start justify-between gap-3">
        <div className="grid gap-2">
          <Skeleton className="h-7 w-28" />
          <Skeleton className="h-4 w-56" />
        </div>
        <Skeleton className="h-8 w-24" />
      </div>
      <Skeleton className="mb-4 h-9 w-48" />
      <FiltersSkeleton count={2} />
      <TableSkeleton rows={8} columns={8} />
    </div>
  );
}
