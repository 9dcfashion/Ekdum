"use client";

import { useEffect, useState } from "react";
import { Copy, Download, ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { qrDataUrl } from "@/lib/invoices/qr";

/**
 * The public menu's full address with Copy / Open buttons and a QR code that can be
 * downloaded (for the counter, a standee or social media).
 */
export function RestaurantMenuLink({
  url,
  fileName,
  live,
  saved,
}: {
  url: string;
  /** Download name of the QR image, without extension. */
  fileName: string;
  /** The menu is switched on and saved, so the link already works. */
  live: boolean;
  /** This is the saved address (not one being typed). */
  saved: boolean;
}) {
  const [qr, setQr] = useState<{ url: string; dataUrl: string | null } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void qrDataUrl(url, 320).then((dataUrl) => !cancelled && setQr({ url, dataUrl }));
    return () => {
      cancelled = true;
    };
  }, [url]);
  const image = qr?.url === url ? qr.dataUrl : null;

  function copy() {
    navigator.clipboard.writeText(url).then(
      () => toast.success("Menu link copied"),
      () => toast.error("Could not copy. Select the link and copy it yourself."),
    );
  }

  return (
    <div className="flex flex-col gap-3 rounded-lg border bg-muted/30 p-3 sm:flex-row sm:items-center">
      <div className="flex size-32 shrink-0 items-center justify-center self-center rounded-md border bg-white p-1.5">
        {image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={image} alt="QR code of your online menu" className="size-full" />
        ) : (
          <span className="text-xs text-muted-foreground">{qr ? "No QR" : "…"}</span>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-xs text-muted-foreground">{live ? "Your menu is live at" : saved ? "Your menu will be at" : "After saving, your menu will be at"}</p>
        <p className="tabular font-medium break-all">{url}</p>
        {!live ? (
          <p className="mt-0.5 text-xs text-muted-foreground">
            {saved ? "Switch on “Show my menu online” and save to make it live." : "Save to keep this address."}
          </p>
        ) : null}
        <div className="mt-2 flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" className="h-10 sm:h-9" onClick={copy}>
            <Copy aria-hidden /> Copy link
          </Button>
          {live ? (
            <Button asChild variant="outline" size="sm" className="h-10 sm:h-9">
              <a href={url} target="_blank" rel="noopener noreferrer">
                <ExternalLink aria-hidden /> Open menu
              </a>
            </Button>
          ) : null}
          {image ? (
            <Button asChild variant="outline" size="sm" className="h-10 sm:h-9">
              <a href={image} download={`${fileName}.png`}>
                <Download aria-hidden /> Download QR
              </a>
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
