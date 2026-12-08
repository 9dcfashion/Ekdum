import { StatusBadge } from "@/components/shared/status-badge";

/**
 * What the guest said yes to: bills on WhatsApp and/or offers on WhatsApp.
 * Renders nothing when they said yes to neither (unless `showNone`).
 */
export function ConsentBadges({
  whatsapp,
  marketing,
  showNone = false,
}: {
  whatsapp: boolean;
  marketing: boolean;
  showNone?: boolean;
}) {
  if (!whatsapp && !marketing) {
    return showNone ? <span className="text-muted-foreground">-</span> : null;
  }
  return (
    <>
      {whatsapp ? <StatusBadge label="WhatsApp bills" tone="green" /> : null}
      {marketing ? <StatusBadge label="Offers" tone="blue" /> : null}
    </>
  );
}
