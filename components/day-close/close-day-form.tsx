"use client";

import { useState } from "react";
import { toast } from "sonner";
import { CircleAlert, CircleCheck, Lock, TrendingDown, TrendingUp } from "lucide-react";
import { runConfirm } from "@/components/settings/run-confirm";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Field, MoneyInput } from "@/components/shared/field";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { closeDayAction } from "@/lib/day-close/actions";
import { closeDaySchema, MAX_COUNTED_PAISE } from "@/lib/day-close/schema";
import { cashCheck, type CashCheck } from "@/lib/day-close/summary";
import { formatINR, rupeesToPaise } from "@/lib/money";
import { useAppRouter as useRouter } from "@/lib/use-app-router";
import { cn } from "@/lib/utils";

const NOTE_MAX = 500;

/** The typed amount in paise, or null while it is blank or not an amount. */
function countedPaiseOf(value: string): number | null {
  if (value.trim() === "") return null;
  const paise = rupeesToPaise(value);
  return paise === null || paise < 0 || paise > MAX_COUNTED_PAISE ? null : paise;
}

function CashResult({ check, typed }: { check: CashCheck; typed: boolean }) {
  if (check.status === "pending") {
    return (
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {typed ? "Enter the amount in rupees, like 12400 or 12400.50." : "Short or over shows here as you type."}
      </p>
    );
  }
  const amount = formatINR(Math.abs(check.differencePaise));
  const view = {
    match: { Icon: CircleCheck, text: "Cash matches", className: "bg-emerald-50 text-emerald-800 border-emerald-200" },
    short: { Icon: TrendingDown, text: `Short by ${amount}`, className: "bg-red-50 text-red-800 border-red-200" },
    over: { Icon: TrendingUp, text: `Over by ${amount}`, className: "bg-amber-50 text-amber-900 border-amber-200" },
  }[check.status];
  return (
    <p
      aria-live="polite"
      className={cn("flex items-center gap-2 rounded-lg border px-3 py-2.5 text-base font-semibold", view.className)}
    >
      <view.Icon className="size-5 shrink-0" aria-hidden /> {view.text}
    </p>
  );
}

/**
 * "Count the cash drawer": counted cash with short / over shown live, a note, and
 * "Close day & send report" behind a confirmation.
 */
export function CloseDayForm({
  outletId,
  outletName,
  date,
  dateLabel,
  isToday,
  expectedPaise,
  runningOrders,
  recipients,
  children,
}: {
  outletId: string;
  outletName: string;
  date: string;
  dateLabel: string;
  isToday: boolean;
  expectedPaise: number;
  /** Orders still open: the owner is warned before closing. */
  runningOrders: number;
  /** Where the night report goes, already worded ("owner@… by email and … on WhatsApp"), or null. */
  recipients: string | null;
  /** The cash breakdown, rendered on the server. */
  children?: React.ReactNode;
}) {
  const router = useRouter();
  const [counted, setCounted] = useState("");
  const [note, setNote] = useState("");
  const countedPaise = countedPaiseOf(counted);
  const check = cashCheck(expectedPaise, countedPaise);
  const ready = countedPaise !== null;

  async function close(): Promise<boolean> {
    const input = { outlet_id: outletId, date, counted_cash: counted, note, expected_cash: expectedPaise };
    const parsed = closeDaySchema.safeParse(input);
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? "Please check the cash and the note");
      return false;
    }
    const done = await runConfirm(
      () => closeDayAction(input),
      recipients ? "Day closed. The night report is on its way." : "Day closed.",
    );
    // Also when someone else closed it first: the page then shows that close.
    router.refresh();
    return done;
  }

  return (
    <section aria-labelledby="count-cash-title" className="rounded-2xl border bg-card p-4 shadow-xs sm:p-5">
      <h2 id="count-cash-title" className="font-semibold">
        Count the cash drawer
      </h2>
      <p className="mb-4 text-xs text-muted-foreground">
        {isToday ? "Today" : dateLabel} at {outletName}
      </p>

      {children}

      <div className="mt-5 grid gap-4">
        <Field
          label="Cash counted"
          htmlFor="cash-counted"
          hint="Count notes and coins. Leave out the change you started the day with."
        >
          <MoneyInput
            id="cash-counted"
            value={counted}
            onChange={(e) => setCounted(e.target.value)}
            placeholder="0"
            className="h-12 text-lg"
            enterKeyHint="done"
          />
        </Field>

        <CashResult check={check} typed={counted.trim() !== ""} />

        <Field label="Note for the owner" htmlFor="close-note" hint="Optional. For example: ₹200 paid to the milk vendor from the drawer.">
          <Textarea
            id="close-note"
            value={note}
            maxLength={NOTE_MAX}
            rows={2}
            onChange={(e) => setNote(e.target.value)}
          />
        </Field>

        <ConfirmDialog
          title={`Close ${isToday ? "today" : dateLabel}?`}
          confirmLabel="Close day & send report"
          onConfirm={close}
          description={
            ready ? (
              <>
                Counted {formatINR(countedPaise)} against {formatINR(expectedPaise)} expected
                {check.status === "match" ? ": the cash matches." : `: ${check.status} by ${formatINR(Math.abs(check.differencePaise))}.`}{" "}
                The count cannot be changed after closing.
              </>
            ) : undefined
          }
          trigger={
            <Button variant="brand" size="lg" className="w-full" disabled={!ready}>
              <Lock aria-hidden /> Close day &amp; send report
            </Button>
          }
        >
          <div className="grid gap-2 text-sm">
            {runningOrders > 0 ? (
              <p className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-amber-950">
                <CircleAlert className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden />
                {runningOrders === 1 ? "1 order is still open." : `${runningOrders} orders are still open.`} It will not be in
                this report, even if it is billed later.
              </p>
            ) : null}
            {!isToday ? (
              <p className="rounded-lg bg-muted px-3 py-2">You are closing a past day, {dateLabel}.</p>
            ) : null}
            <p className="text-muted-foreground">
              {recipients ? `The night report goes to ${recipients}.` : "No night report will be sent: there is no business email or mobile number to send it to."}
            </p>
          </div>
        </ConfirmDialog>
        {!ready ? (
          <p className="-mt-2 text-center text-xs text-muted-foreground">Enter the cash you counted to close the day.</p>
        ) : null}
      </div>
    </section>
  );
}
