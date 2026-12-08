import { WifiOff } from "lucide-react";
import { cn } from "@/lib/utils";

/** Restaurant screens need the network (orders are shared live); say so instead of failing quietly. */
export function OfflineBanner({ online, className }: { online: boolean; className?: string }) {
  if (online) return null;
  return (
    <div role="alert" className={cn("flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800", className)}>
      <WifiOff className="mt-0.5 size-4 shrink-0" aria-hidden />
      <p>
        <span className="font-semibold">You are offline.</span> Orders need the internet, so changes are paused. They will work again as soon as you are
        connected.
      </p>
    </div>
  );
}
