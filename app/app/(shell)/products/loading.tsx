import { FiltersSkeleton, TableSkeleton } from "@/components/shared/skeletons";
import { Skeleton } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <div aria-busy="true" aria-label="Loading products">
      <Skeleton className="mb-2 h-7 w-40" />
      <Skeleton className="mb-5 h-4 w-72" />
      <FiltersSkeleton count={2} />
      <TableSkeleton rows={8} columns={8} />
    </div>
  );
}
