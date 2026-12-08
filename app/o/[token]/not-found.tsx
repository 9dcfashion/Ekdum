import { ReceiptText } from "lucide-react";
import { MenuMessage } from "@/components/public-menu/menu-message";

/** Same page for a wrong link and an order that does not exist. */
export default function PublicOrderNotFound() {
  return (
    <MenuMessage icon={ReceiptText} title="This order is not available">
      The link may be wrong or incomplete. Please ask the staff about your order.
    </MenuMessage>
  );
}
