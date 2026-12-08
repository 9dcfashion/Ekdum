import type { FoodType, OrderStatus } from "@/lib/restaurant/types";

/** A table in the "Change table" dialog (lib/orders/actions.ts loadFloorAction). */
export interface FloorTarget {
  id: string;
  name: string;
  area: string | null;
  seats: number;
  /** Another order sits here (its number), or null when the table is free. */
  busyWith: number | null;
  /** This order's own table. */
  current: boolean;
}

/** A running order in the "Merge" dialog. */
export interface MergeTarget {
  id: string;
  order_no: number;
  title: string;
  status: OrderStatus;
  item_count: number;
  total_paise: number;
  created_at: string;
}

/** One dish of an order waiting to be accepted, as the board lists it (lib/orders/queries.ts loadWaitingOrders). */
export interface BoardItem {
  id: string;
  name: string;
  variant_label: string | null;
  quantity: number;
  modifiers: string[];
  note: string | null;
  food_type: FoodType | null;
}
