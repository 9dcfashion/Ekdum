import { z } from "zod";
import { SLUG_MAX_LENGTH, SLUG_MIN_LENGTH, isValidSlug } from "@/lib/tables/slug";
import { uuid } from "./common";

/**
 * Restaurant settings of one outlet (/app/settings/restaurant). The columns and
 * their limits are those of `outlets` in 20261208000100_restaurant_core.sql.
 */

export const OUTLET_KINDS = ["shop", "restaurant"] as const;
export const SERVICE_MODES = ["counter", "table", "both"] as const;
export const QR_ORDERING_MODES = ["off", "staff_accept", "auto"] as const;

/** Highest service charge the database allows (and more than any café should charge). */
export const SERVICE_CHARGE_MAX = 20;
export const KDS_ALERT_MIN = 1;
export const KDS_ALERT_MAX = 120;

/** 14 digits; spaces and hyphens people copy from the licence are dropped. Blank → null. */
export const fssaiOptional = z
  .string()
  .nullish()
  .transform((v) => (v ? v.replace(/[\s-]/g, "") : "") || null)
  .refine((v) => v === null || /^[0-9]{14}$/.test(v), "An FSSAI licence number has 14 digits");

/** 0..20 % with up to 2 decimals. Blank means no service charge. */
export const serviceChargePercent = z.union([z.number(), z.string()]).transform((v, ctx) => {
  const s = String(v).trim().replace(/%$/, "").trim();
  if (s === "") return 0;
  const n = Number(s);
  if (!/^\d+(\.\d{1,2})?$/.test(s) || !Number.isFinite(n) || n < 0 || n > SERVICE_CHARGE_MAX) {
    ctx.addIssue({ code: "custom", message: `Enter a percentage from 0 to ${SERVICE_CHARGE_MAX} (0 = no service charge)` });
    return z.NEVER;
  }
  return Math.round(n * 100) / 100;
});

export const kdsAlertMinutes = z.union([z.number(), z.string()]).transform((v, ctx) => {
  const s = String(v).trim();
  const n = Number(s);
  if (s === "" || !Number.isInteger(n) || n < KDS_ALERT_MIN || n > KDS_ALERT_MAX) {
    ctx.addIssue({ code: "custom", message: `Enter whole minutes from ${KDS_ALERT_MIN} to ${KDS_ALERT_MAX}` });
    return z.NEVER;
  }
  return n;
});

/** The menu's web address. Trimmed and lowercased; blank → null. */
export const publicSlugOptional = z
  .string()
  .nullish()
  .transform((v) => (v && v.trim() ? v.trim().toLowerCase() : null))
  .refine(
    (v) => v === null || isValidSlug(v),
    `Use ${SLUG_MIN_LENGTH} to ${SLUG_MAX_LENGTH} lowercase letters, numbers and single hyphens, like brew-and-bun`,
  );

/** A full https link (Google's "write a review" link). Blank → null. */
export const reviewUrlOptional = z
  .string()
  .nullish()
  .transform((v) => (v && v.trim() ? v.trim() : null))
  .refine((v) => {
    if (v === null) return true;
    if (v.length > 500 || !/^https:\/\//i.test(v)) return false;
    try {
      const url = new URL(v);
      return url.protocol === "https:" && url.hostname.includes(".");
    } catch {
      return false;
    }
  }, "Paste the full link, starting with https://")
  // The database check is case-sensitive about the scheme.
  .transform((v) => (v ? v.replace(/^https:\/\//i, "https://") : null));

export const restaurantSettingsSchema = z
  .object({
    outlet_id: uuid,
    service_mode: z.enum(SERVICE_MODES, { message: "Pick how you serve" }),
    fssai_number: fssaiOptional,
    service_charge_percent: serviceChargePercent,
    kot_print_enabled: z.boolean(),
    kds_alert_minutes: kdsAlertMinutes,
    menu_public: z.boolean(),
    public_slug: publicSlugOptional,
    qr_ordering: z.enum(QR_ORDERING_MODES, { message: "Pick how table QR orders work" }),
    online_ordering: z.boolean(),
    google_review_url: reviewUrlOptional,
  })
  .superRefine((v, ctx) => {
    if (v.menu_public && !v.public_slug) {
      ctx.addIssue({ code: "custom", path: ["public_slug"], message: "Choose a web address for your menu" });
    }
  })
  // Guests order from the online menu, so ordering is off while the menu is off.
  .transform((v) => (v.menu_public ? v : { ...v, qr_ordering: "off" as const, online_ordering: false }));

export type RestaurantSettingsInput = z.input<typeof restaurantSettingsSchema>;
export type RestaurantSettingsData = z.output<typeof restaurantSettingsSchema>;

export const outletKindSchema = z.object({
  outlet_id: uuid,
  kind: z.enum(OUTLET_KINDS, { message: "Pick shop or restaurant" }),
});

export const slugCheckSchema = z.object({
  outlet_id: uuid,
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .refine(isValidSlug, `Use ${SLUG_MIN_LENGTH} to ${SLUG_MAX_LENGTH} lowercase letters, numbers and single hyphens`),
});

export const slugSuggestSchema = z.object({ outlet_id: uuid });
