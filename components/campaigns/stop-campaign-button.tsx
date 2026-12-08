"use client";

import { useTransition } from "react";
import { CircleStop, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Button } from "@/components/ui/button";
import { cancelCampaignAction } from "@/lib/campaigns/actions";
import { useAppRouter as useRouter } from "@/lib/use-app-router";

/** Stop an offer that is still going out: messages not sent yet are taken back. */
export function StopCampaignButton({ campaignId, waiting }: { campaignId: string; waiting: number }) {
  const router = useRouter();

  async function stop() {
    let result: Awaited<ReturnType<typeof cancelCampaignAction>>;
    try {
      result = await cancelCampaignAction({ id: campaignId });
    } catch {
      toast.error("Could not reach the server. Check your connection and try again.");
      return;
    }
    if (!result.ok) {
      toast.error(result.error);
      router.refresh();
      return;
    }
    const n = result.data.withdrawn;
    toast.success(`Stopped. ${n.toLocaleString("en-IN")} ${n === 1 ? "message" : "messages"} will not go out.`);
    router.refresh();
  }

  return (
    <ConfirmDialog
      trigger={
        <Button variant="outline">
          <CircleStop aria-hidden /> Stop sending
        </Button>
      }
      title="Stop this offer?"
      description={`The ${waiting === 1 ? "message" : `${waiting.toLocaleString("en-IN")} messages`} not sent yet will not go out. Messages already sent cannot be taken back. Stopped offers still count towards today's limit of 3.`}
      confirmLabel="Stop sending"
      destructive
      onConfirm={stop}
    />
  );
}

/** Reload the figures while messages are still going out. */
export function RefreshButton() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <Button variant="outline" disabled={pending} onClick={() => startTransition(() => router.refresh())}>
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : <RefreshCw aria-hidden />} Refresh
    </Button>
  );
}
