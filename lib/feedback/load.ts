import "server-only";
import type { AdminClient } from "@/lib/supabase/admin";
import { feedbackWindow } from "./rules";
import type { BillFeedbackState } from "./types";

/**
 * The "How was it?" box of a public bill (/i/{token}), loaded with the service-role client after
 * the page has resolved the token. Explicit columns only: nothing internal reaches the guest.
 *
 * Returns null when the box must not show: a cancelled or revoked bill, or a shop (not restaurant)
 * outlet. Never throws: the bill itself matters more than the rating box.
 */
export async function loadBillFeedback(admin: AdminClient, invoiceId: string): Promise<BillFeedbackState | null> {
  try {
    const { data: invoice, error } = await admin
      .from("sales_invoices")
      .select("id, outlet_id, status, public_token_revoked_at, created_at")
      .eq("id", invoiceId)
      .maybeSingle();
    if (error || !invoice || invoice.status !== "posted" || invoice.public_token_revoked_at) return null;

    const [outletResult, feedbackResult] = await Promise.all([
      admin.from("outlets").select("id, kind, google_review_url").eq("id", invoice.outlet_id).maybeSingle(),
      admin.from("guest_feedback").select("rating, comment, created_at").eq("invoice_id", invoice.id).maybeSingle(),
    ]);
    const outlet = outletResult.data as { kind: string; google_review_url: string | null } | null;
    if (outletResult.error || !outlet || outlet.kind !== "restaurant") return null;
    if (feedbackResult.error) return null;

    const saved = feedbackResult.data as { rating: number; comment: string | null; created_at: string } | null;
    const window = feedbackWindow({ invoiceCreatedAt: invoice.created_at as string, feedbackCreatedAt: saved?.created_at ?? null });
    const url = outlet.google_review_url?.trim() ?? "";
    return {
      googleReviewUrl: url.startsWith("https://") ? url : null,
      canRate: window.canRate,
      feedback: saved ? { rating: saved.rating, comment: saved.comment, editableUntil: window.editableUntil } : null,
    };
  } catch (error) {
    console.error("[feedback] could not load the rating box:", error instanceof Error ? error.message : "unknown error");
    return null;
  }
}
