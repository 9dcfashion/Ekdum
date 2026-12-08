import { dishCount, fullAddress, outletSubtitle, telHref } from "./format";
import { countDishes } from "./filter";
import type { PublicMenu } from "./types";

/**
 * Search and link-preview text for `/m/{slug}`. Pure. Table pages (`?t=`) are never
 * indexed (the page sets noindex), so these only matter for the plain menu link.
 */

/** "Brew & Bun menu" — the page title (without the "· Sethly" suffix). */
export function menuTitle(menu: Pick<PublicMenu, "business">): string {
  return `${menu.business.name} menu`;
}

/** "Menu of Brew & Bun, Fatehpura, Udaipur: 24 dishes with prices. Veg and non-veg marked." */
export function menuDescription(menu: Pick<PublicMenu, "business" | "outlet" | "categories">): string {
  const where = outletSubtitle(menu.outlet, menu.business.name);
  const count = countDishes(menu.categories);
  const head = `Menu of ${menu.business.name}${where ? `, ${where}` : ""}`;
  if (count === 0) return `${head}.`;
  const marked = menu.categories.some((c) => c.dishes.some((d) => d.food_type));
  return `${head}: ${dishCount(count)} with prices.${marked ? " Veg and non-veg marked." : ""}`;
}

/** schema.org Restaurant data for search engines (only facts the menu already shows). */
export function restaurantJsonLd(menu: Pick<PublicMenu, "business" | "outlet">, menuUrl: string): Record<string, unknown> {
  const { business, outlet } = menu;
  const address = fullAddress(outlet);
  const tel = telHref(outlet.phone);
  return {
    "@context": "https://schema.org",
    "@type": "Restaurant",
    name: business.name,
    url: menuUrl,
    hasMenu: menuUrl,
    ...(business.logo_url ? { logo: business.logo_url, image: business.logo_url } : {}),
    ...(tel ? { telephone: tel.slice("tel:".length) } : {}),
    ...(address
      ? {
          address: {
            "@type": "PostalAddress",
            streetAddress: [outlet.address_line1, outlet.address_line2].filter((p) => p && p.trim()).join(", ") || undefined,
            addressLocality: outlet.city || undefined,
            postalCode: outlet.pincode || undefined,
            addressCountry: "IN",
          },
        }
      : {}),
  };
}
