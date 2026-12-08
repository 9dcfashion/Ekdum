import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { Clock } from "lucide-react";
import { JsonLd } from "@/components/marketing/json-ld";
import { MenuBrowser } from "@/components/public-menu/menu-browser";
import { MenuFooter } from "@/components/public-menu/menu-footer";
import { MenuHeader } from "@/components/public-menu/menu-header";
import { MenuMessage } from "@/components/public-menu/menu-message";
import { OrderingMenu } from "@/components/public-order/ordering-menu";
import { absoluteUrl } from "@/lib/env";
import { chargesGst } from "@/lib/public-menu/format";
import { loadPublicMenuPage } from "@/lib/public-menu/load";
import { menuDescription, menuTitle, restaurantJsonLd } from "@/lib/public-menu/seo";
import { hasTableParam, isMenuSlug, paramString, tableTokenParam, type SearchParamValue } from "@/lib/public-menu/validate";
import { orderingMode } from "@/lib/public-order/rules";
import { cn } from "@/lib/utils";

// Sold-out dishes and prices change during service: always render fresh.
export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, SearchParamValue>>;
};

/** Table links carry the table's QR secret: they must never be indexed or cached by search engines. */
const NO_INDEX: Metadata["robots"] = { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } };

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const tablePage = hasTableParam(sp.t);
  // Shared with the page through React's cache: one rate-limit hit and one load per request.
  const page = await loadPublicMenuPage(slug, paramString(sp.t));
  if (page.status !== "ok") {
    return { title: { absolute: "Menu" }, robots: NO_INDEX, referrer: "no-referrer" };
  }
  const title = menuTitle(page.menu);
  const description = menuDescription(page.menu);
  const path = `/m/${page.menu.outlet.slug}`;
  return {
    title: { absolute: title },
    description,
    // Table links point search engines at the plain menu.
    alternates: { canonical: path },
    robots: tablePage ? NO_INDEX : { index: true, follow: true },
    referrer: "no-referrer",
    openGraph: { title, description, url: path, type: "website", siteName: page.menu.business.name, locale: "en_IN" },
  };
}

export default async function PublicMenuPage({ params, searchParams }: Props) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const table = paramString(sp.t);
  // Menu addresses are lower case; someone typing "/m/Brew-And-Bun" still gets there.
  const lower = slug.toLowerCase();
  if (lower !== slug && isMenuSlug(lower)) {
    permanentRedirect(`/m/${lower}${table ? `?t=${encodeURIComponent(table)}` : ""}`);
  }
  const page = await loadPublicMenuPage(slug, table);

  if (page.status === "rate_limited") {
    return (
      <MenuMessage icon={Clock} title="Too many requests">
        This menu was opened too many times in a short while. Please wait a minute and try again.
      </MenuMessage>
    );
  }
  if (page.status === "not_found") notFound();

  const { menu, tableTokenInvalid } = page;
  const tablePage = hasTableParam(sp.t);
  // Guests order when the table QR matches and table ordering is on, or on the plain menu with
  // online ordering on. Otherwise the menu stays view-only.
  const ordering = orderingMode(menu.outlet, tableTokenParam(table), page.table);
  const charges = chargesGst(menu.business.gst_scheme);

  return (
    // Room at the bottom for the cart bar.
    <main className={cn("min-h-dvh flex-1 bg-canvas", ordering.kind !== "off" && "pb-24")}>
      {tablePage ? null : <JsonLd data={restaurantJsonLd(menu, absoluteUrl(`/m/${menu.outlet.slug}`))} />}
      <MenuHeader business={menu.business} outlet={menu.outlet} table={page.table} tableTokenInvalid={tableTokenInvalid} />
      {ordering.kind === "off" ? (
        <MenuBrowser categories={menu.categories} addOnGroups={menu.add_on_groups} chargesGst={charges} />
      ) : (
        <OrderingMenu
          slug={menu.outlet.slug}
          mode={ordering}
          qrOrdering={menu.outlet.qr_ordering}
          categories={menu.categories}
          addOnGroups={menu.add_on_groups}
          chargesGst={charges}
          serviceChargePercent={menu.outlet.service_charge_percent}
        />
      )}
      <MenuFooter menu={menu} />
    </main>
  );
}
