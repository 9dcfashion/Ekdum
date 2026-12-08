import Link from "next/link";
import type { LucideIcon } from "lucide-react";

/**
 * A full-page message on the public menu routes (menu not found, too many requests,
 * could not load). Mobile-first and free of any restaurant detail, so it is safe for
 * unknown or switched-off menus.
 */
export function MenuMessage({
  icon: Icon,
  title,
  children,
  action,
}: {
  icon: LucideIcon;
  title: string;
  children: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-1 flex-col items-center justify-center px-4 py-16 text-center">
      <div className="flex size-14 items-center justify-center rounded-full bg-muted">
        <Icon className="size-7 text-muted-foreground" aria-hidden />
      </div>
      <h1 className="mt-4 text-lg font-semibold text-balance">{title}</h1>
      <div className="mt-2 text-sm text-pretty text-muted-foreground">{children}</div>
      {action ? <div className="mt-6">{action}</div> : null}
      <p className="mt-12 text-xs text-muted-foreground">
        Powered by{" "}
        <Link href="/restaurants" prefetch={false} className="font-semibold text-foreground underline-offset-4 hover:underline">
          Sethly
        </Link>{" "}
        · made by Nine Agents
      </p>
    </main>
  );
}
