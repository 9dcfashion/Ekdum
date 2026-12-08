"use client";

import { useState, useTransition } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { unsubscribeAction } from "@/lib/campaigns/public-actions";

/**
 * The guest's "Stop offers" button on /u/{token}. Nothing changes until they
 * tap it (link previews and scanners only open the page).
 */
export function OptOutForm({ token, businessName }: { token: string; businessName: string }) {
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function stop() {
    setError(null);
    startTransition(async () => {
      try {
        const result = await unsubscribeAction({ token });
        if (result.ok) setDone(result.data.businessName);
        else setError(result.error);
      } catch {
        setError("Could not reach the server. Check your connection and try again.");
      }
    });
  }

  if (done) return <OptOutDone businessName={done} />;

  return (
    <div className="mt-6 grid gap-3">
      <Button variant="brand" className="h-12 w-full text-base" onClick={stop} disabled={pending} aria-busy={pending}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
        Stop offers from {businessName}
      </Button>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function OptOutDone({ businessName }: { businessName: string }) {
  return (
    <div role="status" className="mt-6 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-left text-emerald-900">
      <p className="flex items-center gap-2 font-semibold">
        <CheckCircle2 className="size-5 shrink-0" aria-hidden /> Done. You won&apos;t get offers any more.
      </p>
      <p className="mt-1 text-sm">
        {businessName} will not send you offers. Bills on WhatsApp are not affected. To get offers again, just ask at the counter.
      </p>
    </div>
  );
}
