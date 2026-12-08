import type { Metadata } from "next";
import { BellOff, Clock, LinkIcon, type LucideIcon } from "lucide-react";
import { OptOutDone, OptOutForm } from "@/components/campaigns/opt-out-form";
import { loadOptOut, type OptOutInfo } from "@/lib/campaigns/queries";
import { isOptOutToken } from "@/lib/campaigns/text";
import { rateLimitByIp } from "@/lib/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

// Never the business name in the title: this page holds a private token.
export const metadata: Metadata = {
  title: "Stop offers",
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  referrer: "no-referrer",
};

const POWERED_BY = "Sethly · made by Nine Agents";

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-screen flex-1 flex-col bg-canvas">
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-12">
        <div className="rounded-2xl border bg-card p-6 text-center shadow-sm">{children}</div>
        <p className="mt-8 text-center text-xs text-muted-foreground">{POWERED_BY}</p>
      </div>
    </main>
  );
}

function Message({ icon: Icon, title, text }: { icon: LucideIcon; title: string; text: string }) {
  return (
    <Shell>
      <Icon className="mx-auto size-10 text-muted-foreground" aria-hidden />
      <h1 className="mt-4 text-lg font-semibold">{title}</h1>
      <p className="mt-2 text-sm text-muted-foreground">{text}</p>
    </Shell>
  );
}

export default async function OptOutPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const invalid = (
    <Message
      icon={LinkIcon}
      title="This link is not valid"
      text="It may be cut short, or it is too old. Open the link from the latest offer, or ask the restaurant to stop sending you offers."
    />
  );
  // Reject junk before it reaches the rate limiter or the database.
  if (!isOptOutToken(token)) return invalid;
  if (!(await rateLimitByIp("unsubscribe:view", 30, 60))) {
    return (
      <Message
        icon={Clock}
        title="Too many requests"
        text="This page was opened too many times in a short while. Please wait a minute and try again."
      />
    );
  }

  let info: OptOutInfo | null;
  try {
    info = await loadOptOut(createAdminClient(), token);
  } catch {
    return <Message icon={Clock} title="Something went wrong" text="Please try again in a minute." />;
  }
  if (!info) return invalid;

  return (
    <Shell>
      <BellOff className="mx-auto size-10 text-navy" aria-hidden />
      <h1 className="mt-4 text-xl font-semibold">
        {info.optedOut ? `Offers from ${info.businessName} are stopped` : `Stop offers from ${info.businessName}?`}
      </h1>
      {info.optedOut ? (
        <OptOutDone businessName={info.businessName} />
      ) : (
        <>
          <p className="mt-2 text-sm text-muted-foreground">
            You will not get offers from {info.businessName} on WhatsApp or by email any more. Your bills and order updates on
            WhatsApp are not affected.
          </p>
          <OptOutForm token={token} businessName={info.businessName} />
        </>
      )}
    </Shell>
  );
}
