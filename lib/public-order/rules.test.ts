import { describe, expect, it } from "vitest";
import { isStaleMenuError, orderMoreLink, orderingMode, publicOrderError } from "./rules";
import { isOrderToken, placeOrderSchema } from "./schema";

const TABLE = "a".repeat(64);
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

describe("when the menu takes orders", () => {
  const outlet = (qr_ordering: "off" | "staff_accept" | "auto", online_ordering: boolean) => ({ qr_ordering, online_ordering });

  it("takes table orders only from a matching table with table ordering on", () => {
    const token = { kind: "token" as const, token: TABLE };
    expect(orderingMode(outlet("staff_accept", false), token, { name: "T4" })).toEqual({ kind: "table", tableToken: TABLE, tableName: "T4" });
    expect(orderingMode(outlet("auto", false), token, { name: "T4" })).toMatchObject({ kind: "table" });
    expect(orderingMode(outlet("off", true), token, { name: "T4" })).toEqual({ kind: "off" });
    expect(orderingMode(outlet("auto", true), token, null)).toEqual({ kind: "off" });
    expect(orderingMode(outlet("auto", true), { kind: "invalid" }, null)).toEqual({ kind: "off" });
  });

  it("takes web orders from the plain menu only when online ordering is on", () => {
    expect(orderingMode(outlet("off", true), { kind: "none" }, null)).toEqual({ kind: "online" });
    expect(orderingMode(outlet("auto", false), { kind: "none" }, null)).toEqual({ kind: "off" });
  });

  type LinkInput = Parameters<typeof orderMoreLink>[0];
  const order = (over: Partial<Omit<LinkInput, "outlet">> = {}, outlet: Partial<LinkInput["outlet"]> = {}): LinkInput => ({
    status: "open",
    order_type: "dine_in",
    table_token: TABLE,
    ...over,
    outlet: { slug: "brew-and-bun", online_ordering: true, ...outlet },
  });

  it("sends 'Order more' back to the table once the staff accepted the order", () => {
    expect(orderMoreLink(order())).toEqual({ href: `/m/brew-and-bun?t=${TABLE}`, label: "Order more" });
    // Waiting for the staff: the table takes no more dishes yet, and the plain menu would start a takeaway.
    expect(orderMoreLink(order({ status: "pending", table_token: null }))).toBeNull();
    // Table ordering switched off (no token handed out), billed or paid: just the menu.
    expect(orderMoreLink(order({ table_token: null }))).toEqual({ href: "/m/brew-and-bun", label: "See the menu" });
    expect(orderMoreLink(order({ status: "billed", table_token: null }))).toEqual({ href: "/m/brew-and-bun", label: "See the menu" });
    expect(orderMoreLink(order({ status: "settled", table_token: null }))).toEqual({ href: "/m/brew-and-bun", label: "See the menu" });
    expect(orderMoreLink(order({}, { slug: null }))).toBeNull();
  });

  it("offers a takeaway guest 'Order more' only while the web menu takes orders", () => {
    const takeaway = { order_type: "takeaway" as const, table_token: null };
    expect(orderMoreLink(order({ ...takeaway, status: "pending" }))).toEqual({ href: "/m/brew-and-bun", label: "Order more" });
    expect(orderMoreLink(order({ ...takeaway, status: "open" }, { online_ordering: false }))).toEqual({ href: "/m/brew-and-bun", label: "See the menu" });
    expect(orderMoreLink(order({ ...takeaway, status: "settled" }))).toEqual({ href: "/m/brew-and-bun", label: "See the menu" });
  });
});

describe("messages for a failed order", () => {
  it("uses plain words, or the database's message when it names the dish", () => {
    expect(publicOrderError({ hint: "table_busy", message: "x" })).toBe("Your table's order cannot take more dishes right now. Please ask the staff.");
    expect(publicOrderError({ hint: "sold_out", message: '"Cold Coffee" is sold out today.' })).toBe('"Cold Coffee" is sold out today.');
    expect(publicOrderError({ hint: "ordering_off", message: "Ordering from the table is switched off here." })).toBe(
      "Ordering from the table is switched off here.",
    );
  });

  it("never shows a guest an internal error", () => {
    expect(publicOrderError({ hint: null, message: 'relation "orders" does not exist' })).toMatch(/Could not place your order/);
    expect(publicOrderError({ hint: "P0001", message: "boom" }, "Try again")).toBe("Try again");
    expect(publicOrderError(null)).toMatch(/Could not place your order/);
    // Not a key of the message table, even though every object has it.
    expect(publicOrderError({ hint: "constructor", message: "boom" }, "Try again")).toBe("Try again");
    expect(publicOrderError({ hint: "toString", message: "boom" }, "Try again")).toBe("Try again");
  });

  it("knows when the menu on screen is out of date", () => {
    expect(isStaleMenuError({ hint: ["sold_out"] })).toBe(true);
    expect(isStaleMenuError({ hint: ["modifiers_invalid"] })).toBe(true);
    expect(isStaleMenuError({ hint: ["table_busy"] })).toBe(false);
    expect(isStaleMenuError({ name: ["Please enter your name"] })).toBe(false);
    expect(isStaleMenuError(undefined)).toBe(false);
    expect(publicOrderError({ hint: "upi_off", message: "x" })).toMatch(/does not take UPI/);
  });
});

describe("checking an order request", () => {
  const good = {
    client_uuid: id(1),
    slug: "brew-and-bun",
    table_token: TABLE,
    items: [{ product_id: id(2), quantity: 2, modifier_ids: [id(3)], note: " less sugar ", unit_price_paise: 1 }],
    guest: { name: " Neha ", phone: "98290 12345", whatsapp_opt_in: true },
    note: "",
  };

  it("cleans a good request and drops anything that is not ours to send", () => {
    const r = placeOrderSchema.parse(good);
    expect(r).toEqual({
      client_uuid: id(1),
      slug: "brew-and-bun",
      table_token: TABLE,
      items: [{ product_id: id(2), quantity: 2, modifier_ids: [id(3)], note: "less sugar" }],
      guest: { name: "Neha", phone: "+919829012345", whatsapp_opt_in: true, marketing_opt_in: false },
      note: null,
    });
  });

  it("needs a mobile number without a table, a name, and sensible dishes", () => {
    const web = placeOrderSchema.safeParse({ ...good, table_token: null, guest: { name: "Neha" } });
    expect(web.success).toBe(false);
    expect(web.error?.issues[0].path).toEqual(["guest", "phone"]);
    expect(placeOrderSchema.safeParse({ ...good, guest: { name: "  " } }).success).toBe(false);
    expect(placeOrderSchema.safeParse({ ...good, items: [] }).success).toBe(false);
    expect(placeOrderSchema.safeParse({ ...good, items: Array.from({ length: 31 }, () => good.items[0]) }).success).toBe(false);
    for (const quantity of [0, 100, 1.5, "2"]) {
      expect(placeOrderSchema.safeParse({ ...good, items: [{ ...good.items[0], quantity }] }).success).toBe(false);
    }
    expect(placeOrderSchema.safeParse({ ...good, table_token: "T4" }).success).toBe(false);
    expect(placeOrderSchema.safeParse({ ...good, slug: "Brew And Bun" }).success).toBe(false);
  });

  it("knows an order token when it sees one", () => {
    expect(isOrderToken("f".repeat(64))).toBe(true);
    expect(isOrderToken("F".repeat(64))).toBe(false);
    expect(isOrderToken("f".repeat(63))).toBe(false);
    expect(isOrderToken(null)).toBe(false);
  });
});
