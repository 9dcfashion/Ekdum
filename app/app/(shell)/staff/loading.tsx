import { FiltersSkeleton, TableSkeleton } from "@/components/shared/skeletons";
import { Skeleton } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <div aria-busy="true" aria-label="Loading staff">
      <Skeleton className="mb-2 h-7 w-32" />
      <Skeleton className="mb-6 h-4 w-80 max-w-full" />
      <FiltersSkeleton count={1} />
      <TableSkeleton rows={5} columns={6} />
    </div>
  );
}
