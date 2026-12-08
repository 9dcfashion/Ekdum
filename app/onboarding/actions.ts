"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ActionError, describeDbError, fail, ok, runAction, unwrap, type ActionResult } from "@/lib/actions";
import { BUSINESS_COOKIE, OUTLET_COOKIE, loadContext, type AppContext } from "@/lib/auth/context";
import { financialYear } from "@/lib/dates";
import { createInvitation } from "@/lib/staff/invites";
import { bulkTableNames, nameKey } from "@/lib/tables/names";
import type { BusinessType, Outlet } from "@/lib/types/db";
import { emailRequired, optionalText, uuid } from "@/lib/validation/common";
import {
  brandingSchema,
  businessDetailsSchema,
  firstOutletKind,
  firstOutletSchema,
  invoiceSettingsSchema,
  paymentDetailsSchema,
  quickProductSchema,
  SIGNUP_TYPE_COOKIE,
  TOTAL_STEPS,
} from "@/lib/validation/onboarding";

const ONBOARDING = { perm: "settings.manage", allowDuringOnboarding: true } as const;

type Db = AppContext["supabase"];

/** Move the saved wizard position forward (never backwards) so the user can resume later. */
async function advance(ctx: AppContext, completedStep: number) {
  const next = Math.min(TOTAL_STEPS, Math.max(ctx.business.onboarding_step, completedStep + 1));
  if (next !== ctx.business.onboarding_step) {
    unwrap(await ctx.supabase.from("businesses").update({ onboarding_step: next }).eq("id", ctx.business.id));
  }
  revalidatePath("/onboarding");
}

/** Step 1. Creates the business on first save, updates it afterwards. */
export async function saveBusinessDetailsAction(
  input: unknown,
  createNew: boolean,
): Promise<ActionResult<{ warning: string | null }>> {
  const ctx = await loadContext();
  if (!ctx) return fail("Your session has expired. Please sign in again.");
  const parsed = businessDetailsSchema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) (fieldErrors[issue.path.join(".") || "_form"] ??= []).push(issue.message);
    return fail(parsed.error.issues[0]?.message ?? "Please check the form", fieldErrors);
  }
  const data = parsed.data;

  const editingExisting = !createNew && ctx.business && !ctx.business.onboarding_completed_at;
  if (editingExisting) {
    if (!ctx.can("settings.manage")) return fail("You don't have permission to do this");
    const business = ctx.business!;
    const { error } = await ctx.supabase
      .from("businesses")
      .update({ ...data, onboarding_step: Math.max(business.onboarding_step, 2) })
      .eq("id", business.id);
    if (error) return fail(describeDbError(error));
    if (data.business_type && data.business_type !== business.business_type && ctx.outlets[0]) {
      const aligned = await alignFirstOutlet(ctx.supabase, business.id, ctx.user.id, ctx.outlets[0], data.business_type, ctx.can("menu.manage"));
      if (!aligned) {
        revalidatePath("/onboarding");
        return ok({ warning: "Saved, but your outlet could not be changed to match. Check it in the Outlet step." });
      }
    }
  } else {
    // create_business reads only the details it knows; the FSSAI number is saved right after.
    const { fssai_number, ...details } = data;
    const { data: businessId, error } = await ctx.supabase.rpc("create_business", { p: details });
    if (error) return fail(describeDbError(error));
    const cookieStore = await cookies();
    cookieStore.set(BUSINESS_COOKIE, businessId as string, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
    });
    cookieStore.delete(OUTLET_COOKIE);
    cookieStore.delete(SIGNUP_TYPE_COOKIE);
    if (fssai_number) {
      const { error: fssaiError } = await ctx.supabase.from("businesses").update({ fssai_number }).eq("id", businessId as string);
      if (fssaiError) {
        // The business exists now, so failing the step would make a second one on retry. Say what is missing.
        revalidatePath("/onboarding");
        return ok({ warning: "Your business is saved, but the FSSAI number was not. Add it later under Settings → Business profile." });
      }
    }
  }
  revalidatePath("/onboarding");
  return ok({ warning: null });
}

/**
 * Changing what the business runs before setup is finished also changes the first
 * outlet (a shop bills, a café takes orders). Nothing has been sold yet, so this is
 * safe. "Both" keeps the outlet as it is. False when the outlet could not be changed.
 */
async function alignFirstOutlet(
  supabase: Db,
  businessId: string,
  userId: string,
  outlet: Outlet,
  type: BusinessType,
  canManageMenu: boolean,
): Promise<boolean> {
  const kind = type === "both" ? outlet.kind : firstOutletKind(type, null);
  if (kind === outlet.kind) return true;
  const { error } = await supabase.from("outlets").update({ kind }).eq("id", outlet.id).eq("business_id", businessId);
  if (error) return false;
  if (kind === "restaurant" && canManageMenu) await ensureKitchenStation(supabase, businessId, userId);
  return true;
}

/** A restaurant needs somewhere to send kitchen tickets: add "Kitchen" when the business has no station yet. */
async function ensureKitchenStation(supabase: Db, businessId: string, userId: string): Promise<boolean> {
  const { count, error } = await supabase
    .from("kitchen_stations")
    .select("id", { count: "exact", head: true })
    .eq("business_id", businessId);
  if (error) return false;
  if ((count ?? 0) > 0) return true;
  const { error: insertError } = await supabase
    .from("kitchen_stations")
    .insert({ business_id: businessId, name: "Kitchen", sort_order: 10, created_by: userId });
  // 23505: a second tab or a double tap added "Kitchen" a moment ago, which is what we wanted.
  return !insertError || insertError.code === "23505";
}

/**
 * Tables T1 … Tn for table service. Names that already exist are kept; nothing is removed.
 * A save running at the same time can add a table first (unique name): read again once and retry.
 */
async function ensureStarterTables(ctx: AppContext, outletId: string, count: number, retry = true): Promise<boolean> {
  const { data, error } = await ctx.supabase
    .from("dining_tables")
    .select("name")
    .eq("business_id", ctx.business.id)
    .eq("outlet_id", outletId)
    .limit(2000);
  if (error) return false;
  const taken = new Set(((data ?? []) as Array<{ name: string }>).map((t) => nameKey(t.name)));
  const rows = bulkTableNames("T", 1, count)
    .map((name, i) => ({ name, sort_order: (i + 1) * 10 }))
    .filter((t) => !taken.has(nameKey(t.name)))
    .map((t) => ({ ...t, business_id: ctx.business.id, outlet_id: outletId, seats: 4, created_by: ctx.user.id }));
  if (rows.length === 0) return true;
  const { error: insertError } = await ctx.supabase.from("dining_tables").insert(rows);
  if (insertError?.code === "23505" && retry) return ensureStarterTables(ctx, outletId, count, false);
  return !insertError;
}

/** Step 2. */
export async function saveBrandingAction(input: unknown) {
  return runAction(brandingSchema, input, ONBOARDING, async (data, ctx) => {
    if (data.logo_path && !data.logo_path.startsWith(`${ctx.business.id}/`)) {
      throw new ActionError("That logo does not belong to this business");
    }
    unwrap(await ctx.supabase.from("businesses").update(data).eq("id", ctx.business.id));
    await advance(ctx, 2);
  });
}

/** Step 3. */
export async function savePaymentDetailsAction(input: unknown) {
  return runAction(paymentDetailsSchema, input, ONBOARDING, async (data, ctx) => {
    unwrap(await ctx.supabase.from("businesses").update(data).eq("id", ctx.business.id));
    await advance(ctx, 3);
  });
}

/**
 * Step 4. Creates the first outlet, or updates it when the user comes back to this step.
 * A café outlet also gets how it serves, a "Kitchen" station and, for table
 * service, tables T1 … Tn. Those extras never block the step: a warning says what
 * to finish later.
 */
export async function saveFirstOutletAction(input: unknown) {
  return runAction(firstOutletSchema, input, ONBOARDING, async (data, ctx) => {
    const { kind: chosenKind, service_mode, table_count, ...details } = data;
    if (ctx.business.gst_scheme === "unregistered" && details.gstin) {
      throw new ActionError("An unregistered business cannot have an outlet GSTIN");
    }
    const kind = firstOutletKind(ctx.business.business_type, chosenKind);
    const row = { ...details, kind, ...(kind === "restaurant" ? { service_mode } : {}) };

    const existing = ctx.outlets[0];
    let outletId: string;
    if (existing) {
      unwrap(await ctx.supabase.from("outlets").update(row).eq("id", existing.id));
      outletId = existing.id;
    } else {
      const created = unwrap(
        await ctx.supabase
          .from("outlets")
          .insert({ ...row, business_id: ctx.business.id, created_by: ctx.user.id })
          .select("id")
          .single(),
      ) as { id: string };
      outletId = created.id;
    }

    const notes: string[] = [];
    if (kind === "restaurant") {
      if (!(await ensureKitchenStation(ctx.supabase, ctx.business.id, ctx.user.id))) {
        notes.push("The kitchen station could not be added: add it after setup under Menu → Kitchen stations.");
      }
      if (table_count && !(await ensureStarterTables(ctx, outletId, table_count))) {
        notes.push("Your tables could not be added: add them after setup under Tables & QR.");
      }
    }
    await advance(ctx, 4);
    return { warning: notes.length ? `Your outlet is saved. ${notes.join(" ")}` : null };
  });
}

function creditNotePrefix(invoicePrefix: string): string {
  return invoicePrefix.length <= 2 ? `${invoicePrefix}CN` : `C${invoicePrefix}`.slice(0, 4);
}

/** Step 5. Number series for the first outlet + print and round-off preferences. */
export async function saveInvoiceSettingsAction(input: unknown) {
  return runAction(invoiceSettingsSchema, input, ONBOARDING, async (data, ctx) => {
    const outlet = ctx.outlets[0];
    if (!outlet) throw new ActionError("Add your outlet first");
    const fy = financialYear();

    const { data: seriesRows } = await ctx.supabase
      .from("invoice_series")
      .select("id, document_type, prefix, next_number")
      .eq("outlet_id", outlet.id)
      .is("pos_device_id", null)
      .eq("financial_year", fy);
    const invoiceSeries = seriesRows?.find((s) => s.document_type === "invoice");
    const creditSeries = seriesRows?.find((s) => s.document_type === "credit_note");

    if (!invoiceSeries) {
      unwrap(
        await ctx.supabase.from("invoice_series").insert({
          business_id: ctx.business.id,
          outlet_id: outlet.id,
          document_type: "invoice",
          prefix: data.prefix,
          financial_year: fy,
          next_number: data.start_number,
          created_by: ctx.user.id,
        }),
      );
    } else if (Number(invoiceSeries.next_number) === 1 || invoiceSeries.prefix === data.prefix) {
      // Still unused (or only the starting number is changing upwards): safe to edit.
      unwrap(
        await ctx.supabase
          .from("invoice_series")
          .update({ prefix: data.prefix, next_number: Math.max(Number(invoiceSeries.next_number), data.start_number) })
          .eq("id", invoiceSeries.id),
      );
    } else {
      throw new ActionError("This series has already issued bills. Change series from Settings → Invoice series.");
    }

    if (!creditSeries) {
      unwrap(
        await ctx.supabase.from("invoice_series").insert({
          business_id: ctx.business.id,
          outlet_id: outlet.id,
          document_type: "credit_note",
          prefix: creditNotePrefix(data.prefix),
          financial_year: fy,
          created_by: ctx.user.id,
        }),
      );
    } else if (Number(creditSeries.next_number) === 1) {
      unwrap(await ctx.supabase.from("invoice_series").update({ prefix: creditNotePrefix(data.prefix) }).eq("id", creditSeries.id));
    }

    unwrap(
      await ctx.supabase
        .from("businesses")
        .update({
          default_print_format: data.default_print_format,
          round_off_enabled: data.round_off_enabled,
          invoice_terms: data.invoice_terms,
          invoice_footer: data.invoice_footer,
          signatory_label: data.signatory_label,
        })
        .eq("id", ctx.business.id),
    );
    await advance(ctx, 5);
  });
}

const inviteSchema = z.object({
  email: emailRequired,
  full_name: optionalText(100),
  role_id: uuid,
});

/** Step 6 (optional). */
export async function inviteStaffDuringOnboardingAction(input: unknown) {
  return runAction(inviteSchema, input, { perm: "staff.manage", allowDuringOnboarding: true }, async (data, ctx) => {
    if (data.email === ctx.user.email.toLowerCase()) throw new ActionError("That is your own email address");
    const result = await createInvitation(ctx, { ...data, all_outlets: true, outlet_ids: [] });
    revalidatePath("/onboarding");
    return { acceptUrl: result.acceptUrl, emailed: result.emailed, email: data.email };
  });
}

export async function skipStepAction(step: number) {
  return runAction(z.number().int().min(1).max(TOTAL_STEPS), step, ONBOARDING, async (completed, ctx) => {
    await advance(ctx, completed);
  });
}

/** Step 7 (optional). A quick way to get the first few products in. */
export async function quickAddProductAction(input: unknown) {
  return runAction(
    quickProductSchema,
    input,
    { perm: "products.manage", allowDuringOnboarding: true },
    async (data, ctx) => {
      const product = unwrap(
        await ctx.supabase
          .from("products")
          .insert({
            business_id: ctx.business.id,
            name: data.name,
            sale_price_paise: data.sale_price,
            price_includes_tax: data.price_includes_tax,
            gst_rate: ctx.business.gst_scheme === "regular" ? data.gst_rate : 0,
            unit_code: data.unit_code,
            hsn_code: data.hsn_code,
            created_by: ctx.user.id,
          })
          .select("id, name")
          .single(),
      ) as { id: string; name: string };

      if (data.opening_stock && Number(data.opening_stock) > 0 && ctx.outlets[0]) {
        unwrap(
          await ctx.supabase.rpc("set_opening_stock", {
            p_product_id: product.id,
            p_outlet_id: ctx.outlets[0].id,
            p_quantity: data.opening_stock,
          }),
        );
      }
      revalidatePath("/onboarding");
      return product;
    },
  );
}

/** Marks onboarding complete. Refuses until the pieces billing needs are in place. */
export async function finishOnboardingAction() {
  return runAction(z.undefined(), undefined, ONBOARDING, async (_input, ctx) => {
    const outlet = ctx.outlets[0];
    if (!outlet) throw new ActionError("Add your outlet before finishing");
    const { count } = await ctx.supabase
      .from("invoice_series")
      .select("id", { count: "exact", head: true })
      .eq("outlet_id", outlet.id)
      .eq("document_type", "invoice");
    if (!count) throw new ActionError("Set your invoice number series before finishing");

    unwrap(
      await ctx.supabase
        .from("businesses")
        .update({ onboarding_completed_at: new Date().toISOString(), onboarding_step: TOTAL_STEPS })
        .eq("id", ctx.business.id),
    );
    revalidatePath("/", "layout");
  });
}
