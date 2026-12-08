import Link from "next/link";
import { History } from "lucide-react";
import { DashCard } from "@/components/dashboard/cards";
import { EmptyState } from "@/components/shared/empty-state";
import { MobileList, MobileListItem } from "@/components/shared/mobile-list";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDayLabel, formatTimeIST } from "@/lib/day-close/summary";
import type { DayCloseListItem } from "@/lib/day-close/types";
import { formatINR, formatQty } from "@/lib/money";
import { cn } from "@/lib/utils";
import { CashDifferenceBadge } from "./cash-badge";

const dayHref = (date: string) => `/app/day-close?date=${date}`;

/** The latest closed days of the outlet; each opens that day's stored report. */
export function CloseHistory({
  closes,
  selectedDate,
  emptyAction,
}: {
  closes: DayCloseListItem[];
  selectedDate: string;
  /** Next step shown when nothing is closed yet (e.g. a link to the cash count). */
  emptyAction?: React.ReactNode;
}) {
  return (
    <DashCard title="Recent closes" description="Tap a day to see its night report.">
      {closes.length === 0 ? (
        <EmptyState
          icon={History}
          title="No days closed yet"
          description="When the last guest leaves, count the cash and close the day. Every close is listed here."
          action={emptyAction}
          className="py-8"
        />
      ) : (
        <>
          <MobileList label="Recent closes">
            {closes.map((c) => (
              <MobileListItem
                key={c.id}
                href={dayHref(c.close_date)}
                className={cn(c.close_date === selectedDate && "[&>a]:border-navy")}
                title={formatDayLabel(c.close_date)}
                subtitle={`${formatQty(c.bill_count)} ${c.bill_count === 1 ? "bill" : "bills"} · by ${c.closed_by_name ?? "former staff"}`}
                value={formatINR(c.sales_paise)}
                badges={<CashDifferenceBadge expectedPaise={c.expected_cash_paise} countedPaise={c.counted_cash_paise} />}
              />
            ))}
          </MobileList>
          <div className="hidden overflow-x-auto md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Day</TableHead>
                  <TableHead className="text-right">Sales</TableHead>
                  <TableHead className="text-right">Bills</TableHead>
                  <TableHead className="text-right">Cash counted</TableHead>
                  <TableHead>Drawer</TableHead>
                  <TableHead>Closed by</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {closes.map((c) => (
                  <TableRow key={c.id} data-state={c.close_date === selectedDate ? "selected" : undefined}>
                    <TableCell className="font-medium">
                      <Link href={dayHref(c.close_date)} className="hover:underline">
                        {formatDayLabel(c.close_date)}
                      </Link>
                    </TableCell>
                    <TableCell className="tabular text-right">{formatINR(c.sales_paise)}</TableCell>
                    <TableCell className="tabular text-right">{formatQty(c.bill_count)}</TableCell>
                    <TableCell className="tabular text-right">{formatINR(c.counted_cash_paise)}</TableCell>
                    <TableCell>
                      <CashDifferenceBadge expectedPaise={c.expected_cash_paise} countedPaise={c.counted_cash_paise} />
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {c.closed_by_name ?? "Former staff"} · {formatTimeIST(c.created_at)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}
    </DashCard>
  );
}
