"use client";

import { useState } from "react";
import { CheckCircle2, Loader2, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { claimUpiPaymentAction } from "@/lib/public-order/actions";
import { menuPrice } from "@/lib/public-menu/format";
import { useAction } from "@/lib/use-action";

/**
 * "Pay ₹X by UPI": on a phone, a button that opens the guest's UPI app with the amount
 * filled in; on a computer, a QR code to scan. Then "I have paid", which tells the staff
 * (they confirm when the money arrives and settle the order).
 */
export function UpiPay({
  token,
  link,
  qrDataUrl,
  amountPaise,
  upiId,
  claimed,
}: {
  token: string;
  /** upi://pay?… */
  link: string;
  qrDataUrl: string | null;
  amountPaise: number;
  upiId: string;
  /** The guest already said they paid. */
  claimed: boolean;
}) {
  const { run, pending } = useAction();
  const [done, setDone] = useState(false);
  const amount = menuPrice(amountPaise);

  if (claimed || done) {
    return (
      <section aria-live="polite" className="flex gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-900">
        <CheckCircle2 className="mt-0.5 size-5 shrink-0" aria-hidden />
        <div>
          <p className="font-semibold">Thanks — the staff will confirm your payment</p>
          <p className="mt-0.5 text-sm text-emerald-800">If you have not paid yet, you can still use the UPI link below.</p>
          <a href={link} className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold underline-offset-4 hover:underline md:hidden">
            Open my UPI app again
          </a>
        </div>
      </section>
    );
  }

  return (
    <section aria-labelledby="pay-title" className="rounded-2xl border bg-card p-4">
      <h2 id="pay-title" className="font-semibold">
        Pay by UPI
      </h2>
      <p className="mt-0.5 text-sm text-muted-foreground">
        Pay straight to the restaurant ({upiId}). Any UPI app works.
      </p>

      <a
        href={link}
        className="mt-3 flex h-14 w-full items-center justify-center gap-2 rounded-xl bg-saffron text-base font-bold text-navy shadow-md outline-none focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-[0.99] md:hidden"
      >
        <Smartphone className="size-5" aria-hidden />
        Pay {amount} by UPI
      </a>

      {qrDataUrl ? (
        <div className="mt-3 hidden items-center gap-4 md:flex">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qrDataUrl} alt={`UPI QR code to pay ${amount}`} width={176} height={176} className="size-44 rounded-lg border bg-white p-1" />
          <p className="text-sm text-muted-foreground">
            Scan with any UPI app on your phone to pay <span className="font-semibold text-foreground">{amount}</span>.
          </p>
        </div>
      ) : null}

      <Button
        type="button"
        variant="outline"
        size="lg"
        className="mt-3 h-12 w-full text-base"
        disabled={pending}
        onClick={() => run(() => claimUpiPaymentAction({ token }), { onSuccess: () => setDone(true) })}
      >
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
        I have paid
      </Button>
    </section>
  );
}
