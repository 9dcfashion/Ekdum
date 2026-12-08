import Link from "next/link";
import { Cake } from "lucide-react";
import { MobileList, MobileListItem } from "@/components/shared/mobile-list";
import { StatusBadge } from "@/components/shared/status-badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/lib/dates";
import { dayMonthLabel, daysAgoLabel, daysBetween, inDaysLabel, initials, maskPhone } from "@/lib/guests/format";
import type { GuestSegment } from "@/lib/guests/segments";
import type { GuestListRow } from "@/lib/guests/types";
import { formatINR } from "@/lib/money";
import { ConsentBadges } from "./consent-badges";

/** Guests of one group: cards on phones, a table from `md` up. Each row opens the guest's profile. */
export function GuestList({ rows, segment, today }: { rows: GuestListRow[]; segment: GuestSegment; today: string }) {
  const showBirthday = segment === "birthdays_this_week";
  const lastVisit = (row: GuestListRow) => (row.last_visit ? daysAgoLabel(daysBetween(row.last_visit, today)) : "No visits yet");
  const birthday = (row: GuestListRow) =>
    row.next_birthday ? `${dayMonthLabel(row.birthday)} · ${inDaysLabel(daysBetween(today, row.next_birthday))}` : "";

  return (
    <>
      <MobileList label="Guests">
        {rows.map((row) => (
          <MobileListItem
            key={row.customer_id}
            href={`/app/guests/${row.customer_id}`}
            media={<Avatar name={row.name} />}
            title={row.name}
            subtitle={row.phone ? <span className="tabular">{maskPhone(row.phone)}</span> : "No phone number"}
            value={formatINR(row.spend_paise)}
            valueHint={visitsLabel(row.visits)}
            badges={
              row.whatsapp_opt_in || row.marketing_opt_in || (showBirthday && row.next_birthday) ? (
                <>
                  {showBirthday && row.next_birthday ? <StatusBadge label={birthday(row)} tone="amber" /> : null}
                  <ConsentBadges whatsapp={row.whatsapp_opt_in} marketing={row.marketing_opt_in} />
                </>
              ) : undefined
            }
            details={[{ label: "Last visit", value: lastVisit(row) }]}
          />
        ))}
      </MobileList>

      <div className="hidden overflow-x-auto rounded-xl border bg-card md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Guest</TableHead>
              <TableHead>Phone</TableHead>
              {showBirthday ? <TableHead>Birthday</TableHead> : null}
              <TableHead className="text-right">Visits</TableHead>
              <TableHead className="text-right">Spent</TableHead>
              <TableHead>Last visit</TableHead>
              <TableHead>Said yes to</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.customer_id}>
                <TableCell className="max-w-60 font-medium">
                  <Link
                    href={`/app/guests/${row.customer_id}`}
                    className="flex items-center gap-2.5 truncate hover:text-primary hover:underline"
                  >
                    <Avatar name={row.name} small />
                    <span className="truncate">{row.name}</span>
                  </Link>
                </TableCell>
                <TableCell className="tabular whitespace-nowrap">
                  {row.phone ? maskPhone(row.phone) : <span className="text-muted-foreground">-</span>}
                </TableCell>
                {showBirthday ? (
                  <TableCell className="whitespace-nowrap">
                    <span className="inline-flex items-center gap-1.5">
                      <Cake className="size-4 text-[#b85f00]" aria-hidden />
                      {birthday(row)}
                    </span>
                  </TableCell>
                ) : null}
                <TableCell className="tabular text-right">{row.visits.toLocaleString("en-IN")}</TableCell>
                <TableCell className="tabular text-right whitespace-nowrap">{formatINR(row.spend_paise)}</TableCell>
                <TableCell className="whitespace-nowrap">
                  {row.last_visit ? (
                    <>
                      {lastVisit(row)}
                      <span className="tabular ml-1.5 text-xs text-muted-foreground">{formatDate(row.last_visit)}</span>
                    </>
                  ) : (
                    <span className="text-muted-foreground">No visits yet</span>
                  )}
                </TableCell>
                <TableCell>
                  <div className="flex flex-wrap gap-1.5">
                    <ConsentBadges whatsapp={row.whatsapp_opt_in} marketing={row.marketing_opt_in} showNone />
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  );
}

function visitsLabel(visits: number): string {
  if (visits === 0) return "No visits yet";
  return visits === 1 ? "1 visit" : `${visits.toLocaleString("en-IN")} visits`;
}

function Avatar({ name, small = false }: { name: string; small?: boolean }) {
  return (
    <span
      aria-hidden
      className={
        small
          ? "flex size-8 shrink-0 items-center justify-center rounded-full bg-saffron/20 text-xs font-bold text-navy"
          : "flex size-10 shrink-0 items-center justify-center rounded-full bg-saffron/20 text-sm font-bold text-navy"
      }
    >
      {initials(name)}
    </span>
  );
}
