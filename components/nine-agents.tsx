import { cn } from "@/lib/utils";

/*
 * Nine Agents, the studio that builds Sethly. The mark is the three-node
 * "capability graph" from nineagents.in: two nodes in the text colour, the top
 * node in the studio's signal orange.
 */

export const NINE_AGENTS = {
  name: "Nine Agents",
  url: "https://www.nineagents.in",
  signal: "#FF4D1C",
  ink: "#08090B",
} as const;

export function NineAgentsMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn("size-5 shrink-0", className)} aria-hidden focusable="false">
      <path
        d="M9 22 L16 10 L23 19"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity="0.45"
      />
      <circle cx="9" cy="22" r="2.7" fill="currentColor" />
      <circle cx="23" cy="19" r="2.7" fill="currentColor" />
      <circle cx="16" cy="10" r="3.5" fill={NINE_AGENTS.signal} />
    </svg>
  );
}

/** "A Nine Agents product" line with the mark, linking to the studio's site. */
export function NineAgentsCredit({
  className,
  prefix = "A",
  suffix = "product",
  link = true,
}: {
  className?: string;
  prefix?: string;
  suffix?: string;
  link?: boolean;
}) {
  const body = (
    <>
      <NineAgentsMark className="size-[1.15em]" />
      <span>
        {prefix ? `${prefix} ` : null}
        <span className="font-semibold tracking-[-0.01em]">{NINE_AGENTS.name}</span>
        {suffix ? ` ${suffix}` : null}
      </span>
    </>
  );
  const base = cn("inline-flex items-center gap-1.5", className);
  return link ? (
    <a
      href={NINE_AGENTS.url}
      target="_blank"
      rel="noopener"
      className={cn(base, "rounded-md outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50")}
    >
      {body}
    </a>
  ) : (
    <span className={base}>{body}</span>
  );
}
