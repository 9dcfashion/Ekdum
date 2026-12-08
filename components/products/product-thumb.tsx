import { Package } from "lucide-react";
import { productImageUrl } from "@/lib/storage";
import { cn } from "@/lib/utils";

/** Small square product photo for lists, with a placeholder when there is none. */
export function ProductThumb({ path, className }: { path: string | null | undefined; className?: string }) {
  const src = productImageUrl(path);
  return (
    <span className={cn("flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-muted", className)}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
      ) : (
        <Package className="size-[45%] text-muted-foreground/60" aria-hidden />
      )}
    </span>
  );
}
