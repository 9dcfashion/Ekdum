"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";

/** How often an unattended screen (a TV, the kitchen tablet) tries to load again by itself. */
const RETRY_SECONDS = 20;

/**
 * Error fallback for the kitchen and pickup screens. Nobody may be standing at
 * the screen, so it keeps retrying on its own (a dropped connection is the
 * usual cause) and also offers a "Try again" button.
 */
export function ScreenError({ error, retry, screen }: { error: unknown; retry: () => void; screen: string }) {
  const [left, setLeft] = useState(RETRY_SECONDS);
  const digest = error instanceof Error ? (error as Error & { digest?: string }).digest : undefined;

  useEffect(() => {
    console.error(error);
  }, [error]);

  useEffect(() => {
    let remaining = RETRY_SECONDS;
    const timer = setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        remaining = RETRY_SECONDS;
        retry();
      }
      setLeft(remaining);
    }, 1000);
    return () => clearInterval(timer);
  }, [retry]);

  return (
    <div className="flex min-h-dvh items-center justify-center bg-navy px-4 py-10">
      <div role="alert" className="w-full max-w-md rounded-xl bg-white px-6 py-10 text-center text-navy">
        <AlertTriangle className="mx-auto size-9 text-orange-600" aria-hidden />
        <p className="mt-3 text-lg font-bold">The {screen} could not load</p>
        <p className="mt-1 text-sm text-muted-foreground">
          This is usually the internet connection. Trying again in <span className="tabular font-semibold">{left}</span> seconds.
          {digest ? (
            <>
              {" "}
              Code for support: <code className="text-xs">{digest}</code>
            </>
          ) : null}
        </p>
        <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-center">
          <Button size="lg" onClick={retry}>
            Try again now
          </Button>
          <Button asChild size="lg" variant="outline">
            <Link href="/app">Back to the app</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
