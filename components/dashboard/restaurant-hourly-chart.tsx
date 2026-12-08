"use client";

import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatINR } from "@/lib/money";
import { formatCompactINR } from "@/lib/reports/format";
import { busiestHour, hourLabel, hourRangeLabel, type HourPoint } from "@/lib/reports/restaurant-dashboard";

function HourTooltip({
  active,
  payload,
  dayLabel,
  lastWeekLabel,
}: {
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: HourPoint }>;
  dayLabel: string;
  lastWeekLabel: string;
}) {
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;
  return (
    <div className="rounded-lg border bg-popover px-2.5 py-1.5 text-xs text-popover-foreground shadow-md">
      <p className="text-muted-foreground">{hourRangeLabel(point.hour)}</p>
      <p className="tabular text-sm font-medium">
        {dayLabel}: {formatINR(point.total_paise)}
      </p>
      <p className="tabular text-muted-foreground">
        {point.bill_count} {point.bill_count === 1 ? "bill" : "bills"}
      </p>
      <p className="tabular text-muted-foreground">
        {lastWeekLabel}: {formatINR(point.last_week_paise)}
      </p>
    </div>
  );
}

/**
 * Sales per hour of the day as bars, with the same weekday last week as a thin
 * grey line on the same rupee axis. `data` is already trimmed to the hours worth
 * showing (see chartHours).
 */
export function RestaurantHourlyChart({
  data,
  dayLabel,
  lastWeekLabel,
}: {
  data: HourPoint[];
  /** "Today" or the date shown. */
  dayLabel: string;
  /** "Last Tuesday". */
  lastWeekLabel: string;
}) {
  const total = data.reduce((sum, d) => sum + d.total_paise, 0);
  const best = busiestHour(data);
  const summary =
    `Sales by hour, ${dayLabel.toLowerCase()}: ${formatINR(total)} in total.` +
    (best ? ` Busiest hour ${hourRangeLabel(best.hour)} with ${formatINR(best.total_paise)}.` : "");
  const axis = { fontSize: 11, fill: "var(--muted-foreground)" };

  return (
    <figure className="m-0">
      <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-hidden>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-[3px] bg-[var(--chart-1)]" />
          {dayLabel}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0.5 w-3.5 rounded-full bg-[var(--muted-foreground)] opacity-70" />
          {lastWeekLabel}
        </span>
      </div>
      {/* Fixed height so the page does not jump while the chart mounts. */}
      <div className="h-56 w-full sm:h-64" role="img" aria-label={summary}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barCategoryGap="18%">
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis
              dataKey="hour"
              tickFormatter={hourLabel}
              tick={axis}
              tickLine={false}
              axisLine={{ stroke: "var(--border)" }}
              interval="preserveStartEnd"
              minTickGap={14}
            />
            <YAxis tickFormatter={formatCompactINR} tick={axis} tickLine={false} axisLine={false} width={52} allowDecimals={false} />
            <Tooltip
              content={<HourTooltip dayLabel={dayLabel} lastWeekLabel={lastWeekLabel} />}
              cursor={{ fill: "var(--muted)", opacity: 0.6 }}
            />
            <Bar dataKey="total_paise" name={dayLabel} fill="var(--chart-1)" radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
            <Line
              dataKey="last_week_paise"
              name={lastWeekLabel}
              type="linear"
              stroke="var(--muted-foreground)"
              strokeOpacity={0.7}
              strokeWidth={2}
              dot={false}
              activeDot={{ r: 4, stroke: "var(--card)", strokeWidth: 2, fill: "var(--muted-foreground)" }}
              isAnimationActive={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <table className="sr-only">
        <caption>Sales by hour</caption>
        <thead>
          <tr>
            <th scope="col">Hour</th>
            <th scope="col">{dayLabel}</th>
            <th scope="col">Bills</th>
            <th scope="col">{lastWeekLabel}</th>
          </tr>
        </thead>
        <tbody>
          {data.map((d) => (
            <tr key={d.hour}>
              <th scope="row">{hourRangeLabel(d.hour)}</th>
              <td>{formatINR(d.total_paise)}</td>
              <td>{d.bill_count}</td>
              <td>{formatINR(d.last_week_paise)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
