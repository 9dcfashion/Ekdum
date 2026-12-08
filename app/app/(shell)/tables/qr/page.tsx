import Link from "next/link";
import { Globe, QrCode, Store } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { PrintButton } from "@/components/tables/print-button";
import { Button } from "@/components/ui/button";
import { requirePage } from "@/lib/auth/context";
import { qrDataUrl } from "@/lib/invoices/qr";
import { param, type SearchParams } from "@/lib/list";
import { logoUrl } from "@/lib/storage";
import { displayMenuUrl, publicMenuUrl, tableMenuUrl } from "@/lib/tables/links";
import { tableLabel } from "@/lib/tables/names";
import { loadTableSetup } from "@/lib/tables/queries";
import { cn } from "@/lib/utils";
import { uuid } from "@/lib/validation/common";

export const metadata = { title: "Table QR codes" };

/** Cards on one printed A4 page (2 columns × 3 rows). */
const CARDS_PER_PAGE = 6;

/**
 * A4 sheet, six cards per page (2 × 3), dashed edges to cut along. Each page is its
 * own block that ends with a page break, so the layout does not depend on how a
 * browser splits a grid across pages. 3 × 86 mm + 2 × 5 mm gaps fits the 277 mm
 * between the 10 mm margins. The shell's sidebar, header and bottom bar are already
 * hidden in print (`no-print`).
 */
const PRINT_CSS = `
@page { size: A4 portrait; margin: 10mm; }
@media print {
  main { padding: 0 !important; max-width: none !important; }
  .qr-pages { display: block !important; }
  .qr-sheet { display: grid !important; grid-template-columns: repeat(2, minmax(0, 1fr)) !important; gap: 5mm !important; break-after: page; page-break-after: always; }
  .qr-sheet:last-child { break-after: auto; page-break-after: auto; }
  .qr-card { height: 86mm; padding: 4mm !important; border-radius: 0 !important; box-shadow: none !important; break-inside: avoid; page-break-inside: avoid; }
  .qr-card .qr-biz { font-size: 11pt; }
  .qr-card .qr-outlet { font-size: 8pt; }
  .qr-card .qr-name { font-size: 22pt; margin-top: 2mm; }
  .qr-card .qr-area { font-size: 7pt; }
  .qr-card .qr-img { width: 40mm; height: 40mm; margin: 2mm 0; }
  .qr-card .qr-cta { font-size: 10pt; }
  .qr-card .qr-url { font-size: 6.5pt; }
}
.qr-card, .qr-card * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
`;

interface Card {
  key: string;
  title: string;
  area: string | null;
  qr: string | null;
  cta: string;
}

function QrCard({ card, businessName, outletName, logo, url }: { card: Card; businessName: string; outletName: string | null; logo: string | null; url: string }) {
  return (
    <article className="qr-card flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-zinc-300 bg-white p-5 text-center text-navy shadow-sm">
      <div className="flex max-w-full items-center justify-center gap-2">
        {logo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={logo} alt="" className="size-7 shrink-0 rounded object-contain" />
        ) : null}
        <p className="qr-biz truncate text-base font-bold leading-tight">{businessName}</p>
      </div>
      {outletName ? <p className="qr-outlet truncate text-xs text-zinc-500">{outletName}</p> : null}
      <p className="qr-name mt-3 max-w-full truncate text-3xl font-extrabold tracking-tight">{card.title}</p>
      {card.area ? <p className="qr-area text-[11px] font-medium tracking-wide text-zinc-500 uppercase">{card.area}</p> : null}
      {card.qr ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={card.qr} alt={`QR code for ${card.title}`} className="qr-img my-3 size-44" />
      ) : (
        <div className="qr-img my-3 flex size-44 items-center justify-center rounded border text-xs text-zinc-500">QR code could not be made</div>
      )}
      <p className="qr-cta inline-flex items-center gap-1.5 rounded-full bg-saffron px-3.5 py-1 text-sm font-bold text-navy">{card.cta}</p>
      <p className="qr-url mt-2 max-w-full truncate text-[10px] text-zinc-400">{url}</p>
    </article>
  );
}

export default async function TableQrPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await requirePage("tables.manage");
  const sp = await searchParams;
  const outletParam = param(sp, "outlet");
  const outlet = (outletParam ? ctx.outlets.find((o) => o.id === outletParam) : undefined) ?? ctx.outlet;
  const canSettings = ctx.can("settings.manage");
  const outletQuery = outletParam && outlet && outlet.id === outletParam ? `outlet=${outlet.id}&` : "";

  if (!outlet || outlet.kind !== "restaurant") {
    return (
      <>
        <PageHeader title="Table QR codes" backHref="/app/tables" />
        <EmptyState
          icon={Store}
          title={outlet ? `${outlet.name} is set up as a shop` : "No outlet selected"}
          description="Table QR codes are for restaurant and café outlets. Turn on restaurant mode for the outlet first."
          action={
            outlet && canSettings ? (
              <Button asChild>
                <Link href={`/app/settings/restaurant#outlet-${outlet.id}`}>Open restaurant settings</Link>
              </Button>
            ) : undefined
          }
        />
      </>
    );
  }

  const slug = outlet.public_slug;
  if (!outlet.menu_public || !slug) {
    return (
      <>
        <PageHeader title="Table QR codes" description={outlet.name} backHref="/app/tables" />
        <section className="max-w-2xl rounded-xl border bg-card p-4 sm:p-5">
          <div className="flex items-start gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-saffron/15 text-[#b85f00]">
              <Globe className="size-5" aria-hidden />
            </span>
            <div className="min-w-0">
              <h2 className="font-semibold">Put your menu online first</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                A table QR code opens your menu on the guest&apos;s phone, so the menu must be online before you print.
              </p>
              <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm">
                {!slug ? <li>Choose a web address for the menu, for example your café&apos;s name.</li> : null}
                {!outlet.menu_public ? <li>Switch on &ldquo;Show my menu online&rdquo;.</li> : null}
                <li>Save, then come back here to print.</li>
              </ol>
              <p className="mt-3 text-sm text-muted-foreground">
                {canSettings ? (
                  <>Both are in Settings → Restaurant, under {outlet.name}.</>
                ) : (
                  <>Ask the owner to do this in Settings → Restaurant.</>
                )}
              </p>
              {canSettings ? (
                <Button asChild className="mt-4 h-11 sm:h-10">
                  <Link href={`/app/settings/restaurant#outlet-${outlet.id}`}>Open restaurant settings</Link>
                </Button>
              ) : null}
            </div>
          </div>
        </section>
      </>
    );
  }

  const tableParam = param(sp, "table");
  const areaParam = param(sp, "area");
  const setup = await loadTableSetup(ctx, outlet.id);
  const areaName = new Map(setup.areas.map((a) => [a.id, a.name]));

  let tables = setup.tables.filter((t) => t.is_active);
  let heading = "All tables";
  if (tableParam) {
    // One table, even one that is switched off (to print it before switching it on).
    tables = uuid.safeParse(tableParam).success ? setup.tables.filter((t) => t.id === tableParam) : [];
    heading = tables[0] ? tableLabel(tables[0].name) : "Table not found";
  } else if (areaParam === "none") {
    tables = tables.filter((t) => t.area_id === null || !areaName.has(t.area_id));
    heading = "Tables without an area";
  } else if (areaParam && areaName.has(areaParam)) {
    tables = tables.filter((t) => t.area_id === areaParam);
    heading = areaName.get(areaParam) ?? heading;
  }
  const showCounter = !tableParam && !areaParam;

  const businessName = ctx.business.trade_name || ctx.business.legal_name;
  const outletName = outlet.name.trim().toLowerCase() === businessName.trim().toLowerCase() ? null : outlet.name;
  const logo = logoUrl(ctx.business.logo_path);
  const menuUrl = displayMenuUrl(slug);
  const tableCta = outlet.qr_ordering === "off" ? "Scan for our menu" : "Scan for menu & order";
  const counterCta = outlet.online_ordering ? "Scan for menu & order" : "Scan for our menu";

  const cards: Card[] = await Promise.all(
    tables.map(async (t) => ({
      key: t.id,
      title: tableLabel(t.name),
      area: t.area_id ? (areaName.get(t.area_id) ?? null) : null,
      qr: await qrDataUrl(tableMenuUrl(slug, t.qr_token), 480),
      cta: tableCta,
    })),
  );
  if (showCounter) {
    cards.push({ key: "counter", title: "Counter / takeaway", area: null, qr: await qrDataUrl(publicMenuUrl(slug), 480), cta: counterCta });
  }

  const hasLoose = setup.tables.some((t) => t.is_active && (t.area_id === null || !areaName.has(t.area_id)));
  const filters = [
    { key: "", label: "All", href: `/app/tables/qr${outletQuery ? `?${outletQuery.slice(0, -1)}` : ""}` },
    ...setup.areas.filter((a) => a.is_active).map((a) => ({ key: a.id, label: a.name, href: `/app/tables/qr?${outletQuery}area=${a.id}` })),
    ...(setup.areas.length > 0 && hasLoose ? [{ key: "none", label: "No area", href: `/app/tables/qr?${outletQuery}area=none` }] : []),
  ];
  const activeFilter = tableParam ? null : areaParam;
  const pages = Array.from({ length: Math.ceil(cards.length / CARDS_PER_PAGE) }, (_, i) =>
    cards.slice(i * CARDS_PER_PAGE, (i + 1) * CARDS_PER_PAGE),
  );
  const switchedOff = tableParam && tables[0] && !tables[0].is_active ? tables[0] : null;
  const noTables = showCounter && tables.length === 0;

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: PRINT_CSS }} />
      <div className="no-print">
        <PageHeader
          title="Table QR codes"
          description={`${outlet.name} · ${heading}`}
          backHref="/app/tables"
          actions={cards.length > 0 ? <PrintButton label={cards.length === 1 ? "Print" : `Print ${cards.length} codes`} /> : null}
        />
        {filters.length > 1 || tableParam ? (
          <nav aria-label="Which tables" className="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0">
            {filters.map((f) => (
              <Link
                key={f.key || "all"}
                href={f.href}
                aria-current={activeFilter === f.key ? "page" : undefined}
                className={cn(
                  "inline-flex h-10 shrink-0 items-center rounded-full border px-4 text-sm font-medium transition-colors",
                  activeFilter === f.key ? "border-navy bg-navy text-white" : "bg-background hover:bg-muted",
                )}
              >
                {f.label}
              </Link>
            ))}
          </nav>
        ) : null}
        {switchedOff ? (
          <p className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-900">
            {tableLabel(switchedOff.name)} is switched off, so its QR code does not open the menu yet. Switch the table on under Tables &amp; QR
            before guests use it.
          </p>
        ) : null}
        {noTables ? (
          <p className="mb-4 rounded-xl border bg-muted/30 p-3.5 text-sm text-muted-foreground">
            {setup.tables.length === 0 ? "No tables yet" : "Every table is switched off"}, so there is only the counter code.{" "}
            <Link href="/app/tables" className="font-medium text-foreground underline underline-offset-2">
              {setup.tables.length === 0 ? "Add your tables" : "Switch tables on"}
            </Link>{" "}
            to print a code for each one.
          </p>
        ) : null}
        {cards.length > 0 ? (
          <p className="mb-4 text-sm text-muted-foreground">
            {cards.length} {cards.length === 1 ? "card" : "cards"} on {pages.length} A4 {pages.length === 1 ? "page" : "pages"}, six to a page.
            Cut along the dashed lines; laminate them or slide them into table stands. In the print window, keep Scale at 100% and switch
            off &ldquo;Headers and footers&rdquo;.
          </p>
        ) : null}
      </div>

      {cards.length === 0 ? (
        <EmptyState
          className="no-print"
          icon={QrCode}
          title={tableParam ? "This table was not found" : "No tables to print"}
          description="Add your tables first. Each one gets its own QR code."
          action={
            <Button asChild>
              <Link href="/app/tables">Go to tables</Link>
            </Button>
          }
        />
      ) : (
        <div className="qr-pages grid gap-4">
          {pages.map((page, i) => (
            <div key={i} className="qr-sheet grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {page.map((card) => (
                <QrCard key={card.key} card={card} businessName={businessName} outletName={outletName} logo={logo} url={menuUrl} />
              ))}
            </div>
          ))}
        </div>
      )}
    </>
  );
}
