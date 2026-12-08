/**
 * How an offer reads on the guest's phone. Pure: the "new offer" screen uses it
 * for the preview, the server action for validation. The database builds the
 * real message the same way (supabase/migrations/20261208000600_campaigns.sql,
 * send_campaign): the offer with {name} filled in, then the sender and the
 * personal stop link:
 *
 *   Hi Rohan, your coffee is on us this weekend.
 *
 *   Brew & Bun, Fatehpura
 *   To stop offers: https://sethly.in/u/<token>
 */

/** Typed in the message, replaced by each guest's first name. */
export const NAME_TOKEN = "{name}";
/** The first name shown in the preview. */
export const SAMPLE_FIRST_NAME = "Rohan";

export const OFFER_NAME_MAX = 80;
export const MESSAGE_MAX = 1000;
/**
 * Above this many characters the composer warns (it does not block): WhatsApp's
 * official API refuses a template message longer than 1,024 characters once
 * the first name and the stop link are filled in.
 */
export const LONG_MESSAGE = 850;
/** Defaults; the database sends its own figures with the audience. */
export const DAILY_LIMIT = 3;
export const MAX_RECIPIENTS = 1000;
/** Guests who came back within this many days of an offer count as "came back". */
export const CAME_BACK_DAYS = 14;

/**
 * The message as it will be saved: no carriage returns or control characters,
 * at most one blank line in a row, no white space around it. Mirrors the
 * database, so the character counter matches what is checked.
 */
export function tidyMessage(text: string): string {
  return text
    .replace(/\r/g, "")
    .replace(/[\x01-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/^[ \t\n]+|[ \t\n]+$/g, "");
}

/** One line, white space collapsed: the offer's name. */
export function tidyName(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export function fillName(message: string, firstName: string): string {
  return message.split(NAME_TOKEN).join(firstName);
}

/** The whole text a guest receives. */
export function offerText(opts: { message: string; firstName: string; senderLabel: string; stopUrl: string }): string {
  return `${fillName(opts.message, opts.firstName)}\n\n${opts.senderLabel}\nTo stop offers: ${opts.stopUrl}`;
}

/**
 * WHATSAPP_MARKETING_FEE_PAISE (what WhatsApp charges per marketing message, in
 * paise, e.g. "88") → a number, or null when it is not set or not sensible.
 */
export function parseFeePaise(value: string | null | undefined): number | null {
  if (!value || !/^\d+(\.\d+)?$/.test(value.trim())) return null;
  const n = Number(value.trim());
  return n > 0 && n <= 10_000 ? n : null;
}

/** Fee for `count` messages, rounded to whole paise. */
export function estimateFeePaise(feePaise: number, count: number): number {
  return Math.round(feePaise * Math.max(0, count));
}

/** "1 guest" / "1,240 guests". */
export function guestsLabel(count: number): string {
  return `${count.toLocaleString("en-IN")} ${count === 1 ? "guest" : "guests"}`;
}

/** The opt-out link's token: the shape checked before any database call. */
export function isOptOutToken(token: string | null | undefined): token is string {
  return typeof token === "string" && /^[A-Za-z0-9_-]{32,128}$/.test(token);
}
