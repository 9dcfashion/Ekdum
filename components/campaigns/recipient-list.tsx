import Link from "next/link";
import { MobileList, MobileListItem } from "@/components/shared/mobile-list";
import { StatusBadge } from "@/components/shared/status-badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { RECIPIENT_STATUS } from "@/lib/campaigns/format";
import type { CampaignRecipientRow } from "@/lib/campaigns/types";
import { formatDateTime } from "@/lib/dates";

/**
 * Who an offer went to. Phones are always masked; names (and the link to the
 * guest's profile) only for staff who may see guests.
 */
export function RecipientList({ rows, showEmail }: { rows: CampaignRecipientRow[]; showEmail: boolean }) {
  const label = (row: CampaignRecipientRow) => row.name ?? "Guest";
  const href = (row: CampaignRecipientRow) => (row.customer_id ? `/app/guests/${row.customer_id}` : undefined);

  return (
    <>
      <MobileList label="Guests who got this offer">
        {rows.map((row) => {
          const status = RECIPIENT_STATUS[row.status];
          return (
            <MobileListItem
              key={row.id}
              href={href(row)}
              title={label(row)}
              subtitle={<span className="tabular">{row.phone}</span>}
              badges={<Badges row={row} />}
              value={<StatusBadge label={status.label} tone={status.tone} />}
              details={[
                ...(row.sent_at ? [{ label: "Sent", value: formatDateTime(row.sent_at) }] : []),
                ...(row.error ? [{ label: "Why it failed", value: row.error }] : []),
                ...(showEmail && row.email_status ? [{ label: "Email", value: RECIPIENT_STATUS[row.email_status].label }] : []),
              ]}
            />
          );
        })}
      </MobileList>

      <div className="hidden overflow-x-auto rounded-xl border bg-card md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Guest</TableHead>
              <TableHead>Phone</TableHead>
              <TableHead>WhatsApp</TableHead>
              {showEmail ? <TableHead>Email</TableHead> : null}
              <TableHead>Sent</TableHead>
              <TableHead>After the offer</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => {
              const status = RECIPIENT_STATUS[row.status];
              const link = href(row);
              return (
                <TableRow key={row.id}>
                  <TableCell className="max-w-60 font-medium">
                    {link ? (
                      <Link href={link} className="block truncate hover:text-primary hover:underline">
                        {label(row)}
                      </Link>
                    ) : (
                      <span className="text-muted-foreground">{label(row)}</span>
                    )}
                  </TableCell>
                  <TableCell className="tabular whitespace-nowrap">{row.phone}</TableCell>
                  <TableCell className="max-w-64">
                    <StatusBadge label={status.label} tone={status.tone} />
                    {row.error ? <span className="mt-1 block truncate text-xs text-red-700">{row.error}</span> : null}
                  </TableCell>
                  {showEmail ? (
                    <TableCell>
                      {row.email_status ? (
                        <StatusBadge label={RECIPIENT_STATUS[row.email_status].label} tone={RECIPIENT_STATUS[row.email_status].tone} />
                      ) : (
                        <span className="text-muted-foreground">-</span>
                      )}
                    </TableCell>
                  ) : null}
                  <TableCell className="tabular whitespace-nowrap">
                    {row.sent_at ? formatDateTime(row.sent_at) : <span className="text-muted-foreground">-</span>}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1.5">
                      <Badges row={row} showNone />
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </>
  );
}

function Badges({ row, showNone = false }: { row: CampaignRecipientRow; showNone?: boolean }) {
  if (!row.came_back && !row.opted_out) return showNone ? <span className="text-muted-foreground">-</span> : null;
  return (
    <>
      {row.came_back ? <StatusBadge label="Came back" tone="green" /> : null}
      {row.opted_out ? <StatusBadge label="Stopped offers" tone="gray" /> : null}
    </>
  );
}
