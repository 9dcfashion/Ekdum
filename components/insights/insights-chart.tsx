"use client";

import { CartesianGrid, LabelList, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis } from "recharts";
import { INSIGHT_GROUPS, formatMargin, formatPerDay, insightGroup, marginDomain, perDayDomain, type InsightPoint } from "@/lib/insights/menu";
import { formatINR } from "@/lib/money";

function PointTooltip({ active, payload }: { active?: boolean; payload?: ReadonlyArray<{ payload?: InsightPoint }> }) {
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;
  const group = insightGroup(point.class);
  return (
    <div className="max-w-56 rounded-lg border bg-popover px-2.5 py-1.5 text-xs text-popover-foreground shadow-md">
      <p className="text-sm font-medium">{point.name}</p>
      <p className="flex items-center gap-1.5 text-muted-foreground">
        <span className="size-2 rounded-full" style={{ background: group.color }} aria-hidden />
        {group.title}
      </p>
      <p className="tabular mt-1">
        {formatPerDay(point.x)} a day · margin {formatMargin(point.y)}
      </p>
      <p className="tabular text-muted-foreground">{formatINR(point.sales_paise)} before GST</p>
    </div>
  );
}

/**
 * Menu engineering chart: each dish is a dot, sold per day across and margin up,
 * with dashed lines at the menu's averages. Top right = stars, top left = good
 * money but slow, bottom right = popular but low profit, bottom left = neither.
 * The page hides it on phones and shows the group lists instead.
 */
export function InsightsChart({
  points,
  avgPerDay,
  avgMargin,
}: {
  points: InsightPoint[];
  avgPerDay: number | null;
  avgMargin: number | null;
}) {
  const xDomain = perDayDomain(points.map((p) => p.x));
  const yDomain = marginDomain(points.map((p) => p.y));
  const axis = { fontSize: 11, fill: "var(--muted-foreground)" };
  const groups = INSIGHT_GROUPS.map((g) => ({ ...g, points: points.filter((p) => p.class === g.key) })).filter((g) => g.points.length > 0);
  const summary =
    `Dishes by portions sold a day and margin. ` +
    (avgPerDay !== null ? `Average ${formatPerDay(avgPerDay)} a day` : "") +
    (avgMargin !== null ? `, average margin ${formatMargin(avgMargin)}. ` : ". ") +
    groups.map((g) => `${g.title}: ${g.points.map((p) => p.name).join(", ")}`).join(". ");

  return (
    <figure className="m-0">
      <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-hidden>
        {INSIGHT_GROUPS.map((g) => (
          <span key={g.key} className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-full" style={{ background: g.color }} />
            {g.title}
          </span>
        ))}
        <span className="inline-flex items-center gap-1.5">
          <span className="w-4 border-t-2 border-dashed border-[var(--muted-foreground)]" />
          Menu average
        </span>
      </div>
      {/* Fixed height so the page does not jump while the chart mounts. */}
      <div className="h-80 w-full lg:h-96" role="img" aria-label={summary}>
        <ResponsiveContainer width="100%" height="100%">
          <ScatterChart margin={{ top: 20, right: 24, bottom: 20, left: 4 }}>
            <CartesianGrid stroke="var(--border)" />
            <XAxis
              type="number"
              dataKey="x"
              name="Sold a day"
              domain={xDomain}
              tickFormatter={(v: number) => formatPerDay(v)}
              tick={axis}
              tickLine={false}
              axisLine={{ stroke: "var(--border)" }}
              label={{ value: "Sold a day →", position: "insideBottom", offset: -12, fontSize: 11, fill: "var(--muted-foreground)" }}
            />
            <YAxis
              type="number"
              dataKey="y"
              name="Margin"
              domain={yDomain}
              tickFormatter={(v: number) => `${v}%`}
              tick={axis}
              tickLine={false}
              axisLine={false}
              width={44}
              label={{ value: "Margin →", angle: -90, position: "insideLeft", offset: 12, fontSize: 11, fill: "var(--muted-foreground)" }}
            />
            {/* Every dot the same size: r ≈ 5 px. */}
            <ZAxis range={[80, 80]} />
            {avgPerDay !== null ? (
              <ReferenceLine x={avgPerDay} stroke="var(--muted-foreground)" strokeDasharray="5 4" strokeOpacity={0.8} ifOverflow="extendDomain" />
            ) : null}
            {avgMargin !== null ? (
              <ReferenceLine y={avgMargin} stroke="var(--muted-foreground)" strokeDasharray="5 4" strokeOpacity={0.8} ifOverflow="extendDomain" />
            ) : null}
            <Tooltip content={<PointTooltip />} cursor={{ strokeDasharray: "3 3", stroke: "var(--border)" }} isAnimationActive={false} />
            {groups.map((g) => (
              <Scatter key={g.key} name={g.title} data={g.points} fill={g.color} stroke="var(--card)" strokeWidth={2} isAnimationActive={false}>
                <LabelList dataKey="label" position="top" offset={8} style={{ fontSize: 11, fill: "var(--foreground)" }} />
              </Scatter>
            ))}
          </ScatterChart>
        </ResponsiveContainer>
      </div>
      <figcaption className="mt-1 text-xs text-muted-foreground">
        Dashed lines are your menu&apos;s averages. Up and to the right is best. Tap or hover a dot for its numbers.
      </figcaption>
    </figure>
  );
}
