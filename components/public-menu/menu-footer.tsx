import Link from "next/link";
import { BadgeCheck, HandCoins, MapPin, Phone, ReceiptText, Star } from "lucide-react";
import { fullAddress, gstNote, serviceChargeNote, telHref } from "@/lib/public-menu/format";
import type { PublicMenu } from "@/lib/public-menu/types";

/** Small print under the public menu: GST, service charge, FSSAI licence, address, phone and a review link. */
export function MenuFooter({ menu }: { menu: PublicMenu }) {
  const { business, outlet } = menu;
  const gst = gstNote(menu.categories, business.gst_scheme);
  const service = serviceChargeNote(outlet.service_charge_percent);
  const address = fullAddress(outlet);
  const tel = telHref(outlet.phone);
  const hasDetails = !!(gst || service || outlet.fssai_number || address || tel);

  return (
    <footer className="mx-auto w-full max-w-4xl px-4 pt-6 pb-10">
      {hasDetails ? (
        <div className="space-y-3 rounded-2xl border bg-card p-4 text-sm text-muted-foreground sm:p-5">
          {gst ? (
            <p className="flex gap-2.5">
              <ReceiptText className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>{gst}</span>
            </p>
          ) : null}
          {service ? (
            <p className="flex gap-2.5">
              <HandCoins className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>{service}</span>
            </p>
          ) : null}
          {outlet.fssai_number ? (
            <p className="flex gap-2.5">
              <BadgeCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>
                FSSAI Lic. No. <span className="tabular font-medium text-foreground">{outlet.fssai_number}</span>
              </span>
            </p>
          ) : null}
          {address ? (
            <p className="flex gap-2.5">
              <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>
                <span className="font-medium text-foreground">{business.name}</span>
                <br />
                {address}
              </span>
            </p>
          ) : null}
          {tel && outlet.phone ? (
            <p className="flex items-center gap-2.5">
              <Phone className="size-4 shrink-0" aria-hidden />
              <a
                href={tel}
                className="inline-flex min-h-11 items-center font-medium text-foreground underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                {outlet.phone}
              </a>
            </p>
          ) : null}
        </div>
      ) : null}

      {outlet.google_review_url ? (
        <a
          href={outlet.google_review_url}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-3 flex h-12 items-center justify-center gap-2 rounded-xl border bg-card px-4 text-sm font-semibold outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <Star className="size-4 text-saffron" aria-hidden />
          Enjoyed it? Review us on Google
        </a>
      ) : null}

      <p className="mt-8 text-center text-xs text-muted-foreground">
        Powered by{" "}
        <Link href="/restaurants" prefetch={false} className="font-semibold text-foreground underline-offset-4 hover:underline">
          Sethly
        </Link>{" "}
        · made by Nine Agents
      </p>
    </footer>
  );
}
