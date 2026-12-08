"use client";

import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function OrdersError({ error, retry }: { error: unknown; retry: () => void }) {
  const digest = error instanceof Error ? (error as Error & { digest?: string }).digest : undefined;
  return (
    <div className="flex min-h-full items-center justify-center p-4">
      <div className="flex w-full max-w-md flex-col items-center rounded-2xl border border-dashed bg-card px-6 py-10 text-center">
        <AlertTriangle className="size-8 text-destructive" aria-hidden />
        <p className="mt-3 font-medium">Could not load this screen</p>
        <p className="mt-1 max-w-sm text-sm text-muted-foreground">
          Your orders are safe. Check the internet connection and try again.
          {digest ? (
            <>
              {" "}
              If it keeps happening, share this code with support: <code className="text-xs">{digest}</code>
            </>
          ) : null}
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <Button size="lg" onClick={() => retry()}>
            Try again
          </Button>
          <Button asChild size="lg" variant="outline">
            <Link href="/app/orders">Orders board</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
