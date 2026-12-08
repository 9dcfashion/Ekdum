import "server-only";
import { cache } from "react";
import { rateLimitByIp } from "@/lib/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";
import { isOrderToken } from "./schema";
import type { PublicOrderPage } from "./types";
import { parsePublicOrder } from "./view";

/**
 * Loads the guest's order page (`/o/{token}`) with the service-role client through
 * `public_order_status`, which returns only what the guest may see.
 */

/**
 * Page views per IP per minute. The page refreshes itself every 8 seconds, and a whole
 * café of guests can share one Wi-Fi address, so this is generous; the query is small.
 */
export const ORDER_STATUS_RATE_LIMIT = { bucket: "order:status", limit: 240, windowSeconds: 60 } as const;

/**
 * Everything `/o/{token}` needs, once per request (React's `cache` shares it between
 * `generateMetadata` and the page). Junk tokens are rejected before the rate limiter, and the
 * rate limiter runs before the query.
 */
export const loadPublicOrderPage = cache(async (token: string): Promise<PublicOrderPage> => {
  if (!isOrderToken(token)) return { status: "not_found" };
  const allowed = await rateLimitByIp(ORDER_STATUS_RATE_LIMIT.bucket, ORDER_STATUS_RATE_LIMIT.limit, ORDER_STATUS_RATE_LIMIT.windowSeconds);
  if (!allowed) return { status: "rate_limited" };
  const { data, error } = await createAdminClient().rpc("public_order_status", { p_token: token });
  if (error) {
    console.error("[public-order] status failed:", error.code ?? "", error.message);
    throw new Error("Could not load your order. Please try again.");
  }
  const order = parsePublicOrder(token, data);
  return order ? { status: "ok", order } : { status: "not_found" };
});
