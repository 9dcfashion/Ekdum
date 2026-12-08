import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Clock, Phone, UtensilsCrossed } from "lucide-react";
import { MenuMessage } from "@/components/public-menu/menu-message";
import { LiveRefresh } from "@/components/public-order/live-refresh";
import { CancelledNote, OrderBill, OrderItems, StatusCard } from "@/components/public-order/order-details";
import { OrderHeader } from "@/components/public-order/order-header";
import { UpiPay } from "@/components/public-order/upi-pay";
import { qrDataUrl } from "@/lib/invoices/qr";
import { telHref } from "@/lib/public-menu/format";
import { guestBill } from "@/lib/public-order/bill";
import { loadPublicOrderPage } from "@/lib/public-order/load";
import { orderMoreLink } from "@/lib/public-order/rules";
import { isOrderToken } from "@/lib/public-order/schema";
import { guestStatus } from "@/lib/public-order/status";
import { upiPayLink } from "@/lib/public-order/upi";

// The order changes every few seconds while the kitchen works: always render fresh.
export const dynamic = "force-dynamic";

// Never the order number or restaurant in the title: the link holds a private token and must not
// leak into search results or link previews.
export const metadata: Metadata = {
  title: { absolute: "Your order" },
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  referrer: "no-referrer",
};

export default async function PublicOrderPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!isOrderToken(token)) notFound();
  const page = await loadPublicOrderPage(token);

  if (page.status === "rate_limited") {
    return (
      <MenuMessage icon={Clock} title="Too many requests">
        This page was opened too many times in a short while. Please wait a minute and try again.
      </MenuMessage>
    );
  }
  if (page.status === "not_found") notFound();

  const { order } = page;
  const status = guestStatus(order);
  const bill = guestBill(order);
  const running = order.status === "open" || order.status === "billed";
  const payLink =
    running && bill && order.business.upi_id
      ? upiPayLink({ upiId: order.business.upi_id, payeeName: order.business.name, amountPaise: bill.duePaise, orderNo: order.order_no })
      : null;
  const qr = payLink ? await qrDataUrl(payLink, 352) : null;
  const more = orderMoreLink(order);
  const tel = telHref(order.outlet.phone);

  return (
    <main className="min-h-dvh flex-1 bg-canvas pb-10">
      <OrderHeader business={order.business} outlet={order.outlet} />
      <div className="mx-auto w-full max-w-xl space-y-4 px-4 pt-2">
        <StatusCard order={order} status={status} />
        <LiveRefresh live={status.live} />

        {payLink && bill && order.business.upi_id ? (
          <UpiPay
            token={order.token}
            link={payLink}
            qrDataUrl={qr}
            amountPaise={bill.duePaise}
            upiId={order.business.upi_id}
            claimed={order.payment_claimed_at !== null}
          />
        ) : running && order.payment_claimed_at ? (
          <p className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-semibold text-emerald-900">
            Thanks — the staff will confirm your payment.
          </p>
        ) : null}

        <OrderItems order={order} />
        {bill ? <OrderBill bill={bill} settled={order.status === "settled"} /> : null}
        {order.status === "cancelled" ? <CancelledNote /> : null}

        <div className="grid gap-2 sm:grid-cols-2">
          {more ? (
            <Link
              href={more.href}
              prefetch={false}
              className="flex h-12 items-center justify-center gap-2 rounded-xl border bg-background text-base font-semibold outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <UtensilsCrossed className="size-5" aria-hidden />
              {more.label}
            </Link>
          ) : null}
          {tel ? (
            <a
              href={tel}
              className="flex h-12 items-center justify-center gap-2 rounded-xl border bg-background text-base font-semibold outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <Phone className="size-5" aria-hidden />
              Call {order.outlet.phone}
            </a>
          ) : null}
        </div>

        <p className="pt-6 text-center text-xs text-muted-foreground">
          Powered by{" "}
          <Link href="/restaurants" prefetch={false} className="font-semibold text-foreground underline-offset-4 hover:underline">
            Sethly
          </Link>{" "}
          · made by Nine Agents
        </p>
      </div>
    </main>
  );
}
