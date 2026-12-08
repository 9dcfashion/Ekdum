import { z } from "zod";
import { META_TEMPLATE_ENV_PATTERN } from "@/lib/providers/types";
import { uuid } from "@/lib/validation/common";

/** "Send by email" form on the bill page. */
export const sendReceiptEmailSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, "Enter an email address")
    .max(254, "This email address is too long")
    .pipe(z.email("Enter a valid email address")),
});
export type SendReceiptEmailInput = z.input<typeof sendReceiptEmailSchema>;

export const sendReceiptSchema = z.discriminatedUnion("channel", [
  z.object({ channel: z.literal("email"), invoiceId: uuid, email: sendReceiptEmailSchema.shape.email }),
  z.object({ channel: z.literal("whatsapp"), invoiceId: uuid }),
]);

export const retryReceiptSchema = z.object({ jobId: uuid, invoiceId: uuid });

// ── Generic 'message' jobs (docs/RESTAURANTS.md §2.2) ─────────────────────────

/** What a message is about. Only used for reporting; the worker treats every kind the same way. */
export const MESSAGE_KINDS = ["night_report", "feedback_alert", "campaign", "loyalty", "order_ready", "generic"] as const;
export type MessageKind = (typeof MESSAGE_KINDS)[number];

/**
 * Who the recipient is, and so which consent the message needs (re-checked just before sending):
 * - `none`: a staff member or the owner.
 * - `transactional`: a guest; WhatsApp needs `customers.whatsapp_opt_in` (email needs nothing extra).
 * - `marketing`: a guest; needs `customers.marketing_opt_in` on both channels.
 */
export const MESSAGE_CONSENTS = ["none", "transactional", "marketing"] as const;
export type MessageConsent = (typeof MESSAGE_CONSENTS)[number];

/** WhatsApp rejects text messages longer than this. */
export const WHATSAPP_TEXT_LIMIT = 4096;

const HEX_COLOR = /^#[0-9A-Fa-f]{6}$/;

/** Longest text Meta accepts in one template parameter; longer values are cut, not refused. */
const META_PARAM_LIMIT = 1024;

export const metaTemplateRefSchema = z.object({
  name_env: z.string().regex(META_TEMPLATE_ENV_PATTERN, "name_env must look like META_WA_<NAME>_TEMPLATE_NAME"),
  /** Body parameters {{1}}, {{2}} … in order. SQL callers may pass numbers; they are sent as text. */
  params: z
    .array(z.union([z.string(), z.number()]).transform((v) => String(v).slice(0, META_PARAM_LIMIT)))
    .max(20)
    .nullish()
    .transform((v) => v ?? []),
});

/**
 * A display-only, one-line string (subject, sender name): white space is collapsed and a long value
 * is cut, instead of refusing the whole message (email headers cannot hold new lines).
 */
const clipped = (max: number) => z.string().transform((v) => v.replace(/\s+/g, " ").trim().slice(0, max).trim());

/**
 * The payload of a 'message' job as the worker reads it. Deliberately forgiving about fields that only
 * change how the message looks (kind, subject, brand colour, business name), strict about what decides
 * whether it may be sent at all (consent, customer, which template variable may be read).
 */
export const messagePayloadSchema = z
  .object({
    kind: clipped(40).pipe(z.string().min(1)),
    subject: clipped(200).nullish(),
    text: z.string().trim().min(1, "The message has no text").max(20_000),
    html: z.string().max(200_000).nullish(),
    business_name: clipped(200).nullish(),
    brand_color: z
      .string()
      .nullish()
      .transform((v) => (v && HEX_COLOR.test(v) ? v : null)),
    consent: z.enum(MESSAGE_CONSENTS),
    customer_id: uuid.nullish(),
    meta_template: metaTemplateRefSchema.nullish(),
  })
  .refine((p) => p.consent === "none" || Boolean(p.customer_id), {
    message: "A message to a guest needs customer_id",
    path: ["customer_id"],
  });
export type ParsedMessagePayload = z.output<typeof messagePayloadSchema>;
