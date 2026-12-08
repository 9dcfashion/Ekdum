"use client";

import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Opens the browser's print window for the QR sheet. */
export function PrintButton({ label = "Print" }: { label?: string }) {
  return (
    <Button variant="brand" className="h-11 sm:h-10" onClick={() => window.print()}>
      <Printer aria-hidden /> {label}
    </Button>
  );
}
