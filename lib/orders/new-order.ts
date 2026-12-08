import { z } from "zod";
import { mobileOptional, optionalText, uuidOptional } from "@/lib/validation/common";
import { guestsOptional, type OpenOrderInput } from "@/lib/validation/restaurant";
import { ORDER_TYPES, type OrderType, type StaffOrderChannel } from "@/lib/restaurant/types";

/**
 * The "New order" form (/app/orders/new) and the quick starts on the board.
 * The form schema is checked in the browser; openOrderSchema checks it again
 * on the server and open_order once more in the database.
 */

export const newOrderFormSchema = z
  .object({
    order_type: z.enum(ORDER_TYPES, { message: "Pick dine-in, takeaway or delivery" }),
    table_id: uuidOptional,
    guests: guestsOptional,
    customer_name: optionalText(100),
    customer_phone: mobileOptional,
    delivery_address: optionalText(400),
    note: optionalText(300),
    /** The order came in on the phone (channel `phone`). */
    phone_order: z.boolean().default(false),
  })
  .superRefine((v, ctx) => {
    if (v.order_type === "delivery" && !v.delivery_address) {
      ctx.addIssue({ code: "custom", path: ["delivery_address"], message: "Enter the delivery address" });
    }
    if (v.phone_order && !v.customer_phone) {
      ctx.addIssue({ code: "custom", path: ["customer_phone"], message: "Enter the guest's mobile number so you can call back" });
    }
  });

export type NewOrderFormInput = z.input<typeof newOrderFormSchema>;
export type NewOrderFormData = z.output<typeof newOrderFormSchema>;

/**
 * How the order came in: on the phone; at a table (a captain's order, which
 * also records who serves the table); otherwise at the counter.
 */
export function channelFor(v: { order_type: OrderType; table_id: string | null; phone_order: boolean }): StaffOrderChannel {
  if (v.phone_order) return "phone";
  if (v.order_type === "dine_in" && v.table_id) return "captain";
  return "counter";
}

/** The open_order payload. Tables and guests only go with dine-in; the address only with delivery. */
export function buildOpenOrderInput(data: NewOrderFormData, opts: { outletId: string; clientUuid: string }): OpenOrderInput {
  const dineIn = data.order_type === "dine_in";
  const tableId = dineIn ? data.table_id : null;
  return {
    client_uuid: opts.clientUuid,
    outlet_id: opts.outletId,
    order_type: data.order_type,
    channel: channelFor({ order_type: data.order_type, table_id: tableId, phone_order: data.phone_order }),
    table_id: tableId,
    guests: dineIn ? data.guests : null,
    customer_name: data.customer_name,
    customer_phone: data.customer_phone,
    delivery_address: data.order_type === "delivery" ? data.delivery_address : null,
    note: data.note,
  };
}

/** `?type=` of /app/orders/new (the board's "Phone / delivery order" sends `delivery`). */
export function parseOrderType(value: string | null | undefined): OrderType | null {
  return ORDER_TYPES.includes(value as OrderType) ? (value as OrderType) : null;
}
