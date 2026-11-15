/** Shared copy and link lists for the public marketing pages. */
export const SITE_NAME = "Sethly";
export const SITE_TITLE = "Sethly: run your whole shop from one panel";
export const SITE_DESCRIPTION =
  "Sethly puts your whole shop on one simple panel: GST billing, stock, purchases, staff, courier parcels and today's sales, on your phone, tablet or computer. Shopify, website orders and Google reviews are coming next. Made by Nine Agents.";

export const NAV_LINKS = [
  { href: "/#story", label: "How it works" },
  { href: "/#panel", label: "Features" },
  { href: "/#next", label: "Coming soon" },
  { href: "/#pricing", label: "Pricing" },
  { href: "/#faq", label: "FAQ" },
] as const;

export const LEGAL_LINKS = [
  { href: "/about", label: "About" },
  { href: "/privacy", label: "Privacy" },
  { href: "/terms", label: "Terms" },
  { href: "/refund-policy", label: "Refund policy" },
] as const;

/** Paths listed in the sitemap. */
export const PUBLIC_PATHS = ["/", "/about", "/privacy", "/terms", "/refund-policy", "/login", "/signup"] as const;
