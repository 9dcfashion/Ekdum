import Link from "next/link";
import { Globe, Printer, Store } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { TablesManager } from "@/components/tables/tables-manager";
import { Button } from "@/components/ui/button";
import { requirePage } from "@/lib/auth/context";
import { loadTableSetup } from "@/lib/tables/queries";

export const metadata = { title: "Tables & QR" };

export default async function TablesPage() {
  const ctx = await requirePage("tables.manage");
  const outlet = ctx.outlet;
  const canSettings = ctx.can("settings.manage");

  if (!outlet || outlet.kind !== "restaurant") {
    return (
      <>
        <PageHeader title="Tables & QR" description="Areas, tables and a QR code for every table." />
        <EmptyState
          icon={Store}
          title={outlet ? `${outlet.name} is set up as a shop` : "No outlet selected"}
          description={
            outlet
              ? "Tables and QR codes are for restaurant and café outlets. Turn on restaurant mode for this outlet, or switch to a restaurant outlet at the top of the screen."
              : "Pick an outlet at the top of the screen."
          }
          action={
            outlet && canSettings ? (
              <Button asChild>
                <Link href={`/app/settings/restaurant#outlet-${outlet.id}`}>Open restaurant settings</Link>
              </Button>
            ) : undefined
          }
        />
      </>
    );
  }

  const setup = await loadTableSetup(ctx, outlet.id);
  const menuLive = outlet.menu_public && !!outlet.public_slug;

  return (
    <>
      <PageHeader
        title="Tables & QR"
        description={`Areas and tables at ${outlet.name}. Every table has its own QR code that opens your menu.`}
        actions={
          setup.tables.length > 0 ? (
            <Button asChild variant="outline">
              <Link href="/app/tables/qr">
                <Printer aria-hidden /> Print QR codes
              </Link>
            </Button>
          ) : null
        }
      />

      {!menuLive ? (
        <div className="mb-5 flex flex-wrap items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <Globe className="mt-0.5 size-5 shrink-0" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="font-medium">Your online menu is not live yet</p>
            <p className="mt-0.5">
              Table QR codes open your menu on the guest&apos;s phone. Switch on &ldquo;Show my menu online&rdquo; and choose a web address
              {canSettings ? " in restaurant settings." : ". Ask the owner to do this in Settings → Restaurant."}
            </p>
          </div>
          {canSettings ? (
            <Button asChild variant="outline" className="h-11 bg-white sm:h-10">
              <Link href={`/app/settings/restaurant#outlet-${outlet.id}`}>Open settings</Link>
            </Button>
          ) : null}
        </div>
      ) : null}

      {outlet.service_mode === "counter" ? (
        <p className="mb-5 rounded-xl border bg-muted/30 p-3.5 text-sm text-muted-foreground">
          {outlet.name} is set to counter service: guests order at the counter. If staff also serve guests at their tables, set the
          service style to Tables or Both
          {canSettings ? (
            <>
              {" "}
              in{" "}
              <Link href={`/app/settings/restaurant#outlet-${outlet.id}`} className="font-medium text-foreground underline underline-offset-2">
                restaurant settings
              </Link>
            </>
          ) : null}
          .
        </p>
      ) : null}

      <TablesManager outletId={outlet.id} outletName={outlet.name} areas={setup.areas} tables={setup.tables} />
    </>
  );
}
