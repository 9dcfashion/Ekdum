"use server";

import { after } from "next/server";
import type { ActionResult } from "@/lib/actions";
import { processDueNotifications } from "@/lib/notifications/process";
import { sendSoon } from "@/lib/notifications/send-soon";
import { rateLimitByIp } from "@/lib/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";
import { alertRunDelay, feedbackSubmitSchema } from "./rules";
import type { FeedbackSubmitResult } from "./types";

/** Friendly words for the hints submit_invoice_feedback raises. */
const HINT_MESSAGES: Record<string, string> = {
  not_found: "This bill is not available any more.",
  feedback_closed: "Ratings are closed for this bill.",
  feedback_locked: "Your rating can be changed only within 24 hours.",
  rating_invalid: "Choose 1 to 5 stars.",
  comment_too_long: "Please keep the note under 500 characters.",
};

/** Hints after which the guest cannot rate this bill any more. */
const CLOSED_HINTS = new Set(["not_found", "feedback_closed", "feedback_locked"]);

/**
 * Sends the low-rating alert when it is due. Due now (the guest wrote a note): right after the
 * response. Still waiting for the note (2 minutes): a timer on this server, so the alert does not
 * depend on pg_cron. If the server restarts in between, pg_cron or the next send picks it up.
 */
function sendAlertWhenDue(dueAt: string | null): void {
  const delay = alertRunDelay(dueAt);
  if (delay === null) return;
  if (delay === 0) {
    sendSoon();
    return;
  }
  after(async () => {
    await new Promise((resolve) => setTimeout(resolve, delay));
    try {
      await processDueNotifications();
    } catch (error) {
      console.error("[feedback] could not send the alert:", error instanceof Error ? error.message : "unknown error");
    }
  });
}

/**
 * PUBLIC action: a guest rates their bill on /i/{token}. No session (runAction needs one), so it
 * validates, rate-limits by IP and calls the service-role-only RPC, which finds the bill by its
 * token itself. A low rating queues the manager's alert; the outbox runs when the alert is due.
 */
export async function submitBillFeedbackAction(input: unknown): Promise<ActionResult<FeedbackSubmitResult>> {
  const parsed = feedbackSubmitSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Please choose 1 to 5 stars." };
  if (!(await rateLimitByIp("feedback:public", 10, 60))) {
    return { ok: false, error: "Too many tries. Please wait a minute and try again." };
  }

  try {
    const { data, error } = await createAdminClient().rpc("submit_invoice_feedback", {
      p_token: parsed.data.token,
      p_rating: parsed.data.rating,
      p_comment: parsed.data.comment,
    });
    if (error) {
      const known = error.hint ? HINT_MESSAGES[error.hint] : undefined;
      if (!known) console.error("[feedback] submit failed:", error.code ?? "", error.message);
      // `closed` tells the rating box to stop taking input.
      const closed = error.hint && CLOSED_HINTS.has(error.hint) ? { closed: [error.hint] } : undefined;
      return { ok: false, error: known ?? "Could not save your rating. Please try again.", fieldErrors: closed };
    }

    const r = data as {
      google_review_url: string | null;
      rating: number;
      comment: string | null;
      editable_until: string;
      low: boolean;
      alert_due_at: string | null;
    };
    sendAlertWhenDue(r.alert_due_at);
    return {
      ok: true,
      data: {
        rating: r.rating,
        comment: r.comment,
        editableUntil: r.editable_until,
        googleReviewUrl: r.google_review_url?.startsWith("https://") ? r.google_review_url : null,
        low: r.low,
      },
    };
  } catch (error) {
    console.error("[feedback] submit failed:", error instanceof Error ? error.message : "unknown error");
    return { ok: false, error: "Could not save your rating. Please try again." };
  }
}
