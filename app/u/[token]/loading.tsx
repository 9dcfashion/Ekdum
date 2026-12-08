import { Skeleton } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <main aria-busy="true" aria-label="Loading" className="flex min-h-screen flex-1 flex-col bg-canvas">
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-12">
        <div className="grid justify-items-center gap-3 rounded-2xl border bg-card p-6 shadow-sm">
          <Skeleton className="size-10 rounded-full" />
          <Skeleton className="h-6 w-56" />
          <Skeleton className="h-4 w-64" />
          <Skeleton className="h-4 w-48" />
          <Skeleton className="mt-3 h-12 w-full" />
        </div>
      </div>
    </main>
  );
}
