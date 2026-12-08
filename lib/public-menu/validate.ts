/**
 * Cheap shape checks for the public menu's URL parts, done before any rate limit or
 * database query so junk never reaches Postgres. Pure, shared by server and client.
 */

/** `/m/{slug}`: what an outlet's `public_slug` can look like (the database check is stricter). */
export const MENU_SLUG_PATTERN = /^[a-z0-9-]{3,60}$/;

/** `?t={qr_token}`: a table's QR secret, 64 hex characters (`public.random_token()` / `newQrToken()`). */
export const TABLE_TOKEN_PATTERN = /^[0-9a-f]{64}$/;

export function isMenuSlug(value: unknown): value is string {
  return typeof value === "string" && MENU_SLUG_PATTERN.test(value);
}

export function isTableToken(value: unknown): value is string {
  return typeof value === "string" && TABLE_TOKEN_PATTERN.test(value);
}

/** A search-params value as Next hands it over. */
export type SearchParamValue = string | string[] | undefined;

/**
 * One search-params value as a plain string (or null when absent). A repeated `?t=a&t=b`
 * becomes "a,b", which is never a valid token. Being a string, it also works as a key for
 * React's `cache`.
 */
export function paramString(value: SearchParamValue): string | null {
  if (value === undefined) return null;
  return Array.isArray(value) ? value.join(",") : value;
}

export type TableTokenParam = { kind: "none" } | { kind: "invalid" } | { kind: "token"; token: string };

/**
 * The table token from `?t=`: none, present but impossible (wrong shape, repeated), or a
 * token worth looking up. Never trims or changes case: a token is compared exactly.
 */
export function tableTokenParam(value: string | null | undefined): TableTokenParam {
  if (value === undefined || value === null || value === "") return { kind: "none" };
  if (!isTableToken(value)) return { kind: "invalid" };
  return { kind: "token", token: value };
}

/** True when the URL names a table at all (valid or not): such pages must never be indexed. */
export function hasTableParam(value: SearchParamValue): boolean {
  return value !== undefined;
}
