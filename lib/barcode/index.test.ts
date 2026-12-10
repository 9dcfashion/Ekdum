import { describe, expect, it } from "vitest";
import {
  CODE128_PATTERNS,
  code128Values,
  eanCheckDigit,
  encodeBarcode,
  isEan13,
  isEan8,
  isUpcA,
  quietZone,
} from "./index";

// Expected bars were produced by this encoder and read back with an independent decoder (ZXing),
// together with 2,000 random EAN-13 / EAN-8 / UPC-A / Code 128 values, before being frozen here.
const SETHLY_FIRST = "10100011010001101010011101001110001101010011101010111001011100101110010111001011001101001110101";
const EAN13_4006381333931 = "10100011010100111010111101111010001001011001101010100001010000101000010111010010000101100110101";
const EAN8_96385074 = "1010001011010111101111010110111010101001110111001010001001011100101";
const CODE128_P0001 = "1101001000011101110110101110111101101100110011001101100101110110001100011101011";

describe("EAN check digits", () => {
  it("matches the database's automatic barcodes and known codes", () => {
    expect(eanCheckDigit("200000000001")).toBe(5); // 2000000000015, the first code Sethly hands out
    expect(eanCheckDigit("400638133393")).toBe(1);
    expect(eanCheckDigit("9638507")).toBe(4); // EAN-8
    expect(eanCheckDigit("03600029145")).toBe(2); // UPC-A
  });

  it("validates lengths and check digits", () => {
    expect(isEan13("2000000000015")).toBe(true);
    expect(isEan13("2000000000016")).toBe(false);
    expect(isEan13("200000000001")).toBe(false);
    expect(isEan8("96385074")).toBe(true);
    expect(isEan8("96385075")).toBe(false);
    expect(isUpcA("036000291452")).toBe(true);
    expect(isUpcA("036000291453")).toBe(false);
  });
});

describe("encodeBarcode", () => {
  it("draws Sethly's own codes and manufacturer EAN-13 as EAN-13", () => {
    expect(encodeBarcode("2000000000015")).toEqual({ kind: "ean13", text: "2000000000015", modules: SETHLY_FIRST });
    expect(encodeBarcode(" 4006381333931 ")?.modules).toBe(EAN13_4006381333931);
  });

  it("draws UPC-A as EAN-13 with a leading zero", () => {
    const symbol = encodeBarcode("036000291452");
    expect(symbol?.kind).toBe("ean13");
    expect(symbol?.text).toBe("0036000291452");
    expect(symbol?.modules).toHaveLength(95);
  });

  it("draws EAN-8", () => {
    expect(encodeBarcode("96385074")).toEqual({ kind: "ean8", text: "96385074", modules: EAN8_96385074 });
  });

  it("falls back to Code 128 for anything else", () => {
    expect(encodeBarcode("P0001")).toEqual({ kind: "code128", text: "P0001", modules: CODE128_P0001 });
    // 13 digits with a wrong check digit is not an EAN, but can still be printed
    expect(encodeBarcode("2000000000016")?.kind).toBe("code128");
  });

  it("refuses empty, non-ASCII and very long values", () => {
    expect(encodeBarcode("")).toBeNull();
    expect(encodeBarcode(null)).toBeNull();
    expect(encodeBarcode("चाय")).toBeNull();
    expect(encodeBarcode("A".repeat(41))).toBeNull();
  });

  it("starts and ends every symbol with a bar", () => {
    for (const v of ["2000000000015", "96385074", "P0001", "x"]) {
      const m = encodeBarcode(v)!.modules;
      expect(m[0]).toBe("1");
      expect(m[m.length - 1]).toBe("1");
    }
  });
});

describe("Code 128", () => {
  it("has 106 symbols of 11 modules and a 13-module stop", () => {
    expect(CODE128_PATTERNS).toHaveLength(107);
    expect(new Set(CODE128_PATTERNS).size).toBe(107);
    CODE128_PATTERNS.forEach((p, i) => {
      const width = [...p].reduce((a, b) => a + Number(b), 0);
      expect(width).toBe(i === 106 ? 13 : 11);
    });
  });

  it("packs digit runs into code set C", () => {
    // start B, P, to C, 00, 01, check, stop
    expect(code128Values("P0001")).toEqual([104, 48, 99, 0, 1, 45, 106]);
    // all digits: start C, 12, 34, to B, 5, check, stop
    expect(code128Values("12345")).toEqual([105, 12, 34, 100, 21, 54, 106]);
    // an odd run in the middle starts with one digit in code set B
    expect(code128Values("ABC123456789XYZ")).toEqual([104, 33, 34, 35, 17, 99, 23, 45, 67, 89, 100, 56, 57, 58, 52, 106]);
  });

  it("rejects characters outside printable ASCII", () => {
    expect(code128Values("tab\there")).toBeNull();
    expect(code128Values("")).toBeNull();
  });
});

describe("quietZone", () => {
  it("gives EAN-13 its wider left margin for the first digit", () => {
    expect(quietZone("ean13")).toEqual({ left: 11, right: 7 });
    expect(quietZone("code128")).toEqual({ left: 10, right: 10 });
  });
});
