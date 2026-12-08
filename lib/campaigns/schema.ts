/** Zod schemas for the offer actions (shared by the "new offer" screen and the Server Actions). */
import { z } from "zod";
import { GUEST_SEGMENTS } from "@/lib/guests/segments";
import { uuid, uuidOptional } from "@/lib/validation/common";
import { isOptOutToken, MESSAGE_MAX, OFFER_NAME_MAX, tidyMessage, tidyName } from "./text";

export const sendCampaignSchema = z.object({
  /** Made once per screen: a double tap or a retry sends the offer once. */
  client_uuid: uuid,
  /** null: guests of every outlet the sender can open. */
  outlet_id: uuidOptional,
  name: z
    .string()
    .transform(tidyName)
    .pipe(z.string().min(1, "Give the offer a name").max(OFFER_NAME_MAX, `Keep the name under ${OFFER_NAME_MAX} characters`)),
  segment: z.enum(GUEST_SEGMENTS, "Pick a group of guests"),
  message: z
    .string()
    .transform(tidyMessage)
    .pipe(z.string().min(1, "Write a message").max(MESSAGE_MAX, "Keep the message under 1,000 characters")),
  /** Also email the guests who have an email address. */
  also_email: z.boolean().default(false),
});
export type SendCampaignInput = z.input<typeof sendCampaignSchema>;

export const campaignIdSchema = z.object({ id: uuid });

export const unsubscribeSchema = z.object({
  token: z.string().refine(isOptOutToken, "This link is not valid"),
});
