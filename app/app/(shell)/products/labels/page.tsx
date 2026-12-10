import { LabelBuilder, type LabelLine } from "@/components/products/label-builder";
import { PageHeader } from "@/components/shared/page-header";
import { requirePage } from "@/lib/auth/context";
import { formatDate } from "@/lib/dates";
import { labelsForQuantity, parseLabelItems, serializeLabelItems, type LabelItem } from "@/lib/products/labels";
import { loadLabelProducts } from "@/lib/products/queries";

export const metadata = { title: "Print barcode labels" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type SearchParams = Record<string, string | string[] | undefined>;
const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

/**
 * Barcode labels for products. Opens empty, with products from the link
 * (`?items=<id>:<labels>,…` from a product page), or with what a purchase bill
 * brought in (`?purchase=<id>`: one label per piece received).
 */
export default async function ProductLabelsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await requirePage("products.view");
  const sp = await searchParams;

  let items: LabelItem[] = parseLabelItems(first(sp.items));
  let source: string | null = null;

  const purchaseId = first(sp.purchase);
  if (purchaseId && UUID.test(purchaseId) && ctx.can("purchases.view")) {
    const { data: bill } = await ctx.supabase
      .from("purchase_bills")
      .select("id, vendor_invoice_number, vendor_invoice_date, vendor:vendors(name)")
      .eq("id", purchaseId)
      .eq("business_id", ctx.business.id)
      .maybeSingle<{ id: string; vendor_invoice_number: string | null; vendor_invoice_date: string | null; vendor: { name: string } | null }>();
    if (bill) {
      const { data: rows } = await ctx.supabase
        .from("purchase_bill_items")
        .select("product_id, quantity")
        .eq("purchase_bill_id", bill.id)
        .order("line_no");
      const fromBill = ((rows ?? []) as { product_id: string | null; quantity: number }[])
        .filter((r): r is { product_id: string; quantity: number } => !!r.product_id)
        .map((r) => `${r.product_id}:${labelsForQuantity(r.quantity)}`)
        .join(",");
      items = parseLabelItems(fromBill);
      const parts = [
        bill.vendor?.name,
        bill.vendor_invoice_number ? `bill ${bill.vendor_invoice_number}` : null,
        bill.vendor_invoice_date ? formatDate(bill.vendor_invoice_date) : null,
      ].filter(Boolean);
      source = `From the purchase${parts.length ? `: ${parts.join(", ")}` : ""}. One label per piece received; change the numbers if you need fewer.`;
    }
  }

  const products = await loadLabelProducts(ctx, items.map((i) => i.id));
  const byId = new Map(products.map((p) => [p.id, p]));
  const initial: LabelLine[] = parseLabelItems(serializeLabelItems(items)).flatMap((i) => {
    const product = byId.get(i.id);
    return product ? [{ product, qty: i.qty }] : [];
  });

  return (
    <div className="max-w-6xl">
      <PageHeader
        title="Print barcode labels"
        description="Stick-on labels with the product name, barcode and price, for a label printer or A4 sticker sheets."
        backHref="/app/products"
      />
      <LabelBuilder
        initial={initial}
        shopName={ctx.business.trade_name || ctx.business.legal_name}
        chargesGst={ctx.business.gst_scheme === "regular"}
        source={source}
      />
    </div>
  );
}
