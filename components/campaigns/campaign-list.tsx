import Link from "next/link";
import { MobileList, MobileListItem } from "@/components/shared/mobile-list";
import { StatusBadge } from "@/components/shared/status-badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { audienceLabel, CAMPAIGN_STATE, deliveryLabel } from "@/lib/campaigns/format";
import type { CampaignListRow } from "@/lib/campaigns/types";
import { formatDateTime } from "@/lib/dates";
import { formatINR } from "@/lib/money";

/** Offers sent: cards on phones, a table from `md` up. Each row opens the offer. */
export function CampaignList({ rows, outletCount }: { rows: CampaignListRow[]; outletCount: number }) {
  return (
    <>
      <MobileList label="Offers">
        {rows.map((row) => {
          const state = CAMPAIGN_STATE[row.state];
          return (
            <MobileListItem
              key={row.id}
              href={`/app/campaigns/${row.id}`}
              title={row.name}
              subtitle={audienceLabel(row, outletCount)}
              value={formatINR(row.sales_paise)}
              valueHint={`${row.came_back.toLocaleString("en-IN")} came back`}
              badges={<StatusBadge label={state.label} tone={state.tone} />}
              details={[
                { label: "Sent", value: formatDateTime(row.created_at) },
                { label: "Messages", value: deliveryLabel(row) },
              ]}
            />
          );
        })}
      </MobileList>

      <div className="hidden overflow-x-auto rounded-xl border bg-card md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Offer</TableHead>
              <TableHead>Sent</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Guests</TableHead>
              <TableHead className="text-right">Delivered</TableHead>
              <TableHead className="text-right">Came back</TableHead>
              <TableHead className="text-right">Sales from them</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => {
              const state = CAMPAIGN_STATE[row.state];
              return (
                <TableRow key={row.id}>
                  <TableCell className="max-w-72">
                    <Link href={`/app/campaigns/${row.id}`} className="block truncate font-medium hover:text-primary hover:underline">
                      {row.name}
                    </Link>
                    <span className="block truncate text-xs text-muted-foreground">{audienceLabel(row, outletCount)}</span>
                  </TableCell>
                  <TableCell className="tabular whitespace-nowrap">{formatDateTime(row.created_at)}</TableCell>
                  <TableCell>
                    <StatusBadge label={state.label} tone={state.tone} />
                  </TableCell>
                  <TableCell className="tabular text-right">{row.recipients.toLocaleString("en-IN")}</TableCell>
                  <TableCell className="tabular text-right whitespace-nowrap">
                    {row.sent.toLocaleString("en-IN")}
                    {row.failed > 0 ? <span className="ml-1.5 text-xs text-red-700">{row.failed.toLocaleString("en-IN")} failed</span> : null}
                    {row.waiting > 0 ? (
                      <span className="ml-1.5 text-xs text-muted-foreground">{row.waiting.toLocaleString("en-IN")} waiting</span>
                    ) : null}
                  </TableCell>
                  <TableCell className="tabular text-right">{row.came_back.toLocaleString("en-IN")}</TableCell>
                  <TableCell className="tabular text-right whitespace-nowrap">{formatINR(row.sales_paise)}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </>
  );
}
