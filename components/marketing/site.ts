/** Shared copy and link lists for the public marketing pages. */
export const SITE_NAME = "Sethly";
export const SITE_TITLE = "Sethly: simple GST billing, stock and sales for Indian shops";
export const SITE_DESCRIPTION =
  "Sethly is the simple way to run your shop: GST bills in seconds, stock that updates itself, purchase bills, staff logins and today's sales, on your phone, tablet or computer. Powered by NineAgents.";

export const NAV_LINKS = [
  { href: "/#features", label: "Features" },
  { href: "/#how-it-works", label: "How it works" },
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
