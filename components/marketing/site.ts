/** Shared copy and link lists for the public marketing pages. */
export const SITE_NAME = "Sethly";
export const SITE_TITLE = "Sethly: run your shop or café from one panel";
export const SITE_DESCRIPTION =
  "Sethly runs your shop or café from one simple panel: GST billing, stock, purchases, staff and today's sales, plus counter and table orders, a kitchen screen, a QR menu and guest rewards for cafés and quick-service restaurants. On your phone, tablet or computer. Made by Nine Agents.";

export const NAV_LINKS = [
  { href: "/restaurants", label: "For cafés" },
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
export const PUBLIC_PATHS = ["/", "/restaurants", "/about", "/privacy", "/terms", "/refund-policy", "/login", "/signup"] as const;
