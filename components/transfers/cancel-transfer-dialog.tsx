"use client";

import { useState } from "react";
import { Ban } from "lucide-react";
import { Field } from "@/components/shared/field";
import { SubmitButton } from "@/components/shared/submit-button";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { cancelTransferAction } from "@/lib/transfers/actions";
import { cancelTransferSchema } from "@/lib/transfers/schema";
import { useAction } from "@/lib/use-action";
import { useAppRouter as useRouter } from "@/lib/use-app-router";

/** Cancel a transfer with a reason: the stock goes back to the outlet it came from. */
export function CancelTransferDialog({
  transferId,
  transferNo,
  fromName,
  toName,
  allowNegative,
}: {
  transferId: string;
  transferNo: number;
  fromName: string;
  toName: string;
  /** businesses.allow_negative_stock */
  allowNegative: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const { run, pending } = useAction();

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const parsed = cancelTransferSchema.safeParse({ id: transferId, reason });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Give a reason");
      return;
    }
    setError(null);
    run(() => cancelTransferAction(parsed.data), {
      success: `Transfer #${transferNo} cancelled. The stock is back at ${fromName}.`,
      onSuccess: () => {
        setOpen(false);
        router.refresh();
      },
      onError: (_message, fieldErrors) => setError(fieldErrors?.reason?.[0] ?? null),
    });
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !pending && setOpen(next)}>
      <DialogTrigger asChild>
        <Button variant="destructive">
          <Ban aria-hidden /> Cancel transfer
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Cancel transfer #{transferNo}?</DialogTitle>
          <DialogDescription>
            The items are taken back out of {toName} and put back at {fromName}. This cannot be undone.{" "}
            {allowNegative
              ? `If ${toName} has already used some of it, its stock can go below zero.`
              : `If ${toName} has already used some of it, the transfer cannot be cancelled.`}
          </DialogDescription>
        </DialogHeader>
        <form noValidate className="grid gap-4" onSubmit={submit}>
          <Field label="Reason" htmlFor="cancel-transfer-reason" required error={error} hint="For example: sent to the wrong outlet, entered twice">
            <Textarea
              id="cancel-transfer-reason"
              rows={2}
              maxLength={200}
              autoFocus
              value={reason}
              aria-invalid={!!error || undefined}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={pending}>
              Keep it
            </Button>
            <SubmitButton pending={pending} pendingText="Cancelling…" variant="destructive">
              Cancel transfer
            </SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
