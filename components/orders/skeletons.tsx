import { Skeleton } from "@/components/ui/skeleton";

/** Same regions as the orders board, so nothing jumps when it arrives. */
export function BoardSkeleton() {
  return (
    <div className="mx-auto w-full max-w-7xl p-3 sm:p-4" aria-busy="true" aria-label="Loading orders">
      <div className="grid grid-cols-2 gap-2 sm:flex">
        <Skeleton className="h-14 rounded-xl sm:w-56" />
        <Skeleton className="h-14 rounded-xl sm:w-56" />
      </div>
      <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <section>
          <Skeleton className="mb-3 h-5 w-32" />
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
            {Array.from({ length: 8 }, (_, i) => (
              <Skeleton key={i} className="h-28 rounded-xl" />
            ))}
          </div>
        </section>
        <section>
          <Skeleton className="mb-3 h-5 w-40" />
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1">
            {Array.from({ length: 3 }, (_, i) => (
              <Skeleton key={i} className="h-36 rounded-xl" />
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

/** Same regions as the order screen: header, menu picker | order panel (phone: picker + bottom bar). */
export function OrderScreenSkeleton() {
  return (
    <div className="flex h-full flex-col" aria-busy="true" aria-label="Loading the order">
      <div className="flex h-14 shrink-0 items-center gap-2 border-b bg-background px-2 sm:px-3">
        <Skeleton className="size-10 rounded-lg" />
        <Skeleton className="h-6 w-40" />
        <Skeleton className="ml-auto h-10 w-24 rounded-lg" />
      </div>
      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col gap-2 p-2 sm:p-3">
          <Skeleton className="h-11 w-full rounded-xl" />
          <div className="flex gap-2">
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} className="h-9 w-24 rounded-full" />
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
            {Array.from({ length: 12 }, (_, i) => (
              <Skeleton key={i} className="h-24 rounded-xl" />
            ))}
          </div>
        </div>
        <div className="hidden w-[340px] shrink-0 flex-col gap-3 border-l bg-background p-3 md:flex lg:w-[400px]">
          <Skeleton className="h-6 w-28" />
          <Skeleton className="h-16 w-full rounded-xl" />
          <Skeleton className="h-16 w-full rounded-xl" />
          <Skeleton className="mt-auto h-24 w-full rounded-xl" />
          <Skeleton className="h-12 w-full rounded-xl" />
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2 border-t bg-background px-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] md:hidden">
        <Skeleton className="h-12 flex-1 rounded-xl" />
        <Skeleton className="h-12 w-28 rounded-xl" />
      </div>
    </div>
  );
}

/** The new order form. */
export function NewOrderSkeleton() {
  return (
    <div className="mx-auto w-full max-w-xl p-3 sm:p-4" aria-busy="true" aria-label="Loading">
      <Skeleton className="mb-4 h-7 w-40" />
      <div className="grid gap-4 rounded-2xl border bg-card p-4">
        <div className="grid grid-cols-3 gap-2">
          <Skeleton className="h-14 rounded-xl" />
          <Skeleton className="h-14 rounded-xl" />
          <Skeleton className="h-14 rounded-xl" />
        </div>
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="grid gap-1.5">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-11 w-full rounded-lg" />
          </div>
        ))}
        <Skeleton className="h-12 w-full rounded-xl" />
      </div>
    </div>
  );
}
