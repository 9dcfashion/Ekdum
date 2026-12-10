import { encodeBarcode, quietZone, type BarcodeSymbol } from "@/lib/barcode";
import { labelPrices, slotPosition, type LabelOptions, type LabelProduct, type LabelSize } from "@/lib/products/labels";

// Works on the server (print page) and in the browser (preview): no hooks, sizes in mm.

const MONO = "ui-monospace, Menlo, Consolas, 'Liberation Mono', 'Courier New', monospace";
const SANS = "Arial, Helvetica, 'Liberation Sans', sans-serif";

/** Module ranges of the taller guard bars. */
function guards(symbol: BarcodeSymbol): Array<[number, number]> {
  if (symbol.kind === "ean13") return [[0, 3], [45, 50], [92, 95]];
  if (symbol.kind === "ean8") return [[0, 3], [31, 36], [64, 67]];
  return [];
}

/** Barcode bars with the digits underneath, sized in mm. Bars shrink (never grow) to fit `maxWidth`. */
export function BarcodeSvg({
  symbol,
  module,
  barHeight,
  maxWidth,
}: {
  symbol: BarcodeSymbol;
  /** Widest module, in mm. */
  module: number;
  barHeight: number;
  maxWidth: number;
}) {
  const q = quietZone(symbol.kind);
  const total = q.left + symbol.modules.length + q.right;
  const m = Math.min(module, maxWidth / total);
  const isEan = symbol.kind !== "code128";
  const font = Math.max(1.5, Math.min(m * 8, 3.2));
  const textArea = font * 1.05;
  const guardExtra = isEan ? font * 0.55 : 0;
  const width = total * m;
  const height = barHeight + textArea;
  const guardRanges = guards(symbol);
  const inGuard = (i: number) => guardRanges.some(([a, b]) => i >= a && i < b);

  // One rectangle per run of bars (guard bars are kept separate: they are taller).
  const bars: Array<{ x: number; w: number; tall: boolean }> = [];
  const mods = symbol.modules;
  let i = 0;
  while (i < mods.length) {
    if (mods[i] !== "1") {
      i++;
      continue;
    }
    const tall = inGuard(i);
    let j = i;
    while (j < mods.length && mods[j] === "1" && inGuard(j) === tall) j++;
    bars.push({ x: (q.left + i) * m, w: (j - i) * m, tall });
    i = j;
  }

  const textY = barHeight + font * 0.92;
  const digit = (ch: string, centre: number, key: string | number) => (
    <text key={key} x={centre} y={textY} textAnchor="middle" fontSize={font} fontFamily={MONO}>
      {ch}
    </text>
  );
  const text: React.ReactNode[] = [];
  const t = symbol.text;
  if (symbol.kind === "ean13") {
    text.push(
      <text key="first" x={(q.left - 1.2) * m} y={textY} textAnchor="end" fontSize={font} fontFamily={MONO}>
        {t[0]}
      </text>,
    );
    for (let k = 0; k < 6; k++) text.push(digit(t[1 + k], (q.left + 3 + 7 * k + 3.5) * m, `l${k}`));
    for (let k = 0; k < 6; k++) text.push(digit(t[7 + k], (q.left + 50 + 7 * k + 3.5) * m, `r${k}`));
  } else if (symbol.kind === "ean8") {
    for (let k = 0; k < 4; k++) text.push(digit(t[k], (q.left + 3 + 7 * k + 3.5) * m, `l${k}`));
    for (let k = 0; k < 4; k++) text.push(digit(t[4 + k], (q.left + 36 + 7 * k + 3.5) * m, `r${k}`));
  } else {
    text.push(
      <text key="t" x={width / 2} y={textY} textAnchor="middle" fontSize={font} fontFamily={MONO}>
        {t}
      </text>,
    );
  }

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${width} ${height}`}
      width={`${width}mm`}
      height={`${height}mm`}
      role="img"
      aria-label={`Barcode ${t}`}
      style={{ display: "block", flexShrink: 0 }}
    >
      <g fill="#000" shapeRendering="crispEdges">
        {bars.map((b, k) => (
          <rect key={k} x={b.x} y={0} width={b.w} height={barHeight + (b.tall ? guardExtra : 0)} />
        ))}
      </g>
      <g fill="#000">{text}</g>
    </svg>
  );
}

/** One label: shop name, product name, barcode and prices, laid out for the label size. */
export function BarcodeLabel({
  product,
  size,
  options,
  shopName,
  chargesGst,
  symbol,
}: {
  product: LabelProduct;
  size: LabelSize;
  options: LabelOptions;
  shopName: string;
  chargesGst: boolean;
  /** Pass when already encoded (the print page prints the same product many times). */
  symbol?: BarcodeSymbol | null;
}) {
  const code = symbol === undefined ? encodeBarcode(product.barcode) : symbol;
  const k = size.text;
  const padX = 1.4;
  const prices = labelPrices(product, options, chargesGst);
  const hasPrice = prices.mrp !== null || prices.price !== null;
  return (
    <div
      style={{
        boxSizing: "border-box",
        width: `${size.width}mm`,
        height: `${size.height}mm`,
        padding: `${0.9 * k}mm ${padX}mm`,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: `${0.35 * k}mm`,
        overflow: "hidden",
        background: "#fff",
        color: "#000",
        fontFamily: SANS,
        textAlign: "center",
      }}
    >
      {options.shop && shopName ? (
        <div
          style={{
            maxWidth: "100%",
            fontSize: `${1.75 * k}mm`,
            lineHeight: 1.15,
            fontWeight: 700,
            letterSpacing: "0.05em",
            textTransform: "uppercase",
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {shopName}
        </div>
      ) : null}
      <div
        style={{
          maxWidth: "100%",
          fontSize: `${2.45 * k}mm`,
          lineHeight: 1.12,
          fontWeight: 700,
          overflowWrap: "anywhere",
          display: "-webkit-box",
          WebkitLineClamp: size.nameLines,
          WebkitBoxOrient: "vertical",
          overflow: "hidden",
        }}
      >
        {product.name}
      </div>
      {code ? (
        <BarcodeSvg symbol={code} module={size.module} barHeight={size.barHeight} maxWidth={size.width - padX * 2} />
      ) : (
        <div style={{ fontSize: `${2 * k}mm`, padding: `${size.barHeight / 3}mm 0`, border: "0.2mm dashed #000", width: "100%" }}>No barcode</div>
      )}
      {hasPrice ? (
        <div style={{ display: "flex", alignItems: "baseline", justifyContent: "center", gap: `${1.8 * k}mm`, whiteSpace: "nowrap", lineHeight: 1.1 }}>
          {prices.mrp !== null ? (
            <span style={{ fontSize: `${(prices.price === null ? 2.7 : 2.15) * k}mm`, fontWeight: prices.price === null ? 800 : 500 }}>MRP {prices.mrp}</span>
          ) : null}
          {prices.price !== null ? (
            <span style={{ fontSize: `${2.7 * k}mm`, fontWeight: 800 }}>
              {prices.mrp !== null ? <span style={{ fontSize: `${1.8 * k}mm`, fontWeight: 600 }}>Price </span> : null}
              {prices.price}
              {prices.plusGst ? <span style={{ fontSize: `${1.7 * k}mm`, fontWeight: 600 }}> + GST</span> : null}
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Every page of a print run: one label per page on a roll, or a grid of stickers per A4 sheet
 * (with dashed sticker outlines on screen only). Needs the CSS from labelPrintCss() on the page.
 */
export function LabelPages({
  pages,
  size,
  options,
  shopName,
  chargesGst,
}: {
  pages: Array<Array<{ slot: number; label: { product: LabelProduct; symbol: BarcodeSymbol } }>>;
  size: LabelSize;
  options: LabelOptions;
  shopName: string;
  chargesGst: boolean;
}) {
  const sheet = size.sheet;
  const label = (l: { product: LabelProduct; symbol: BarcodeSymbol }) => (
    <BarcodeLabel product={l.product} symbol={l.symbol} size={size} options={options} shopName={shopName} chargesGst={chargesGst} />
  );
  return (
    <div className="label-pages">
      {pages.map((page, pi) =>
        sheet ? (
          <div key={pi} className="label-page" aria-label={`Sheet ${pi + 1}`}>
            {Array.from({ length: sheet.cols * sheet.rows }, (_, slot) => {
              const pos = slotPosition(size, slot);
              return (
                <div
                  key={`o${slot}`}
                  className="label-slot-outline"
                  style={{ left: `${pos.left}mm`, top: `${pos.top}mm`, width: `${size.width}mm`, height: `${size.height}mm` }}
                />
              );
            })}
            {page.map(({ slot, label: l }) => {
              const pos = slotPosition(size, slot);
              return (
                <div key={slot} className="label-slot" style={{ left: `${pos.left}mm`, top: `${pos.top}mm` }}>
                  {label(l)}
                </div>
              );
            })}
          </div>
        ) : (
          <div key={pi} className="label-page">
            {label(page[0].label)}
          </div>
        ),
      )}
    </div>
  );
}

/**
 * Page size and print rules for a label size. Built only from the fixed sizes in
 * lib/products/labels (no user input), so it is safe to inject as a <style> tag.
 */
export function labelPrintCss(size: LabelSize): string {
  const roll = size.sheet === null;
  const pageW = roll ? size.width : 210;
  const pageH = roll ? size.height : 297;
  return `
@page { size: ${pageW}mm ${pageH}mm; margin: 0; }
.label-pages { display: flex; flex-direction: column; align-items: center; gap: ${roll ? 4 : 8}mm; padding: 6mm 0 14mm; }
.label-page { position: relative; width: ${pageW}mm; height: ${pageH}mm; background: #fff; overflow: hidden;
  box-shadow: 0 1px 3px rgb(0 0 0 / 0.18), 0 10px 30px rgb(0 0 0 / 0.08); }
.label-slot { position: absolute; }
.label-slot-outline { position: absolute; box-sizing: border-box; border: 0.25mm dashed #d4d4d8; border-radius: 1.5mm; }
@media print {
  html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; }
  .label-pages { display: block; padding: 0; gap: 0; }
  .label-page { box-shadow: none; break-after: page; page-break-after: always; }
  .label-page:last-child { break-after: auto; page-break-after: auto; }
  .label-slot-outline { display: none; }
}
`;
}
