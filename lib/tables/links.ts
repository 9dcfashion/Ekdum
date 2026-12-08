import { absoluteUrl } from "@/lib/env";

/**
 * Public addresses of a restaurant outlet. The menu lives at `/m/{slug}`; a table's
 * QR code adds `?t={qr_token}` so the menu knows which table is ordering.
 */

export function publicMenuPath(slug: string): string {
  return `/m/${slug}`;
}

export function tableMenuPath(slug: string, qrToken: string): string {
  return `/m/${slug}?t=${encodeURIComponent(qrToken)}`;
}

export function publicMenuUrl(slug: string): string {
  return absoluteUrl(publicMenuPath(slug));
}

export function tableMenuUrl(slug: string, qrToken: string): string {
  return absoluteUrl(tableMenuPath(slug, qrToken));
}

/** "sethly.in/m/brew-and-bun": the menu address without the scheme, for print and small screens. */
export function displayMenuUrl(slug: string): string {
  return publicMenuUrl(slug).replace(/^https?:\/\//, "");
}
