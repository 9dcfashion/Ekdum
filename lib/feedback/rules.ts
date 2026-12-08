import { z } from "zod";

/**
 * Guest feedback rules, shared by the public bill page, the server action and the tests.
 * The database (submit_invoice_feedback) enforces the same numbers; keep them in step.
 */

/** A guest can change their rating for this long after they first rate. */
export const FEEDBACK_EDIT_HOURS = 24;
/** Bills older than this can no longer be rated (unless already rated). */
export const FEEDBACK_OPEN_DAYS = 30;
/** Longest note a guest can leave. */
export const FEEDBACK_COMMENT_MAX = 500;
/** 1 to this many stars count as a low rating: the manager gets an alert. */
export const LOW_RATING_MAX = 3;

/** Same shape check as the public bill page (lib/invoices/token.ts). */
const PUBLIC_TOKEN = /^[A-Za-z0-9_-]{32,128}$/;

/** What the public "How was it?" box sends. */
export const feedbackSubmitSchema = z.strictObject({
  token: z.string().regex(PUBLIC_TOKEN, "This bill is not available"),
  rating: z
    .number("Choose 1 to 5 stars")
    .int("Choose 1 to 5 stars")
    .min(1, "Choose 1 to 5 stars")
    .max(5, "Choose 1 to 5 stars"),
  comment: z
    .string()
    .trim()
    .max(FEEDBACK_COMMENT_MAX, `Please keep the note under ${FEEDBACK_COMMENT_MAX} characters`)
    .nullish()
    .transform((v) => (v ? v : null)),
});
export type FeedbackSubmitInput = z.input<typeof feedbackSubmitSchema>;

/** One word per star, shown under the stars and read out by screen readers. */
export const RATING_LABELS: Record<number, string> = {
  1: "Bad",
  2: "Not good",
  3: "Okay",
  4: "Good",
  5: "Loved it",
};

export function isLowRating(rating: number): boolean {
  return rating >= 1 && rating <= LOW_RATING_MAX;
}

/**
 * A low-rating alert without a note waits 2 minutes in the outbox (submit_invoice_feedback) so the
 * note the guest is still typing goes with it. The server keeps a timer for that wait and runs the
 * sender when the alert is due, so the alert goes out even where pg_cron is not set up. Anything
 * further off than this is left to pg_cron.
 */
export const ALERT_TIMER_MAX_MS = 5 * 60_000;
/** Slack so the job is surely due when the timer fires (the app and database clocks differ a little). */
const ALERT_TIMER_SLACK_MS = 3_000;

/**
 * When to run the outbox for a waiting alert (`alert_due_at` from submit_invoice_feedback):
 * null = nothing to do, 0 = right after the response, else milliseconds from now.
 */
export function alertRunDelay(dueAt: string | null | undefined, now: number = Date.now()): number | null {
  if (!dueAt) return null;
  const due = Date.parse(dueAt);
  if (!Number.isFinite(due)) return null;
  const wait = due - now;
  if (wait <= 0) return 0;
  if (wait > ALERT_TIMER_MAX_MS) return null;
  return wait + ALERT_TIMER_SLACK_MS;
}

/**
 * A date from the page URL when it is a real calendar day ("YYYY-MM-DD", from 2000 on), else
 * undefined. "2026-02-31" or junk would otherwise make the database refuse the whole page.
 */
export function calendarDate(value: string | null | undefined): string | undefined {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const d = new Date(`${value}T00:00:00Z`);
  const real = !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
  return real && value >= "2000-01-01" ? value : undefined;
}

export interface FeedbackWindow {
  /** The guest may rate now (a first rating, or a change within the edit window). */
  canRate: boolean;
  /** When a given rating stops being editable (ISO), or null before the first rating. */
  editableUntil: string | null;
}

/** Whether the rating box takes input, by the same rules as the database. */
export function feedbackWindow(args: {
  invoiceCreatedAt: string;
  feedbackCreatedAt: string | null;
  now?: number;
}): FeedbackWindow {
  const now = args.now ?? Date.now();
  if (args.feedbackCreatedAt) {
    const until = new Date(args.feedbackCreatedAt).getTime() + FEEDBACK_EDIT_HOURS * 3_600_000;
    return { canRate: now <= until, editableUntil: new Date(until).toISOString() };
  }
  const closesAt = new Date(args.invoiceCreatedAt).getTime() + FEEDBACK_OPEN_DAYS * 86_400_000;
  return { canRate: now <= closesAt, editableUntil: null };
}
