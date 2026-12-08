import { MapPin } from "lucide-react";
import { initials, outletSubtitle, readableTextOn, tableLabel } from "@/lib/public-menu/format";
import type { PublicMenuBusiness, PublicMenuOutlet, PublicTable } from "@/lib/public-menu/types";

/**
 * Top of the public menu: the restaurant's logo, name and where it is, plus a
 * "Table 7" badge when the page was opened from a table's QR code.
 */
export function MenuHeader({
  business,
  outlet,
  table,
  tableTokenInvalid = false,
}: {
  business: PublicMenuBusiness;
  outlet: PublicMenuOutlet;
  table: PublicTable | null;
  /** The URL named a table, but not one that is in use. */
  tableTokenInvalid?: boolean;
}) {
  const subtitle = outletSubtitle(outlet, business.name);
  const brand = business.brand_color;

  return (
    <header className="bg-background">
      <div className="h-1.5" style={{ backgroundColor: brand }} />
      <div className="mx-auto flex w-full max-w-4xl items-center gap-3 px-4 pt-5 pb-4">
        {business.logo_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={business.logo_url}
            alt={`${business.name} logo`}
            width={56}
            height={56}
            className="size-14 shrink-0 rounded-xl border bg-white object-contain"
          />
        ) : (
          <div
            aria-hidden
            className="flex size-14 shrink-0 items-center justify-center rounded-xl text-lg font-bold"
            style={{ backgroundColor: brand, color: readableTextOn(brand) }}
          >
            {initials(business.name)}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <h1 className="text-xl leading-tight font-bold text-balance sm:text-2xl">{business.name}</h1>
          {subtitle ? (
            <p className="mt-1 flex items-center gap-1 text-sm text-muted-foreground">
              <MapPin className="size-3.5 shrink-0" aria-hidden />
              <span className="min-w-0 truncate">{subtitle}</span>
            </p>
          ) : null}
        </div>
        {table ? (
          <p className="max-w-[40%] shrink-0 truncate rounded-full bg-navy px-3.5 py-2 text-sm font-bold text-white">
            <span className="sr-only">You are at </span>
            {tableLabel(table.name)}
          </p>
        ) : null}
      </div>
      {tableTokenInvalid ? (
        <div className="mx-auto w-full max-w-4xl px-4 pb-3">
          <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
            This table&apos;s QR code is not in use any more. You can still see the menu. Please tell our staff your table.
          </p>
        </div>
      ) : null}
    </header>
  );
}
