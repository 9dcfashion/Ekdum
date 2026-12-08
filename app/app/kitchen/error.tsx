"use client";

import { ScreenError } from "@/components/kitchen/screen-error";

export default function KitchenError({ error, retry }: { error: unknown; retry: () => void }) {
  return <ScreenError error={error} retry={retry} screen="kitchen screen" />;
}
