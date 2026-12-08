import { Skeleton } from "@/components/ui/skeleton";

/** The guest's order page while it loads: header, status card with steps, dishes and bill. */
export default function Loading() {
  return (
    <main role="status" aria-live="polite" aria-busy="true" className="min-h-dvh flex-1 bg-canvas">
      <span className="sr-only">Loading your order</span>
      <div className="bg-background">
        <div className="h-1.5 bg-muted" />
        <div className="mx-auto flex w-full max-w-xl items-center gap-3 px-4 pt-4 pb-4">
          <Skeleton className="size-12 shrink-0 rounded-xl" />
          <div className="min-w-0 flex-1">
            <Skeleton className="h-5 w-40 max-w-full" />
            <Skeleton className="mt-2 h-4 w-24" />
          </div>
        </div>
      </div>
      <div className="mx-auto w-full max-w-xl space-y-4 px-4 pt-2">
        <div className="rounded-2xl border bg-card p-4">
          <div className="flex justify-between">
            <Skeleton className="h-7 w-24 rounded-full" />
            <Skeleton className="h-5 w-28" />
          </div>
          <Skeleton className="mt-4 h-8 w-64 max-w-full" />
          <Skeleton className="mt-2 h-4 w-48 max-w-full" />
          <div className="mt-5 grid grid-cols-5 gap-1">
            {Array.from({ length: 5 }, (_, i) => (
              <div key={i} className="flex flex-col items-center">
                <Skeleton className="size-7 rounded-full" />
                <Skeleton className="mt-1.5 h-3 w-12" />
              </div>
            ))}
          </div>
        </div>
        <div className="rounded-2xl border bg-card p-4">
          <Skeleton className="h-5 w-28" />
          {Array.from({ length: 3 }, (_, i) => (
            <div key={i} className="flex justify-between gap-3 py-3">
              <Skeleton className="h-5 w-48 max-w-full" />
              <Skeleton className="h-5 w-14" />
            </div>
          ))}
        </div>
        <div className="rounded-2xl border bg-card p-4">
          <Skeleton className="h-5 w-16" />
          <Skeleton className="mt-3 h-4 w-full" />
          <Skeleton className="mt-2 h-6 w-full" />
        </div>
      </div>
    </main>
  );
}
