import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { StatusBadge } from "@/components/shared/status-badge";
import { formatDate } from "@/lib/dates";
import type { GuestBill } from "@/lib/guests/types";
import { formatINR } from "@/lib/money";

/** The guest's latest bills; each opens the sale. */
export function GuestBills({
  bills,
  outletNames,
  allBillsHref,
}: {
  bills: GuestBill[];
  /** Outlet id → name; shown only when the business has more than one outlet. */
  outletNames: Record<string, string> | null;
  allBillsHref: string;
}) {
  return (
    <section aria-labelledby="guest-bills-title" className="rounded-xl border bg-card">
      <div className="flex items-center justify-between gap-3 px-4 pt-4 pb-3 sm:px-5">
        <h2 id="guest-bills-title" className="text-sm font-semibold">
          Recent bills
        </h2>
        {bills.length > 0 ? (
          <Link
            href={allBillsHref}
            className="inline-flex h-9 items-center rounded-lg px-2 text-sm font-medium text-primary hover:bg-muted"
          >
            See all
          </Link>
        ) : null}
      </div>
      {bills.length === 0 ? (
        <p className="px-4 pb-4 text-sm text-muted-foreground sm:px-5">
          No bills yet. Pick this guest on the order or bill and their visits show up here.
        </p>
      ) : (
        <ul className="divide-y border-t">
          {bills.map((bill) => {
            const outlet = outletNames ? outletNames[bill.outlet_id] : null;
            return (
              <li key={bill.id}>
                <Link
                  href={`/app/sales/${bill.id}`}
                  className="flex min-h-14 items-center gap-3 px-4 py-3 outline-none hover:bg-muted/40 focus-visible:bg-muted/60 sm:px-5"
                >
                  <div className="min-w-0 flex-1">
                    <p className="tabular truncate text-sm font-medium">{bill.invoice_number}</p>
                    <p className="tabular truncate text-xs text-muted-foreground">
                      {formatDate(bill.invoice_date)}
                      {outlet ? ` · ${outlet}` : ""}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className={bill.status === "cancelled" ? "tabular text-sm text-muted-foreground line-through" : "tabular text-sm font-semibold"}>
                      {formatINR(bill.total_paise)}
                    </p>
                    {bill.status === "cancelled" ? <StatusBadge status="cancelled" className="mt-1" /> : null}
                  </div>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground/70" aria-hidden />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
