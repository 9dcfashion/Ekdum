import { Star } from "lucide-react";
import { cn } from "@/lib/utils";

const SIZES = { sm: "size-3.5", md: "size-4.5", lg: "size-6" } as const;

/** Five stars, the first `rating` of them filled. Read out as "4 out of 5 stars" unless `label` is given. */
export function StarRating({
  rating,
  size = "sm",
  label,
  className,
}: {
  rating: number;
  size?: keyof typeof SIZES;
  /** What screen readers say instead, e.g. for an average that the stars only round. */
  label?: string;
  className?: string;
}) {
  const filled = Math.max(0, Math.min(5, Math.round(rating)));
  return (
    <span role="img" aria-label={label ?? `${filled} out of 5 stars`} className={cn("inline-flex items-center gap-0.5", className)}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          aria-hidden
          className={cn(SIZES[size], n <= filled ? "fill-saffron text-saffron" : "fill-transparent text-muted-foreground/40")}
        />
      ))}
    </span>
  );
}
