import { initials, readableTextOn } from "@/lib/public-menu/format";
import type { PublicOrderView } from "@/lib/public-order/types";

/** Top of the guest's order page: the restaurant's colour, logo and name, and the outlet. */
export function OrderHeader({ business, outlet }: Pick<PublicOrderView, "business" | "outlet">) {
  const brand = business.brand_color;
  const outletName = outlet.name.trim();
  return (
    <header className="bg-background">
      <div className="h-1.5" style={{ backgroundColor: brand }} />
      <div className="mx-auto flex w-full max-w-xl items-center gap-3 px-4 pt-4 pb-4">
        {business.logo_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={business.logo_url}
            alt={`${business.name} logo`}
            width={48}
            height={48}
            className="size-12 shrink-0 rounded-xl border bg-white object-contain"
          />
        ) : (
          <div
            aria-hidden
            className="flex size-12 shrink-0 items-center justify-center rounded-xl text-base font-bold"
            style={{ backgroundColor: brand, color: readableTextOn(brand) }}
          >
            {initials(business.name)}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-lg leading-tight font-bold">{business.name}</p>
          {outletName && outletName.toLowerCase() !== business.name.toLowerCase() ? (
            <p className="mt-0.5 truncate text-sm text-muted-foreground">{outletName}</p>
          ) : null}
        </div>
      </div>
    </header>
  );
}
