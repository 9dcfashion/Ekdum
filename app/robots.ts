import type { MetadataRoute } from "next";
import { absoluteUrl } from "@/lib/env";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      // The restaurant menus (/m/{slug}) stay crawlable; table links (?t=) carry noindex.
      // Guest order status (/o/) and unsubscribe (/u/) links hold private tokens.
      disallow: ["/app", "/api", "/i", "/o/", "/u/", "/onboarding", "/auth", "/setup"],
    },
    sitemap: absoluteUrl("/sitemap.xml"),
  };
}
