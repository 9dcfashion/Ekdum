"use client";

import { useState } from "react";
import { ExternalLink, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { ActionResult } from "@/lib/actions";
import { formatDateTime } from "@/lib/dates";
import { submitBillFeedbackAction } from "@/lib/feedback/actions";
import { FEEDBACK_COMMENT_MAX, RATING_LABELS, isLowRating } from "@/lib/feedback/rules";
import type { BillFeedback, BillFeedbackState, FeedbackSubmitResult } from "@/lib/feedback/types";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";

/**
 * "How was it?" under a public restaurant bill. One tap saves the stars; then the guest may add a
 * note. The Google review button is shown after EVERY rating, the same way, whatever the stars:
 * Google does not allow asking only happy guests for reviews.
 */
export function RatingWidget({
  token,
  state,
  brandColor,
}: {
  token: string;
  state: BillFeedbackState;
  brandColor: string;
}) {
  const [saved, setSaved] = useState<BillFeedback | null>(state.feedback);
  const [canRate, setCanRate] = useState(state.canRate);
  const [googleUrl, setGoogleUrl] = useState(state.googleReviewUrl);
  const [tapped, setTapped] = useState<number | null>(null);
  const [note, setNote] = useState(state.feedback?.comment ?? "");
  const [editingNote, setEditingNote] = useState(!state.feedback?.comment);
  const { run, pending } = useAction();

  if (!saved && !canRate) return null;

  function save(rating: number, comment: string | null, success?: string, after?: () => void) {
    // A lost connection must not leave the tapped stars lit as if they were saved.
    const send = (): Promise<ActionResult<FeedbackSubmitResult>> =>
      submitBillFeedbackAction({ token, rating, comment }).catch(() => ({
        ok: false as const,
        error: "Could not reach the server. Check your connection and try again.",
      }));
    run(send, {
      success,
      onSuccess: (r) => {
        setSaved({ rating: r.rating, comment: r.comment, editableUntil: r.editableUntil });
        setGoogleUrl(r.googleReviewUrl);
        setTapped(null);
        after?.();
      },
      onError: (_error, fieldErrors) => {
        setTapped(null);
        if (fieldErrors?.closed) setCanRate(false);
      },
    });
  }

  function rate(stars: number) {
    if (!canRate || pending) return;
    setTapped(stars);
    save(stars, saved?.comment ?? null);
  }

  function sendNote() {
    if (!saved) return;
    const text = note.trim();
    save(saved.rating, text || null, text ? "Thank you. Your note was sent." : "Note removed.", () => {
      setNote(text);
      setEditingNote(!text);
    });
  }

  const shown = tapped ?? saved?.rating ?? 0;
  const low = saved ? isLowRating(saved.rating) : false;
  const noteChanged = note.trim() !== (saved?.comment ?? "");

  return (
    <section
      aria-labelledby="feedback-title"
      className="mx-auto mt-4 max-w-md rounded-xl border bg-card px-4 py-5 text-center shadow-sm"
    >
      <h2 id="feedback-title" className="text-lg font-semibold">
        {saved ? "Thank you!" : "How was it?"}
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        {saved ? `You rated your visit ${saved.rating} out of 5.` : "Tap a star to rate your visit."}
      </p>

      <div role="radiogroup" aria-label="Your rating" className="mt-3 flex justify-center gap-1">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={saved?.rating === n}
            aria-label={`${n} ${n === 1 ? "star" : "stars"}: ${RATING_LABELS[n]}`}
            disabled={!canRate || pending}
            onClick={() => rate(n)}
            className="inline-flex size-12 items-center justify-center rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-default enabled:active:scale-95"
          >
            <Star
              aria-hidden
              className={cn(
                "size-9 transition-colors",
                n <= shown ? "fill-saffron text-saffron" : "fill-transparent text-muted-foreground/50",
              )}
            />
          </button>
        ))}
      </div>
      <p className="mt-1 h-5 text-sm font-medium" aria-live="polite">
        {shown ? RATING_LABELS[shown] : ""}
      </p>

      {saved && canRate ? (
        <div className="mt-4 text-left">
          {editingNote ? (
            <>
              <label htmlFor="feedback-note" className="text-sm font-medium">
                {low ? "Sorry it was not great. What went wrong?" : "Anything you loved, or anything we can do better?"}
              </label>
              <p className="text-xs text-muted-foreground">
                {low ? "The manager reads every note." : "Optional. The team reads every note."}
              </p>
              <Textarea
                id="feedback-note"
                className="mt-2"
                rows={3}
                maxLength={FEEDBACK_COMMENT_MAX}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={low ? "For example: the food was cold" : "Tell us in a few words"}
              />
              <div className="mt-2 flex items-center justify-between gap-3">
                <span className="tabular text-xs text-muted-foreground">
                  {note.length}/{FEEDBACK_COMMENT_MAX}
                </span>
                <Button
                  type="button"
                  className="h-11 px-5 text-white"
                  style={{ backgroundColor: brandColor }}
                  disabled={pending || !noteChanged}
                  onClick={sendNote}
                >
                  {pending ? "Sending…" : "Send note"}
                </Button>
              </div>
            </>
          ) : (
            <div className="rounded-lg bg-muted/60 px-3 py-2 text-sm">
              <p className="text-xs text-muted-foreground">Your note</p>
              <p className="mt-0.5 break-words whitespace-pre-line">{saved.comment}</p>
              <Button type="button" variant="link" className="h-11 px-0" onClick={() => setEditingNote(true)}>
                Change note
              </Button>
            </div>
          )}
        </div>
      ) : saved?.comment ? (
        <div className="mt-4 rounded-lg bg-muted/60 px-3 py-2 text-left text-sm">
          <p className="text-xs text-muted-foreground">Your note</p>
          <p className="mt-0.5 break-words whitespace-pre-line">{saved.comment}</p>
        </div>
      ) : null}

      {!saved && googleUrl ? (
        // Every guest gets the Google link, also those who would rather not rate here.
        <a
          href={googleUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-2 inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-sm text-muted-foreground underline underline-offset-4 outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          Or review us on Google
          <ExternalLink className="size-3.5" aria-hidden />
        </a>
      ) : null}

      {saved && googleUrl ? (
        <div className="mt-5 border-t pt-4">
          <p className="text-sm text-muted-foreground">Want to tell others about your visit?</p>
          <a
            href={googleUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-2 inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg border px-4 text-base font-semibold outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            Share it on Google
            <ExternalLink className="size-4" aria-hidden />
          </a>
        </div>
      ) : null}

      {saved && canRate && saved.editableUntil ? (
        // The time is formatted in IST on both sides; the browser's Intl data may still spell "pm" differently.
        <p className="mt-3 text-xs text-muted-foreground" suppressHydrationWarning>
          You can change your rating until {formatDateTime(saved.editableUntil)}.
        </p>
      ) : null}
    </section>
  );
}
