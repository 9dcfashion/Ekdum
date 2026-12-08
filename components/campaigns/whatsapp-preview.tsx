import { fillName, SAMPLE_FIRST_NAME } from "@/lib/campaigns/text";
import { cn } from "@/lib/utils";

/**
 * How an offer looks on the guest's phone: a WhatsApp chat with the business,
 * the offer (with {name} filled in) and the lines every offer ends with. Fixed
 * WhatsApp colours, so it reads like the real thing.
 */
export function WhatsAppPreview({
  businessName,
  senderLabel,
  message,
  stopUrl,
  firstName = SAMPLE_FIRST_NAME,
  className,
}: {
  /** Chat title: the business. */
  businessName: string;
  /** "Brew & Bun, Fatehpura": the line above the stop link. */
  senderLabel: string;
  /** As typed, with {name}. */
  message: string;
  stopUrl: string;
  firstName?: string;
  className?: string;
}) {
  const body = fillName(message, firstName).trim();
  const initials =
    businessName
      .split(/\s+/)
      .filter((w) => /^[\p{L}\p{N}]/u.test(w))
      .slice(0, 2)
      .map((w) => w[0]!.toUpperCase())
      .join("") || "S";

  return (
    <figure
      className={cn("overflow-hidden rounded-2xl border border-black/10 shadow-sm", className)}
      aria-label={`Preview of the WhatsApp message for a guest named ${firstName}`}
    >
      <div className="flex items-center gap-2.5 bg-[#075e54] px-3 py-2.5 text-white">
        <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-full bg-white/20 text-sm font-bold">
          {initials}
        </span>
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold">{businessName}</span>
          <span className="block text-xs text-white/75">Business account</span>
        </span>
      </div>
      <div className="min-h-40 bg-[#efeae2] p-3 sm:p-4">
        <div className="relative max-w-[92%] rounded-lg rounded-tl-none bg-white px-3 py-2 text-[#111b21] shadow-[0_1px_0.5px_rgba(0,0,0,0.13)]">
          {body ? (
            <p className="text-[15px] leading-snug break-words whitespace-pre-wrap">{body}</p>
          ) : (
            <p className="text-[15px] leading-snug text-[#667781] italic">Your message shows here.</p>
          )}
          <p className="mt-3 text-[15px] leading-snug break-words">
            {senderLabel}
            <br />
            To stop offers: <span className="break-all text-[#027eb5] underline">{stopUrl}</span>
          </p>
          <p className="mt-1 text-right text-[11px] text-[#667781]">now</p>
        </div>
      </div>
      <figcaption className="bg-card px-3 py-2 text-xs text-muted-foreground">
        Shown for a guest named {firstName}. Each guest sees their own first name and their own stop link.
      </figcaption>
    </figure>
  );
}
