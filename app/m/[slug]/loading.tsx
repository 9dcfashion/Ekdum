import { Skeleton } from "@/components/ui/skeleton";

/** The public menu while it loads: header, the sticky search and tabs bar, then a few dish cards. */
export default function Loading() {
  return (
    <main role="status" aria-live="polite" aria-busy="true" className="min-h-dvh flex-1 bg-canvas">
      <span className="sr-only">Loading the menu</span>
      <div className="bg-background">
        <div className="h-1.5 bg-muted" />
        <div className="mx-auto flex w-full max-w-4xl items-center gap-3 px-4 pt-5 pb-4">
          <Skeleton className="size-14 shrink-0 rounded-xl" />
          <div className="min-w-0 flex-1">
            <Skeleton className="h-6 w-48 max-w-full" />
            <Skeleton className="mt-2 h-4 w-32 max-w-full" />
          </div>
        </div>
      </div>
      <div className="border-b bg-background">
        <div className="mx-auto w-full max-w-4xl px-4 pt-2.5 pb-2">
          <div className="flex gap-2">
            <Skeleton className="h-11 flex-1 rounded-xl" />
            <Skeleton className="h-11 w-28 rounded-xl" />
          </div>
          <div className="mt-2 flex gap-1.5 overflow-hidden">
            {[20, 24, 16, 28, 20].map((w, i) => (
              <Skeleton key={i} className="h-11 shrink-0 rounded-full" style={{ width: `${w * 4}px` }} />
            ))}
          </div>
        </div>
      </div>
      <div className="mx-auto w-full max-w-4xl px-4 pt-6">
        <Skeleton className="h-6 w-32" />
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="flex gap-3 rounded-2xl border bg-card p-3.5 sm:p-4">
              <div className="min-w-0 flex-1">
                <Skeleton className="h-5 w-40 max-w-full" />
                <Skeleton className="mt-2 h-4 w-16" />
                <Skeleton className="mt-3 h-3.5 w-full" />
                <Skeleton className="mt-1.5 h-3.5 w-3/4" />
              </div>
              <Skeleton className="size-24 shrink-0 rounded-xl sm:size-28" />
            </div>
          ))}
        </div>
      </div>
    </main>
  );
}
