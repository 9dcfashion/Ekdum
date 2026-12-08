import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

/*
 * Building blocks shared by the public marketing pages (home, /restaurants).
 * Server components only: the marketing pages ship no JavaScript of their own
 * apart from the phone menu.
 */

export const CONTAINER = "mx-auto w-full max-w-6xl px-4 sm:px-6";
export const FOCUS = "outline-none focus-visible:ring-3 focus-visible:ring-ring/60";
export const CTA_PRIMARY = cn(
  "inline-flex h-13 items-center justify-center gap-2 rounded-2xl bg-saffron px-7 text-base font-bold text-navy shadow-md shadow-saffron/25 transition-colors hover:bg-saffron/90",
  FOCUS,
);
export const CTA_SECONDARY = cn(
  "inline-flex h-13 items-center justify-center gap-2 rounded-2xl border-2 border-navy/15 bg-white px-7 text-base font-bold text-navy transition-colors hover:border-navy/30",
  FOCUS,
);
/** Secondary button on the navy panels. */
export const CTA_ON_DARK = cn(
  "inline-flex h-13 items-center justify-center gap-2 rounded-2xl border-2 border-white/25 px-7 text-base font-bold text-white transition-colors hover:bg-white/10",
  FOCUS,
);
/** Darker orange for small text on light backgrounds (the brand orange is too light to read). */
export const ORANGE_TEXT = "text-[#c46a00]";

export function Eyebrow({ children, tone = "dark", className }: { children: React.ReactNode; tone?: "dark" | "light"; className?: string }) {
  return <p className={cn("text-sm font-bold tracking-wide", tone === "light" ? "text-saffron" : ORANGE_TEXT, className)}>{children}</p>;
}

/** "01 — The jugaad": the long pages read as short numbered chapters. */
export function Chapter({ n, children, tone = "dark", className }: { n: number; children: React.ReactNode; tone?: "dark" | "light"; className?: string }) {
  return (
    <p className={cn("flex items-center gap-3 text-sm font-bold", tone === "light" ? "text-white/80" : "text-navy/70", className)}>
      <span className={cn("font-mono", tone === "light" ? "text-saffron" : ORANGE_TEXT)}>{String(n).padStart(2, "0")}</span>
      <span aria-hidden className="h-px w-8 bg-current opacity-40" />
      <span>
        <span className="sr-only">Chapter {n}: </span>
        {children}
      </span>
    </p>
  );
}

export function SectionTitle({ id, children, className }: { id: string; children: React.ReactNode; className?: string }) {
  return (
    <h2 id={id} className={cn("mt-3 text-3xl leading-[1.1] font-extrabold tracking-tight text-balance sm:text-[2.75rem]", className)}>
      {children}
    </h2>
  );
}

/** Small square bullet in the logo's tile shape. */
export function TileBullet({ className }: { className?: string }) {
  return <span aria-hidden className={cn("mt-[0.45em] size-2.5 shrink-0 rounded-[3px] bg-saffron", className)} />;
}

/**
 * The honesty label. "live" is only for what the product does today;
 * everything else is "coming". The text is always visible, never colour only.
 */
export function StatusPill({
  status,
  tone = "dark",
  className,
  children,
}: {
  status: "live" | "coming";
  tone?: "dark" | "light";
  className?: string;
  children?: React.ReactNode;
}) {
  if (status === "live") {
    return (
      <span
        className={cn(
          "inline-flex w-fit shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] leading-none font-bold tracking-wide uppercase",
          tone === "light" ? "bg-mint/20 text-mint" : "bg-mint/15 text-[#0b7f76]",
          className,
        )}
      >
        <Check className="size-3" strokeWidth={3} aria-hidden /> {children ?? "Live"}
      </span>
    );
  }
  return (
    <span
      className={cn(
        "inline-flex w-fit shrink-0 items-center rounded-full border border-dashed px-2.5 py-1 text-[11px] leading-none font-bold tracking-wide uppercase",
        tone === "light" ? "border-white/35 text-white/80" : "border-navy/30 text-navy/70",
        className,
      )}
    >
      {children ?? "Coming"}
    </span>
  );
}

export type FaqItem = { q: string; a: string };

/** Native <details> accordion: works without JavaScript and with the keyboard. */
export function FaqList({ faqs, className }: { faqs: readonly FaqItem[]; className?: string }) {
  return (
    <div className={cn("grid gap-3", className)}>
      {faqs.map((faq) => (
        <details key={faq.q} className="group rounded-2xl border bg-white open:bg-canvas">
          <summary
            className={cn(
              "flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 rounded-2xl px-5 py-4 text-left text-[15px] font-bold sm:text-base [&::-webkit-details-marker]:hidden",
              FOCUS,
            )}
          >
            {faq.q}
            <ChevronDown
              className="size-5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none"
              aria-hidden
            />
          </summary>
          <p className="px-5 pb-5 leading-relaxed text-muted-foreground">{faq.a}</p>
        </details>
      ))}
    </div>
  );
}
