"use server";

import { revalidatePath } from "next/cache";
import { runAction, unwrap, type ActionResult } from "@/lib/actions";
import { retryReceiptSchema, sendReceiptSchema } from "./schema";
import { sendSoon as sendAfterResponse } from "./send-soon";

/**
 * For other modules' Server Actions, signed in or public (guest feedback, QR orders): send queued
 * messages right after the response, without making the user wait (`sendSoon()` after
 * `queueMessage()` or an RPC that queues jobs). No need to await it.
 *
 * Every export of a "use server" file is also an action endpoint. That is harmless here: the worker
 * only sends jobs that are already due (pg_cron would send them within a minute anyway), takes no
 * input and returns nothing, so calling it is no more than one claim query.
 */
export async function sendSoon(): Promise<void> {
  sendAfterResponse();
}

/**
 * "Send by email" / "Send on WhatsApp" on the bill page.
 * The database function re-checks access to the bill, and for WhatsApp only
 * ever uses the customer's own number and their recorded opt-in.
 */
export async function sendInvoiceReceiptAction(input: unknown): Promise<ActionResult<{ jobId: string | null }>> {
  return runAction(sendReceiptSchema, input, { perm: ["sales.view_all", "sales.view_own"] }, async (data, ctx) => {
    const jobId = unwrap(
      await ctx.supabase.rpc("send_invoice_notification", {
        p_invoice_id: data.invoiceId,
        p_channel: data.channel,
        p_recipient: data.channel === "email" ? data.email : null,
      }),
    ) as string | null;
    sendAfterResponse();
    revalidatePath(`/app/sales/${data.invoiceId}`);
    return { jobId };
  });
}

/** "Resend" on a failed or stuck message. */
export async function retryInvoiceReceiptAction(input: unknown): Promise<ActionResult<{ jobId: string }>> {
  return runAction(retryReceiptSchema, input, { perm: ["sales.view_all", "sales.create"] }, async (data, ctx) => {
    unwrap(await ctx.supabase.rpc("retry_notification_job", { p_job_id: data.jobId }));
    sendAfterResponse();
    revalidatePath(`/app/sales/${data.invoiceId}`);
    return { jobId: data.jobId };
  });
}
