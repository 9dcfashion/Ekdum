"use client";

import { useRef, useState } from "react";
import { AlertTriangle, Megaphone, PenLine, Send, UserRound } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Field, NativeSelect } from "@/components/shared/field";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { sendCampaignAction } from "@/lib/campaigns/actions";
import { CAMPAIGN_IDEAS, type CampaignIdea } from "@/lib/campaigns/ideas";
import {
  estimateFeePaise,
  guestsLabel,
  LONG_MESSAGE,
  MESSAGE_MAX,
  NAME_TOKEN,
  OFFER_NAME_MAX,
  tidyMessage,
  tidyName,
} from "@/lib/campaigns/text";
import type { CampaignAudience } from "@/lib/campaigns/types";
import { GUEST_SEGMENTS, SEGMENT_INFO, type GuestSegment } from "@/lib/guests/segments";
import { formatINR } from "@/lib/money";
import { newClientUuid } from "@/lib/pos/uuid";
import { useAppRouter as useRouter } from "@/lib/use-app-router";
import { cn } from "@/lib/utils";
import { WhatsAppPreview } from "./whatsapp-preview";

const OWN = "own";

/**
 * The "new offer" screen: 1) pick a group, 2) pick a message idea or write one,
 * 3) check the WhatsApp preview with the stop link, 4) see who gets it and the
 * fee, then send (with a confirmation). Mobile first: one column on phones; the
 * preview and the send box sit on the right from `lg` up.
 */
export function CampaignComposer({
  audience,
  outlets,
  outletId,
  initialSegment,
  groupFromLink,
  businessName,
  stopUrlSample,
  feePaise,
}: {
  audience: CampaignAudience;
  /** Outlets the user can open (the picker shows when there are 2 or more). */
  outlets: Array<{ id: string; name: string }>;
  outletId: string | null;
  initialSegment: GuestSegment;
  /** The page was opened for a group (from the guest list): ideas do not change it. */
  groupFromLink: boolean;
  businessName: string;
  /** "https://sethly.in/u/…" for the preview. */
  stopUrlSample: string;
  /** WhatsApp's fee per marketing message in paise, when the server knows it. */
  feePaise: number | null;
}) {
  const router = useRouter();
  const [segment, setSegment] = useState<GuestSegment>(initialSegment);
  const [groupTouched, setGroupTouched] = useState(groupFromLink);
  const [ideaKey, setIdeaKey] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [nameTouched, setNameTouched] = useState(false);
  const [message, setMessage] = useState("");
  const [alsoEmail, setAlsoEmail] = useState(false);
  const textarea = useRef<HTMLTextAreaElement>(null);
  // One id per offer as composed: a double tap or a retry sends it once.
  const requestId = useRef<string | null>(null);

  const group = audience.segments[segment];
  const reach = Math.min(group.ready, audience.max_recipients);
  const overCap = Math.max(0, group.ready - audience.max_recipients);
  const notYes = Math.max(0, group.total - group.said_yes);
  const leftToday = Math.max(0, audience.daily_limit - audience.sent_today);
  const tidied = tidyMessage(message);
  const offerName = tidyName(name);
  const messageError = tidied.length > MESSAGE_MAX ? `Keep the message under ${MESSAGE_MAX.toLocaleString("en-IN")} characters` : null;
  const nameError = offerName.length > OFFER_NAME_MAX ? `Keep the name under ${OFFER_NAME_MAX} characters` : null;

  const blocker = !audience.whatsapp_enabled
    ? "WhatsApp messages are switched off. Turn them on in Settings → Notifications to send offers."
    : leftToday === 0
      ? `You have sent ${audience.daily_limit} offers today, the most for one day. You can send more tomorrow.`
      : group.total === 0
        ? "Nobody is in this group yet. Pick another group."
        : group.said_yes === 0
          ? "Nobody in this group has said yes to offers yet. Ask guests when they pay, and tick “Offers on WhatsApp” on their guest profile."
          : reach === 0
            ? "Everyone in this group who said yes got an offer in the last 24 hours. Try again tomorrow."
            : null;
  const ready = !blocker && tidied.length > 0 && !messageError && offerName.length > 0 && !nameError;

  function changed() {
    requestId.current = null;
  }

  function pickGroup(next: GuestSegment) {
    setSegment(next);
    setGroupTouched(true);
    changed();
  }

  function pickIdea(idea: CampaignIdea) {
    setIdeaKey(idea.key);
    setMessage(idea.message);
    if (!nameTouched) setName(idea.title);
    if (!groupTouched) setSegment(idea.segment);
    changed();
  }

  function writeOwn() {
    setIdeaKey(OWN);
    setMessage("");
    if (!nameTouched) setName("");
    changed();
    textarea.current?.focus();
  }

  function insertName() {
    const el = textarea.current;
    const start = el?.selectionStart ?? message.length;
    const end = el?.selectionEnd ?? message.length;
    const next = message.slice(0, start) + NAME_TOKEN + message.slice(end);
    setMessage(next);
    changed();
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      el.setSelectionRange(start + NAME_TOKEN.length, start + NAME_TOKEN.length);
    });
  }

  function changeOutlet(next: string) {
    const params = new URLSearchParams({ segment });
    if (next) params.set("outlet", next);
    changed();
    router.replace(`/app/campaigns/new?${params.toString()}`, { scroll: false });
  }

  async function send() {
    requestId.current ??= newClientUuid();
    let result: Awaited<ReturnType<typeof sendCampaignAction>>;
    try {
      result = await sendCampaignAction({
        client_uuid: requestId.current,
        outlet_id: outletId,
        name: offerName,
        segment,
        message: tidied,
        also_email: alsoEmail && audience.email_enabled,
      });
    } catch {
      toast.error("Could not reach the server. Check your connection and try again.");
      return;
    }
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    toast.success(`Offer on its way to ${guestsLabel(result.data.queued)}.`);
    router.push(`/app/campaigns/${result.data.campaign_id}`);
  }

  const fee = feePaise !== null ? estimateFeePaise(feePaise, reach) : null;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_23rem] lg:items-start">
      <div className="grid min-w-0 gap-4">
        {/* 1. Group */}
        <Step number={1} title="Pick a group of guests">
          {outlets.length > 1 ? (
            <Field label="Guests of" htmlFor="offer-outlet" className="mb-3 sm:max-w-xs">
              <NativeSelect id="offer-outlet" value={outletId ?? ""} onChange={(e) => changeOutlet(e.target.value)}>
                <option value="">All my outlets</option>
                {outlets.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          ) : null}
          <div role="group" aria-label="Guest groups" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {GUEST_SEGMENTS.map((s) => {
              const g = audience.segments[s];
              const selected = s === segment;
              return (
                <button
                  key={s}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => pickGroup(s)}
                  className={cn(
                    "flex min-h-11 flex-col items-start rounded-xl border p-3 text-left transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                    selected ? "border-navy bg-navy text-white" : "bg-card hover:bg-muted",
                  )}
                >
                  <span className="text-sm font-semibold">{SEGMENT_INFO[s].label}</span>
                  <span className={cn("text-xs", selected ? "text-white/75" : "text-muted-foreground")}>{SEGMENT_INFO[s].rule}</span>
                  <span className={cn("tabular mt-1.5 text-sm", selected ? "text-white" : "text-foreground")}>
                    <span className="font-semibold">{g.said_yes.toLocaleString("en-IN")}</span> of {g.total.toLocaleString("en-IN")} said
                    yes to offers
                  </span>
                </button>
              );
            })}
          </div>
          <p className="mt-3 text-xs text-muted-foreground">
            Offers go only to guests who said yes to offers and have a phone number. Each guest gets at most one offer in 24 hours.
          </p>
        </Step>

        {/* 2. Message */}
        <Step number={2} title="Pick a message">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {CAMPAIGN_IDEAS.map((idea) => {
              const selected = ideaKey === idea.key;
              return (
                <button
                  key={idea.key}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => pickIdea(idea)}
                  className={cn(
                    "flex min-h-11 flex-col items-start rounded-xl border p-3 text-left transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                    selected ? "border-navy bg-navy/5 ring-1 ring-navy" : "bg-card hover:bg-muted",
                  )}
                >
                  <span className="text-sm font-semibold">{idea.title}</span>
                  <span className="text-xs text-muted-foreground">{idea.note ?? `For: ${SEGMENT_INFO[idea.segment].label}`}</span>
                </button>
              );
            })}
            <button
              type="button"
              aria-pressed={ideaKey === OWN}
              onClick={writeOwn}
              className={cn(
                "flex min-h-11 flex-col items-start rounded-xl border border-dashed p-3 text-left transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                ideaKey === OWN ? "border-navy bg-navy/5 ring-1 ring-navy" : "bg-card hover:bg-muted",
              )}
            >
              <span className="flex items-center gap-1.5 text-sm font-semibold">
                <PenLine className="size-4" aria-hidden /> Write your own
              </span>
              <span className="text-xs text-muted-foreground">Start from a blank message</span>
            </button>
          </div>

          <div className="mt-4 grid gap-4">
            <Field label="Offer name" htmlFor="offer-name" error={nameError} hint="Only your team sees this, in the list of offers.">
              <Input
                id="offer-name"
                value={name}
                maxLength={OFFER_NAME_MAX + 20}
                placeholder="For example: Rain special"
                aria-invalid={!!nameError || undefined}
                onChange={(e) => {
                  setName(e.target.value);
                  setNameTouched(true);
                  changed();
                }}
              />
            </Field>
            <Field
              label="Message"
              htmlFor="offer-message"
              error={messageError}
              hint={
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    Type <code className="rounded bg-muted px-1">{NAME_TOKEN}</code> where the guest&apos;s first name should go.
                  </span>
                  <span className="tabular">
                    {tidied.length.toLocaleString("en-IN")} / {MESSAGE_MAX.toLocaleString("en-IN")}
                  </span>
                </span>
              }
            >
              <Textarea
                id="offer-message"
                ref={textarea}
                rows={5}
                value={message}
                placeholder="Hi {name}, …"
                aria-invalid={!!messageError || undefined}
                onChange={(e) => {
                  setMessage(e.target.value);
                  changed();
                }}
              />
            </Field>
            <div>
              <Button type="button" variant="outline" className="h-11" onClick={insertName}>
                <UserRound aria-hidden /> Add the guest&apos;s first name
              </Button>
            </div>
            {!messageError && tidied.length > LONG_MESSAGE ? (
              <p className="flex gap-2 text-xs text-amber-800">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                <span>
                  Short offers work best. On the official WhatsApp service, messages over about{" "}
                  {LONG_MESSAGE.toLocaleString("en-IN")} characters may not go through.
                </span>
              </p>
            ) : null}
          </div>
        </Step>
      </div>

      <div className="grid min-w-0 gap-4 lg:sticky lg:top-20">
        {/* 3. Preview */}
        <Step number={3} title="Check how it looks">
          <WhatsAppPreview
            businessName={businessName}
            senderLabel={audience.sender_label || businessName}
            message={tidied}
            stopUrl={stopUrlSample}
          />
        </Step>

        {/* 4. Send */}
        <Step number={4} title="Send">
          <p className="text-sm">
            Goes to{" "}
            <span className="tabular text-lg font-semibold">{guestsLabel(reach)}</span>{" "}
            in <span className="font-medium">{SEGMENT_INFO[segment].label}</span> on WhatsApp.
          </p>
          <ul className="mt-2 grid gap-1 text-xs text-muted-foreground">
            {notYes > 0 ? (
              <li>{guestsLabel(notYes)} in this group did not say yes to offers or have no phone number. They are left out.</li>
            ) : null}
            {group.recent > 0 ? <li>{guestsLabel(group.recent)} got an offer in the last 24 hours and are left out.</li> : null}
            {overCap > 0 ? (
              <li>
                One offer goes to {audience.max_recipients.toLocaleString("en-IN")} guests at most; {guestsLabel(overCap)} are left out.
              </li>
            ) : null}
            <li>Messages go out from your business WhatsApp number over the next few minutes.</li>
          </ul>

          <p className="mt-3 rounded-lg bg-muted/60 p-3 text-xs">
            WhatsApp charges a fee for each marketing message.{" "}
            {fee !== null && feePaise !== null ? (
              <span className="font-medium">
                About {formatINR(fee)} for {guestsLabel(reach)} ({formatINR(feePaise)} each).
              </span>
            ) : (
              "Check the current rate with your WhatsApp provider."
            )}
          </p>

          {audience.email_enabled ? (
            <label className="mt-3 flex min-h-11 cursor-pointer items-start gap-3 text-sm">
              <Checkbox
                className="mt-0.5"
                checked={alsoEmail}
                onCheckedChange={(v) => {
                  setAlsoEmail(v === true);
                  changed();
                }}
              />
              <span>
                Also send it by email to guests who have an email address
                <span className="block text-xs text-muted-foreground">Same guests, same stop link.</span>
              </span>
            </label>
          ) : null}

          {blocker ? (
            <p role="status" className="mt-3 flex gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
              {blocker}
            </p>
          ) : (
            <p className="mt-3 text-xs text-muted-foreground">
              {leftToday} of {audience.daily_limit} offers left for today. This protects your WhatsApp number from being blocked.
            </p>
          )}

          <ConfirmDialog
            trigger={
              <Button variant="brand" className="mt-4 h-12 w-full text-base" disabled={!ready}>
                <Send aria-hidden /> Send to {guestsLabel(reach)}
              </Button>
            }
            title={`Send this offer to ${guestsLabel(reach)}?`}
            description={
              <>
                They get it on WhatsApp in the next few minutes{alsoEmail && audience.email_enabled ? ", and by email if they have one" : ""}.
                You can stop messages that have not gone out yet, but you cannot change the message after sending.
              </>
            }
            confirmLabel="Send now"
            onConfirm={send}
          />
          {!ready && !blocker ? (
            <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
              <Megaphone className="size-3.5" aria-hidden />
              {tidied.length === 0 ? "Pick a message or write your own to send." : "Give the offer a name to send."}
            </p>
          ) : null}
        </Step>
      </div>
    </div>
  );
}

function Step({ number, title, children }: { number: number; title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border bg-card p-4 sm:p-5" aria-labelledby={`offer-step-${number}`}>
      <h2 id={`offer-step-${number}`} className="mb-3 flex items-center gap-2 text-base font-semibold">
        <span
          aria-hidden
          className="flex size-6 shrink-0 items-center justify-center rounded-full bg-saffron text-xs font-bold text-navy"
        >
          {number}
        </span>
        {title}
      </h2>
      {children}
    </section>
  );
}
