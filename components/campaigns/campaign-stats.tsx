import { CAME_BACK_DAYS } from "@/lib/campaigns/text";
import type { CampaignFigures } from "@/lib/campaigns/types";
import { formatDate } from "@/lib/dates";
import { formatINR } from "@/lib/money";
import { cn } from "@/lib/utils";

/** The figures of one offer as tiles: two columns on phones, five from `lg` up. */
export function CampaignStats({ figures }: { figures: CampaignFigures }) {
  const n = (v: number) => v.toLocaleString("en-IN");
  const windowEnd = figures.window_ends_at ? formatDate(figures.window_ends_at) : null;

  return (
    <section aria-label="How the offer did" className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
      <Tile label="Sent" value={n(figures.sent)} hint={`of ${n(figures.recipients)} guests`} />
      <Tile
        label="Waiting"
        value={n(figures.waiting)}
        hint={
          figures.withdrawn > 0 ? `${n(figures.withdrawn)} stopped before sending` : figures.waiting > 0 ? "going out now" : "all handled"
        }
      />
      <Tile label="Failed" value={n(figures.failed)} hint="not on WhatsApp, or blocked" tone={figures.failed > 0 ? "red" : undefined} />
      <Tile
        label="Came back"
        value={n(figures.came_back)}
        hint={windowEnd ? `${figures.window_open ? "counting till" : `within ${CAME_BACK_DAYS} days, till`} ${windowEnd}` : `within ${CAME_BACK_DAYS} days`}
        tone="green"
      />
      <Tile
        label="Sales from them"
        value={formatINR(figures.sales_paise)}
        hint={`${n(figures.came_back_bills)} ${figures.came_back_bills === 1 ? "bill" : "bills"}`}
        className="col-span-2 sm:col-span-1"
      />
    </section>
  );
}

function Tile({
  label,
  value,
  hint,
  tone,
  className,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: "green" | "red";
  className?: string;
}) {
  return (
    <div className={cn("rounded-xl border bg-card p-3 sm:p-4", className)}>
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p
        className={cn(
          "tabular mt-1 text-xl font-semibold",
          tone === "green" && "text-emerald-700",
          tone === "red" && "text-red-700",
        )}
      >
        {value}
      </p>
      {hint ? <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}
