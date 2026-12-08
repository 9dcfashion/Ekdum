import "server-only";
import { randomBytes } from "node:crypto";

/** Same shape the `dining_tables.qr_token` check (and every public token) allows. */
export const QR_TOKEN_PATTERN = /^[A-Za-z0-9_-]{32,128}$/;

/**
 * A new secret for a table's QR code: 64 hex characters from the OS random source,
 * like `public.random_token()`. Made on the server only.
 */
export function newQrToken(): string {
  return randomBytes(32).toString("hex");
}
