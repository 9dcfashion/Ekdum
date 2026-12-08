"use client";

import { useState } from "react";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { addMenuPackAction } from "@/lib/menu/pack-actions";
import { MENU_PACKS } from "@/lib/menu/packs";
import { useAction } from "@/lib/use-action";
import { useAppRouter as useRouter } from "@/lib/use-app-router";

/**
 * Ready-made starter menus for an empty menu: one tap adds the sections and
 * dishes of a typical café or quick-service menu, which the owner then edits
 * (prices, names, photos).
 */
export function StarterMenu() {
  const router = useRouter();
  const { run, pending } = useAction();
  const [adding, setAdding] = useState<string | null>(null);

  if (MENU_PACKS.length === 0) return null;

  function add(key: string) {
    setAdding(key);
    run(() => addMenuPackAction({ pack: key }), {
      success: (data) =>
        data.added > 0
          ? `${data.added} ${data.added === 1 ? "dish" : "dishes"} added. Check the prices before you take orders.`
          : "These dishes are already on your menu",
      onSuccess: () => {
        setAdding(null);
        router.refresh();
      },
      onError: () => setAdding(null),
    });
  }

  return (
    <section className="mt-6" aria-labelledby="starter-menu-title">
      <h2 id="starter-menu-title" className="flex items-center gap-2 text-base font-semibold">
        <Sparkles className="size-4 text-saffron" aria-hidden /> Add a starter menu
      </h2>
      <p className="mt-0.5 text-sm text-muted-foreground">
        Start with common dishes and sizes, then change names and prices to match your menu card.
      </p>
      <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {MENU_PACKS.map((pack) => {
          const dishes = pack.categories.reduce((sum, c) => sum + c.dishes.length, 0);
          return (
            <li key={pack.key} className="flex flex-col rounded-xl border bg-card p-4">
              <p className="font-semibold">{pack.label}</p>
              <p className="mt-1 flex-1 text-sm text-muted-foreground">{pack.description}</p>
              <p className="mt-2 text-xs text-muted-foreground">
                {dishes} {dishes === 1 ? "dish" : "dishes"} in {pack.categories.length}{" "}
                {pack.categories.length === 1 ? "section" : "sections"}:{" "}
                {pack.categories
                  .slice(0, 4)
                  .map((c) => c.name)
                  .join(", ")}
                {pack.categories.length > 4 ? "…" : ""}
              </p>
              <Button type="button" variant="outline" className="mt-3 h-11 w-full sm:h-10" disabled={pending} onClick={() => add(pack.key)}>
                {pending && adding === pack.key ? "Adding…" : "Add this menu"}
              </Button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
