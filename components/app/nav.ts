import {
  BarChart3,
  Boxes,
  Building2,
  Home,
  Package,
  ReceiptText,
  ScanBarcode,
  Settings,
  ShoppingBag,
  Truck,
  Users,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import type { Permission } from "@/lib/auth/permissions";

export interface NavItem {
  href: string;
  label: string;
  /** One line shown on the phone "More" screen. */
  hint: string;
  icon: LucideIcon;
  /** Shown when the user has ANY of these permissions. */
  perms: Permission[];
  group: "Sell" | "Stock" | "People" | "Business";
  /** Icon tint on the phone "More" screen. */
  tint: "navy" | "orange" | "teal" | "violet" | "sky" | "rose";
}

/** Billing is the main job, so it is a button of its own rather than a list item. */
export const NEW_BILL = { href: "/app/pos", label: "New bill", icon: ScanBarcode, perms: ["sales.create"] as Permission[] };

export const NAV_ITEMS: NavItem[] = [
  { href: "/app/dashboard", label: "Home", hint: "Today's sales at a glance", icon: Home, perms: ["dashboard.view"], group: "Sell", tint: "navy" },
  { href: "/app/sales", label: "Sales", hint: "Every bill you've made", icon: ReceiptText, perms: ["sales.view_all", "sales.view_own"], group: "Sell", tint: "orange" },
  { href: "/app/shipments", label: "Shipments", hint: "Courier parcels and tracking", icon: Truck, perms: ["shipments.view"], group: "Sell", tint: "sky" },
  { href: "/app/products", label: "Products", hint: "What you sell, with prices", icon: Package, perms: ["products.view"], group: "Stock", tint: "teal" },
  { href: "/app/inventory", label: "Stock", hint: "How much is on the shelf", icon: Boxes, perms: ["inventory.view"], group: "Stock", tint: "violet" },
  { href: "/app/purchases", label: "Purchases", hint: "Bills from your suppliers", icon: ShoppingBag, perms: ["purchases.view"], group: "Stock", tint: "orange" },
  { href: "/app/customers", label: "Customers", hint: "Buyers and their dues", icon: UsersRound, perms: ["customers.view"], group: "People", tint: "teal" },
  { href: "/app/vendors", label: "Vendors", hint: "Suppliers you buy from", icon: Building2, perms: ["vendors.manage", "purchases.view"], group: "People", tint: "sky" },
  { href: "/app/staff", label: "Staff", hint: "Logins and what they can do", icon: Users, perms: ["staff.manage"], group: "People", tint: "rose" },
  { href: "/app/reports", label: "Reports", hint: "Downloads for your CA", icon: BarChart3, perms: ["reports.view"], group: "Business", tint: "violet" },
  { href: "/app/settings", label: "Settings", hint: "Shop, invoice and printer", icon: Settings, perms: ["settings.manage"], group: "Business", tint: "navy" },
];

export const NAV_GROUPS: NavItem["group"][] = ["Sell", "Stock", "People", "Business"];

export const TINTS: Record<NavItem["tint"], string> = {
  navy: "bg-navy/10 text-navy",
  orange: "bg-saffron/15 text-[#b85f00]",
  teal: "bg-mint/15 text-[#0b7f76]",
  violet: "bg-violet-100 text-violet-700",
  sky: "bg-sky-100 text-sky-700",
  rose: "bg-rose-100 text-rose-700",
};

export function allowedItems(permissions: string[]): NavItem[] {
  const allowed = new Set(permissions);
  return NAV_ITEMS.filter((item) => item.perms.some((p) => allowed.has(p)));
}

export function canBill(permissions: string[]): boolean {
  return NEW_BILL.perms.some((p) => permissions.includes(p));
}

export function isActivePath(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}
