/**
 * Web address of a restaurant outlet's public menu: `/m/{slug}`.
 * The rules match the `outlets.public_slug` check in the database:
 * 3 to 60 characters, lowercase letters and digits in words joined by single hyphens.
 * Pure, so the settings form and the server share it.
 */

export const SLUG_MIN_LENGTH = 3;
export const SLUG_MAX_LENGTH = 60;
export const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export function isValidSlug(value: string): boolean {
  return value.length >= SLUG_MIN_LENGTH && value.length <= SLUG_MAX_LENGTH && SLUG_PATTERN.test(value);
}

/** Cut a slug to `max` characters, at a word boundary when that keeps it long enough. Never ends in a hyphen. */
function cutSlug(slug: string, max: number): string {
  if (slug.length <= max) return slug;
  const cut = slug.slice(0, max);
  // The cut already ends a whole word.
  if (slug[max] === "-") return cut.replace(/-+$/, "");
  const lastHyphen = cut.lastIndexOf("-");
  return (lastHyphen >= SLUG_MIN_LENGTH ? cut.slice(0, lastHyphen) : cut).replace(/-+$/, "");
}

/**
 * "Brew & Bun Café!" → "brew-and-bun-cafe". Accents are dropped, "&" becomes "and",
 * apostrophes disappear ("Mama's" → "mamas"), everything else separates words.
 * Can return "" (for example for a name written only in Devanagari).
 */
export function slugify(text: string, max = SLUG_MAX_LENGTH): string {
  const slug = text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’‘`]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cutSlug(slug, max);
}

/** Words that say nothing about which outlet it is ("Main Shop", "Outlet 1"), left out of a suggestion. */
const GENERIC_OUTLET_WORDS = new Set([
  "main",
  "shop",
  "store",
  "outlet",
  "branch",
  "cafe",
  "restaurant",
  "head",
  "office",
  "counter",
  "kitchen",
  "the",
  "our",
  "1",
  "one",
  "first",
]);

/**
 * A web address for an outlet's menu: the business name, plus what is special in the
 * outlet's name ("Andheri Branch" → "andheri"). Generic outlet names and words already
 * in the business name are left out. Always valid (falls back to "menu").
 */
export function suggestSlug(businessName: string, outletName?: string | null): string {
  const base = slugify(businessName);
  const baseWords = new Set(base.split("-"));
  const extra = slugify(outletName ?? "")
    .split("-")
    .filter((word) => word && !GENERIC_OUTLET_WORDS.has(word) && !baseWords.has(word))
    .join("-");

  let slug: string;
  if (!extra) {
    slug = base;
  } else {
    // Keep the outlet part: shorten the business part first.
    const room = SLUG_MAX_LENGTH - extra.length - 1;
    const head = room >= SLUG_MIN_LENGTH ? cutSlug(base, room) : base;
    slug = cutSlug([head, extra].filter(Boolean).join("-"), SLUG_MAX_LENGTH);
  }
  if (slug.length < SLUG_MIN_LENGTH) slug = cutSlug(slug ? `${slug}-menu` : "menu", SLUG_MAX_LENGTH);
  return slug;
}

/** `slug` with a number on the end ("brew-and-bun-2"), still within the length limit. */
export function slugWithSuffix(slug: string, n: number): string {
  const suffix = `-${n}`;
  return `${cutSlug(slug, SLUG_MAX_LENGTH - suffix.length)}${suffix}`;
}

/**
 * Web addresses to try, best first, for an outlet whose first choice may already be
 * taken by another business: the plain suggestion, then with the outlet's city, then
 * numbered ones. No duplicates; every one is valid.
 */
export function slugCandidates(
  input: { businessName: string; outletName?: string | null; city?: string | null },
  numbered = 8,
): string[] {
  const first = suggestSlug(input.businessName, input.outletName);
  const list = [first];
  if (input.city) list.push(suggestSlug(input.businessName, `${input.outletName ?? ""} ${input.city}`));
  for (let n = 2; n < 2 + numbered; n++) list.push(slugWithSuffix(first, n));
  return [...new Set(list)].filter(isValidSlug);
}

/** What a slug looks like while it is being typed: lowercase, spaces become hyphens. */
export function slugDraft(value: string): string {
  return value.toLowerCase().replace(/\s+/g, "-");
}
