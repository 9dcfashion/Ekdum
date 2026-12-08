"use client";

import { useState } from "react";
import Link from "next/link";
import { Switch } from "@/components/ui/switch";
import type { ActionResult } from "@/lib/actions";
import { formatDateTime } from "@/lib/dates";
import { setGuestConsentAction } from "@/lib/guests/actions";
import type { GuestConsent } from "@/lib/guests/schema";
import type { GuestConsentState } from "@/lib/guests/types";
import { useAction } from "@/lib/use-action";
import { useAppRouter as useRouter } from "@/lib/use-app-router";

/**
 * The guest's two WhatsApp consents: bills (whatsapp_opt_in) and offers
 * (marketing_opt_in). Staff switch them on only when the guest says yes; the
 * database stamps when.
 */
export function GuestConsentCard({
  customerId,
  consent,
  hasPhone,
  canManage,
  editContactHref,
}: {
  customerId: string;
  consent: GuestConsentState;
  hasPhone: boolean;
  canManage: boolean;
  /** Where to add a phone number (shown when there is none). */
  editContactHref: string | null;
}) {
  const router = useRouter();
  const { run, pending } = useAction();
  const [state, setState] = useState(consent);

  function toggle(kind: GuestConsent, on: boolean) {
    const before = state;
    setState(kind === "whatsapp" ? { ...state, whatsapp_opt_in: on } : { ...state, marketing_opt_in: on });
    // A failed request must also put the switch back, so it never shows a consent that was not saved.
    const save = async (): Promise<ActionResult<GuestConsentState>> => {
      try {
        return await setGuestConsentAction({ customer_id: customerId, consent: kind, on });
      } catch {
        return { ok: false, error: "Could not reach the server. Check your connection and try again." };
      }
    };
    run(save, {
      success: kind === "whatsapp" ? (on ? "Bills will go on WhatsApp" : "No more bills on WhatsApp") : on ? "Offers switched on" : "Offers switched off",
      onSuccess: (saved) => {
        setState(saved);
        router.refresh();
      },
      onError: () => setState(before),
    });
  }

  return (
    <section aria-labelledby="guest-consent-title" className="rounded-xl border bg-card p-4 sm:p-5">
      <h2 id="guest-consent-title" className="text-sm font-semibold">
        WhatsApp
      </h2>
      <p className="mt-0.5 text-xs text-muted-foreground">Switch these on only when the guest says yes.</p>

      <div className="mt-3 divide-y">
        <ConsentRow
          id="consent-whatsapp"
          title="Bills on WhatsApp"
          description="Their bill goes to WhatsApp after they pay."
          on={state.whatsapp_opt_in}
          at={state.whatsapp_opt_in_at}
          disabled={!canManage || pending || (!hasPhone && !state.whatsapp_opt_in)}
          onChange={(on) => toggle("whatsapp", on)}
        />
        <ConsentRow
          id="consent-marketing"
          title="Offers on WhatsApp"
          description="Offers and invites from you. Every message has a way to stop them."
          on={state.marketing_opt_in}
          at={state.marketing_opt_in_at}
          disabled={!canManage || pending || (!hasPhone && !state.marketing_opt_in)}
          onChange={(on) => toggle("marketing", on)}
        />
      </div>

      {!hasPhone ? (
        <p className="mt-3 rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">
          There is no mobile number for this guest.{" "}
          {canManage && editContactHref ? (
            <Link href={editContactHref} className="font-medium text-primary underline-offset-4 hover:underline">
              Add one
            </Link>
          ) : null}
        </p>
      ) : null}
    </section>
  );
}

function ConsentRow({
  id,
  title,
  description,
  on,
  at,
  disabled,
  onChange,
}: {
  id: string;
  title: string;
  description: string;
  on: boolean;
  at: string | null;
  disabled: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <div className="flex min-h-14 items-start justify-between gap-4 py-3 first:pt-0 last:pb-0">
      <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer">
        <span className="block text-sm font-medium">{title}</span>
        <span className="block text-xs text-muted-foreground">{description}</span>
        <span className="tabular mt-1 block text-xs text-muted-foreground">
          {on ? (at ? `Said yes on ${formatDateTime(at)}` : "Said yes") : "Off"}
        </span>
      </label>
      <Switch id={id} checked={on} disabled={disabled} onCheckedChange={onChange} className="mt-1" aria-label={title} />
    </div>
  );
}
