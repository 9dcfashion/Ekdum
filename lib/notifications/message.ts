import "server-only";
import { unwrap } from "@/lib/actions";
import type { MetaTemplateRef } from "@/lib/providers/types";
import type { AdminClient } from "@/lib/supabase/admin";
import { messagePayloadSchema, type MessageConsent, type MessageKind } from "./schema";

export { WHATSAPP_TEXT_LIMIT } from "./schema";
export type { MessageConsent, MessageKind } from "./schema";
export type { MetaTemplateRef } from "@/lib/providers/types";

/**
 * The payload of a 'message' notification job (docs/RESTAURANTS.md §2.2). The text is final:
 * the worker sends it as written (WhatsApp) or frames it in the shared email layout (email).
 */
export interface MessagePayload {
  kind: MessageKind;
  /** Email subject. */
  subject: string;
  /** Plain text: the WhatsApp message, and the email body (unless `html` is set) and text part. */
  text: string;
  /** Optional email body built by server code. Escape anything a person typed before putting it here. */
  html?: string | null;
  /** Shown as the email heading and sender name. */
  business_name: string;
  /** #RRGGBB; falls back to the business's colour, then Sethly navy. */
  brand_color?: string | null;
  /**
   * `none` for the owner or staff; `transactional` for a guest (WhatsApp needs `whatsapp_opt_in`);
   * `marketing` for offers to a guest (needs `marketing_opt_in` on both channels).
   */
  consent: MessageConsent;
  /** The guest. Required when `consent` is not `none`. */
  customer_id?: string | null;
  /**
   * The approved Meta template for this message, e.g.
   * `{ name_env: "META_WA_CAMPAIGN_TEMPLATE_NAME", params: [guestName, offer] }`.
   * Without it the Meta provider fails the job permanently; mock and Evolution send `text`.
   */
  meta_template?: MetaTemplateRef | null;
}

export interface QueueMessageInput {
  businessId: string;
  channel: "email" | "whatsapp";
  /**
   * Email address, or phone in E.164 (+91…). Blank (or over 254 characters) means nothing is queued.
   * For a guest, use the customer's own phone / email: consent belongs to that customer.
   */
  recipient: string | null | undefined;
  payload: MessagePayload;
  /**
   * What the message is about, e.g. "guest_feedback" + its id. Useful for support.
   * Not "sales_invoices": the bill page lists every job related to a bill as a receipt.
   */
  relatedTable?: string | null;
  relatedId?: string | null;
  /** The user whose action caused the message (created_by). Null for system jobs. */
  actorId?: string | null;
  /** Queue at most once per business with this key, e.g. `night_report:2026-12-08:<outlet id>:whatsapp`. */
  dedupeKey?: string | null;
}

/**
 * Puts a 'message' job in the notification outbox. Server only, with the service-role client
 * (`createAdminClient()`); call `sendSoon()` afterwards so it goes out right after the response.
 *
 * Returns the job id, or null when nothing was queued: the business switched the channel off,
 * the recipient is blank or impossible, the dedupe key was already used, or the guest has not given the consent
 * the message needs. The worker checks the switch and consent again just before sending.
 *
 * Throws when the payload is malformed (a bug in the caller), and an ActionError with a readable
 * message when the database refuses the job. WhatsApp text over WHATSAPP_TEXT_LIMIT characters is
 * still queued (so closing the day never fails over a message); the worker marks it failed with
 * "This message is too long for WhatsApp". Keep guest-typed parts short in your own schema.
 */
export async function queueMessage(admin: AdminClient, input: QueueMessageInput): Promise<string | null> {
  const parsed = messagePayloadSchema.safeParse(input.payload);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".") || "payload"}: ${i.message}`).join("; ");
    throw new Error(`queueMessage: invalid payload (${issues})`);
  }
  const recipient = input.recipient?.trim() ?? "";
  if (!recipient) return null;

  const id = unwrap(
    await admin.rpc("queue_message", {
      p_business_id: input.businessId,
      p_channel: input.channel,
      p_recipient: recipient,
      p_payload: parsed.data,
      p_related_table: input.relatedTable ?? null,
      p_related_id: input.relatedId ?? null,
      p_actor: input.actorId ?? null,
      p_dedupe_key: input.dedupeKey?.trim() || null,
    }),
  ) as string | null;
  return id ?? null;
}
