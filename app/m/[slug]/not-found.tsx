import { UtensilsCrossed } from "lucide-react";
import { MenuMessage } from "@/components/public-menu/menu-message";

/** Same page for an unknown address, a switched-off menu and an inactive outlet. */
export default function PublicMenuNotFound() {
  return (
    <MenuMessage icon={UtensilsCrossed} title="This menu is not available">
      The link may be wrong, or the restaurant may have taken its menu offline. Please ask the staff for the menu.
    </MenuMessage>
  );
}
