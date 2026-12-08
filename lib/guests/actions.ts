"use server";

import { revalidatePath } from "next/cache";
import { ActionError, describeDbError, runAction } from "@/lib/actions";
import { guestConsentSchema, guestDetailsSchema } from "./schema";
import type { GuestConsentState } from "./types";

/**
 * Guest profile edits. Both write the customers row with the signed-in user's
 * client, so RLS (customers.manage) applies on top of the permission check.
 * The opt-in timestamps are stamped by database triggers.
 */

function refresh(customerId: string) {
  revalidatePath("/app/guests");
  revalidatePath(`/app/guests/${customerId}`);
  revalidatePath(`/app/customers/${customerId}`);
}

/** Birthday, anniversary and the note (allergies, likes). */
export async function saveGuestDetailsAction(input: unknown) {
  return runAction(guestDetailsSchema, input, { perm: "customers.manage" }, async (data, ctx) => {
    const { data: row, error } = await ctx.supabase
      .from("customers")
      .update({ birthday: data.birthday, anniversary: data.anniversary, notes: data.notes })
      .eq("id", data.customer_id)
      .eq("business_id", ctx.business.id)
      .select("id")
      .maybeSingle();
    if (error) throw new ActionError(describeDbError(error));
    if (!row) throw new ActionError("Guest not found");
    refresh(data.customer_id);
    return { id: data.customer_id };
  });
}

/** "Bills on WhatsApp" (whatsapp_opt_in) or "Offers on WhatsApp" (marketing_opt_in), on or off. */
export async function setGuestConsentAction(input: unknown) {
  return runAction(guestConsentSchema, input, { perm: "customers.manage" }, async (data, ctx) => {
    if (data.on) {
      const { data: guest, error } = await ctx.supabase
        .from("customers")
        .select("phone")
        .eq("id", data.customer_id)
        .eq("business_id", ctx.business.id)
        .maybeSingle();
      if (error) throw new ActionError(describeDbError(error));
      if (!guest) throw new ActionError("Guest not found");
      if (!(guest as { phone: string | null }).phone) {
        throw new ActionError("Add the guest's mobile number first. WhatsApp messages need one.");
      }
    }

    const column = data.consent === "whatsapp" ? "whatsapp_opt_in" : "marketing_opt_in";
    const { data: row, error } = await ctx.supabase
      .from("customers")
      .update({ [column]: data.on })
      .eq("id", data.customer_id)
      .eq("business_id", ctx.business.id)
      .select("whatsapp_opt_in, whatsapp_opt_in_at, marketing_opt_in, marketing_opt_in_at")
      .maybeSingle();
    if (error) throw new ActionError(describeDbError(error));
    if (!row) throw new ActionError("Guest not found");
    refresh(data.customer_id);
    return row as GuestConsentState;
  });
}
