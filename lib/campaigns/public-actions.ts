"use server";

import type { ActionResult } from "@/lib/actions";
import { rateLimitByIp } from "@/lib/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";
import { unsubscribeSchema } from "./schema";

/**
 * PUBLIC action: a guest taps "Stop offers" on /u/{token}. No session (runAction
 * needs one), so it validates the token's shape, rate-limits by IP and calls
 * the service-role-only RPC, which finds the guest by the token itself and is
 * safe to call twice. Only offers stop: bills and order updates on WhatsApp
 * are not affected.
 */
export async function unsubscribeAction(input: unknown): Promise<ActionResult<{ businessName: string }>> {
  const parsed = unsubscribeSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "This link is not valid." };
  if (!(await rateLimitByIp("unsubscribe:public", 10, 60))) {
    return { ok: false, error: "Too many tries. Please wait a minute and try again." };
  }

  try {
    const { data, error } = await createAdminClient().rpc("unsubscribe_marketing", { p_token: parsed.data.token });
    if (error) {
      if (error.hint === "not_found") return { ok: false, error: "This link is not valid any more." };
      console.error("[campaigns] opt-out failed:", error.code ?? "", error.message);
      return { ok: false, error: "Could not stop offers just now. Please try again." };
    }
    const name = (data as { business_name?: unknown } | null)?.business_name;
    return { ok: true, data: { businessName: typeof name === "string" && name ? name : "this business" } };
  } catch (error) {
    console.error("[campaigns] opt-out failed:", error instanceof Error ? error.message : "unknown error");
    return { ok: false, error: "Could not stop offers just now. Please try again." };
  }
}
