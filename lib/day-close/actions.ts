"use server";

import { revalidatePath } from "next/cache";
import { ActionError, runAction, unwrap, type ActionResult } from "@/lib/actions";
import { formatINR } from "@/lib/money";
import { sendSoon } from "@/lib/notifications/actions";
import { closeDaySchema } from "./schema";

/** Friendly messages for the hints `close_day()` raises. */
const HINT_MESSAGES: Record<string, string> = {
  already_closed: "This day has already been closed, maybe from another phone or till. Its report is shown now.",
};

/**
 * "Close day & send report": stores the cash count with a snapshot of the day, then the night
 * report goes out by email and WhatsApp right after the response (the database queues it).
 */
export async function closeDayAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  return runAction(closeDaySchema, input, { perm: "day.close" }, async (data, ctx) => {
    if (!ctx.outlets.some((o) => o.id === data.outlet_id)) {
      throw new ActionError("You do not have access to this outlet.");
    }
    if (data.expected_cash !== null && data.expected_cash !== undefined) {
      const now = await ctx.supabase.rpc("day_close_summary", { p_outlet_id: data.outlet_id, p_date: data.date });
      if (!now.error) {
        const expected = Number((now.data as { cash?: { expected_paise?: unknown } } | null)?.cash?.expected_paise ?? 0);
        if (Number.isFinite(expected) && expected !== data.expected_cash) {
          revalidatePath("/app/day-close");
          throw new ActionError(
            `Cash came in or went out while you were counting: the drawer should now hold ${formatINR(expected)}. ` +
              "Check your count and close again.",
          );
        }
      }
    }
    const result = await ctx.supabase.rpc("close_day", {
      p_outlet_id: data.outlet_id,
      p_date: data.date,
      p_counted_cash_paise: data.counted_cash,
      p_note: data.note,
    });
    const friendly = result.error?.hint ? HINT_MESSAGES[result.error.hint] : undefined;
    if (friendly) {
      revalidatePath("/app/day-close");
      throw new ActionError(friendly);
    }
    const id = unwrap(result) as string;
    await sendSoon();
    revalidatePath("/app/day-close");
    return { id };
  });
}
