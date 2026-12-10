/**
 * Barcode symbols for printed product labels, drawn as vector bars (no image, no library).
 *
 * - EAN-13: the code Sethly gives every product ("20…", GS1 in-store range) and most
 *   manufacturer barcodes. A 12-digit UPC-A is printed as EAN-13 with a leading 0,
 *   which is the same set of bars.
 * - EAN-8: short manufacturer barcodes.
 * - Code 128: anything else typed in by hand (letters, other lengths). Any scanner reads it.
 *
 * `modules` is the symbol as a string of "1" (bar) and "0" (space), one character per module,
 * without quiet zones. Quiet zones are added when drawing.
 */

export type BarcodeKind = "ean13" | "ean8" | "code128";

export interface BarcodeSymbol {
  kind: BarcodeKind;
  /** Human-readable text printed under the bars. */
  text: string;
  modules: string;
}

// ── EAN ─────────────────────────────────────────────────────────────────────

// Left-hand odd parity (L) patterns. G = reversed R; R = L with bars and spaces swapped.
const L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
const R = L.map((p) => [...p].map((b) => (b === "1" ? "0" : "1")).join(""));
const G = R.map((p) => [...p].reverse().join(""));
/** Which of L / G the six left-hand digits use, chosen by the first digit of an EAN-13. */
const PARITY = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];

const START_END = "101";
const CENTRE = "01010";

/** Check digit for the digits before it (EAN-8, UPC-A, EAN-13): weights 3, 1, 3, … from the right. */
export function eanCheckDigit(digits: string): number {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    const fromRight = digits.length - i;
    sum += Number(digits[i]) * (fromRight % 2 === 1 ? 3 : 1);
  }
  return (10 - (sum % 10)) % 10;
}

function hasValidCheckDigit(code: string): boolean {
  return eanCheckDigit(code.slice(0, -1)) === Number(code[code.length - 1]);
}

export function isEan13(code: string): boolean {
  return /^\d{13}$/.test(code) && hasValidCheckDigit(code);
}

export function isEan8(code: string): boolean {
  return /^\d{8}$/.test(code) && hasValidCheckDigit(code);
}

export function isUpcA(code: string): boolean {
  return /^\d{12}$/.test(code) && hasValidCheckDigit(code);
}

export function ean13Modules(code: string): string {
  const parity = PARITY[Number(code[0])];
  let out = START_END;
  for (let i = 1; i <= 6; i++) {
    const d = Number(code[i]);
    out += parity[i - 1] === "L" ? L[d] : G[d];
  }
  out += CENTRE;
  for (let i = 7; i <= 12; i++) out += R[Number(code[i])];
  return out + START_END;
}

export function ean8Modules(code: string): string {
  let out = START_END;
  for (let i = 0; i < 4; i++) out += L[Number(code[i])];
  out += CENTRE;
  for (let i = 4; i < 8; i++) out += R[Number(code[i])];
  return out + START_END;
}

// ── Code 128 ────────────────────────────────────────────────────────────────

/** Bar/space widths of symbol values 0–105, then the stop pattern (106). */
const CODE128 = [
  "212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312", "132212", "221213",
  "221312", "231212", "112232", "122132", "122231", "113222", "123122", "123221", "223211", "221132",
  "221231", "213212", "223112", "312131", "311222", "321122", "321221", "312212", "322112", "322211",
  "212123", "212321", "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313",
  "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121", "313121", "211331",
  "231131", "213113", "213311", "213131", "311123", "311321", "331121", "312113", "312311", "332111",
  "314111", "221411", "431111", "111224", "111422", "121124", "121421", "141122", "141221", "112214",
  "112412", "122114", "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111",
  "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112", "421211", "212141",
  "214121", "412121", "111143", "111341", "131141", "114113", "114311", "411113", "411311", "113141",
  "114131", "311141", "411131", "211412", "211214", "211232", "2331112",
];
export const CODE128_PATTERNS: readonly string[] = CODE128;

const START_B = 104;
const START_C = 105;
const TO_C = 99;
const TO_B = 100;
const STOP = 106;

/**
 * Symbol values for `text`, including start, check and stop. Uses code set B for text and
 * switches to code set C (two digits per symbol) for long runs of digits. Null when `text`
 * has characters outside printable ASCII.
 */
export function code128Values(text: string): number[] | null {
  if (text.length === 0) return null;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 32 || c > 126) return null;
  }
  const isDigit = (i: number) => i < text.length && text.charCodeAt(i) >= 48 && text.charCodeAt(i) <= 57;
  const digitRun = (i: number) => {
    let j = i;
    while (isDigit(j)) j++;
    return j - i;
  };

  const values: number[] = [];
  const lead = digitRun(0);
  let mode: "B" | "C" = (lead === text.length && lead >= 2) || lead >= 4 ? "C" : "B";
  values.push(mode === "C" ? START_C : START_B);

  let i = 0;
  while (i < text.length) {
    if (mode === "C") {
      if (digitRun(i) >= 2) {
        values.push(Number(text.slice(i, i + 2)));
        i += 2;
      } else {
        values.push(TO_B);
        mode = "B";
      }
      continue;
    }
    const run = digitRun(i);
    if ((run >= 4 && i + run === text.length) || run >= 6) {
      // An odd run starts with one digit in code set B so the rest pairs up.
      if (run % 2 === 1) {
        values.push(text.charCodeAt(i) - 32);
        i += 1;
      }
      values.push(TO_C);
      mode = "C";
      continue;
    }
    values.push(text.charCodeAt(i) - 32);
    i += 1;
  }

  let sum = values[0];
  for (let k = 1; k < values.length; k++) sum += values[k] * k;
  values.push(sum % 103, STOP);
  return values;
}

export function code128Modules(values: readonly number[]): string {
  let out = "";
  for (const v of values) {
    const widths = CODE128[v];
    for (let k = 0; k < widths.length; k++) out += (k % 2 === 0 ? "1" : "0").repeat(Number(widths[k]));
  }
  return out;
}

// ── Choose and encode ───────────────────────────────────────────────────────

/** The symbol to print for a product's barcode, or null when it cannot be printed. */
export function encodeBarcode(raw: string | null | undefined): BarcodeSymbol | null {
  const value = (raw ?? "").trim();
  if (!value) return null;
  if (isEan13(value)) return { kind: "ean13", text: value, modules: ean13Modules(value) };
  if (isUpcA(value)) {
    const ean = `0${value}`;
    return { kind: "ean13", text: ean, modules: ean13Modules(ean) };
  }
  if (isEan8(value)) return { kind: "ean8", text: value, modules: ean8Modules(value) };
  // Long text makes bars too thin to scan on a small label.
  if (value.length > 40) return null;
  const values = code128Values(value);
  return values ? { kind: "code128", text: value, modules: code128Modules(values) } : null;
}

/** Quiet zone (blank margin) needed each side, in modules. */
export function quietZone(kind: BarcodeKind): { left: number; right: number } {
  if (kind === "ean13") return { left: 11, right: 7 };
  if (kind === "ean8") return { left: 7, right: 7 };
  return { left: 10, right: 10 };
}
