import { describe, expect, it } from "vitest";
import type { PublicAddOnGroup, PublicDish, PublicMenuCategory } from "@/lib/public-menu/types";
import {
  addLine,
  buildMenuIndex,
  cartStorageKey,
  lastOrderStorageKey,
  lineKey,
  parseStoredCart,
  parseStoredGuest,
  parseStoredOrder,
  quantitiesByDish,
  removeLine,
  resolveCart,
  serializeCart,
  setLineQuantity,
  toOrderItems,
  type CartLine,
} from "./cart";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const CHAI = id(1);
const LATTE = id(2);
const LATTE_REG = id(3);
const LATTE_LARGE = id(4);
const SANDWICH = id(5);
const MILK = id(10);
const REGULAR_MILK = id(11);
const OAT = id(12);
const EXTRAS = id(20);
const SHOT = id(21);
const CREAM = id(22);

function dish(over: Partial<PublicDish> & Pick<PublicDish, "id" | "name">): PublicDish {
  return {
    description: null,
    food_type: "veg",
    image_url: null,
    price_paise: 0,
    from_price_paise: 0,
    price_includes_tax: true,
    gst_rate: 5,
    has_sizes: false,
    sizes: [],
    add_on_group_ids: [],
    sold_out: false,
    ...over,
  };
}

const groups: PublicAddOnGroup[] = [
  {
    id: MILK,
    name: "Milk",
    min_select: 1,
    max_select: 1,
    add_ons: [
      { id: REGULAR_MILK, name: "Regular milk", price_paise: 0 },
      { id: OAT, name: "Oat milk", price_paise: 30_00 },
    ],
  },
  {
    id: EXTRAS,
    name: "Extras",
    min_select: 0,
    max_select: 2,
    add_ons: [
      { id: SHOT, name: "Extra shot", price_paise: 40_00 },
      { id: CREAM, name: "Whipped cream", price_paise: 20_00 },
    ],
  },
];

function menu(over: { chaiSoldOut?: boolean; largeSoldOut?: boolean; withSandwich?: boolean } = {}): PublicMenuCategory[] {
  return [
    {
      id: null,
      key: "other",
      name: "Drinks",
      dishes: [
        dish({ id: CHAI, name: "Masala Chai", price_paise: 40_00, sold_out: !!over.chaiSoldOut }),
        dish({
          id: LATTE,
          name: "Latte",
          has_sizes: true,
          add_on_group_ids: [MILK, EXTRAS],
          sizes: [
            { id: LATTE_REG, label: "Regular", price_paise: 120_00, price_includes_tax: true, gst_rate: 5, sold_out: false },
            { id: LATTE_LARGE, label: "Large", price_paise: 150_00, price_includes_tax: true, gst_rate: 5, sold_out: !!over.largeSoldOut },
          ],
        }),
        ...(over.withSandwich === false
          ? []
          : [dish({ id: SANDWICH, name: "Veg Sandwich", price_paise: 120_00, price_includes_tax: false })]),
      ],
    },
  ];
}

const chai = (quantity = 1, note: string | null = null): CartLine => ({ product_id: CHAI, dish_id: CHAI, quantity, modifier_ids: [], note });
const latte = (size: string, mods: string[], quantity = 1): CartLine => ({ product_id: size, dish_id: LATTE, quantity, modifier_ids: mods, note: null });

describe("adding to the cart", () => {
  it("adds up the same dish with the same add-ons and note, and keeps different ones apart", () => {
    let lines: CartLine[] = [];
    for (const entry of [chai(1), chai(2), chai(1, "No sugar"), latte(LATTE_REG, [REGULAR_MILK]), latte(LATTE_REG, [REGULAR_MILK])]) {
      const r = addLine(lines, entry);
      if (!r.ok) throw new Error("full");
      lines = r.lines;
    }
    expect(lines.map((l) => [l.product_id, l.quantity, l.note])).toEqual([
      [CHAI, 3, null],
      [CHAI, 1, "No sugar"],
      [LATTE_REG, 2, null],
    ]);
    // Add-on order and note case do not make a new line.
    expect(lineKey({ product_id: LATTE_REG, modifier_ids: [SHOT, OAT], note: " Hot " })).toBe(
      lineKey({ product_id: LATTE_REG, modifier_ids: [OAT, SHOT], note: "hot" }),
    );
  });

  it("caps a line at 99 and the cart at 30 lines", () => {
    const big = addLine([chai(98)], chai(5));
    expect(big.ok && big.lines[0].quantity).toBe(99);
    const full = Array.from({ length: 30 }, (_, i) => chai(1, `note ${i}`));
    expect(addLine(full, chai(1, "one more"))).toEqual({ ok: false, reason: "full" });
    // Adding to a line already there still works when the cart is full.
    const more = addLine(full, chai(1, "note 3"));
    expect(more.ok && more.lines[3].quantity).toBe(2);
  });

  it("changes and removes lines", () => {
    const lines = [chai(2), latte(LATTE_LARGE, [OAT])];
    const key = lineKey(lines[0]);
    expect(setLineQuantity(lines, key, 5)[0].quantity).toBe(5);
    expect(setLineQuantity(lines, key, 0)).toHaveLength(1);
    expect(setLineQuantity(lines, key, 500)[0].quantity).toBe(99);
    expect(removeLine(lines, lineKey(lines[1]))).toEqual([chai(2)]);
    expect(quantitiesByDish([chai(2), latte(LATTE_LARGE, [OAT]), latte(LATTE_REG, [REGULAR_MILK], 3)])).toEqual(
      new Map([
        [CHAI, 2],
        [LATTE, 4],
      ]),
    );
  });
});

describe("pricing the cart from the menu on screen", () => {
  it("prices dishes, sizes and add-ons, and sends only ids and quantities", () => {
    const index = buildMenuIndex(menu(), groups);
    const cart = resolveCart([chai(2), latte(LATTE_LARGE, [OAT, SHOT], 2)], index, true);
    expect(cart.lines.map((l) => [l.label, l.unitPricePaise, l.linePaise, l.addOns])).toEqual([
      ["Masala Chai", 40_00, 80_00, []],
      ["Latte (Large)", 220_00, 440_00, ["Oat milk", "Extra shot"]],
    ]);
    expect(cart).toMatchObject({ count: 4, totalPaise: 520_00, problems: 0, addsGst: false });
    expect(toOrderItems(cart)).toEqual([
      { product_id: CHAI, quantity: 2, modifier_ids: [], note: null },
      { product_id: LATTE_LARGE, quantity: 2, modifier_ids: [OAT, SHOT], note: null },
    ]);
  });

  it("says when a price is before GST, unless the seller does not charge GST", () => {
    const index = buildMenuIndex(menu(), groups);
    const sandwich: CartLine = { product_id: SANDWICH, dish_id: SANDWICH, quantity: 1, modifier_ids: [], note: null };
    expect(resolveCart([sandwich], index, true).addsGst).toBe(true);
    expect(resolveCart([sandwich], index, false).addsGst).toBe(false);
  });

  it("flags sold-out dishes and changed add-ons, leaves them out of the total, and drops dishes that left the menu", () => {
    const index = buildMenuIndex(menu({ chaiSoldOut: true, largeSoldOut: true, withSandwich: false }), groups);
    const sandwich: CartLine = { product_id: SANDWICH, dish_id: SANDWICH, quantity: 1, modifier_ids: [], note: null };
    const cart = resolveCart(
      [chai(1), latte(LATTE_LARGE, [OAT]), latte(LATTE_REG, [OAT, REGULAR_MILK]), latte(LATTE_REG, [OAT]), sandwich],
      index,
      true,
    );
    expect(cart.lines.map((l) => [l.label, l.problem])).toEqual([
      ["Masala Chai", "sold_out"],
      ["Latte (Large)", "sold_out"],
      ["Latte (Regular)", "changed"], // two milks
      ["Latte (Regular)", null],
    ]);
    expect(cart).toMatchObject({ count: 1, totalPaise: 150_00, problems: 3 });
    expect(toOrderItems(cart)).toHaveLength(1);
  });

  it("does not let a size be ordered under another dish", () => {
    const index = buildMenuIndex(menu(), groups);
    const odd: CartLine = { product_id: LATTE_REG, dish_id: CHAI, quantity: 1, modifier_ids: [REGULAR_MILK], note: null };
    expect(resolveCart([odd], index, true).lines).toEqual([]);
    // The main dish itself is never orderable.
    const parent: CartLine = { product_id: LATTE, dish_id: LATTE, quantity: 1, modifier_ids: [], note: null };
    expect(resolveCart([parent], index, true).lines).toEqual([]);
  });
});

describe("the cart saved on the phone", () => {
  it("round-trips and ignores anything that is not a cart", () => {
    const lines = [chai(2, "No sugar"), latte(LATTE_REG, [REGULAR_MILK])];
    expect(parseStoredCart(serializeCart(lines))).toEqual(lines);
    for (const junk of [null, "", "{", "[]", "null", '{"lines":5}', JSON.stringify({ lines: [{ product_id: "x" }] })]) {
      expect(parseStoredCart(junk)).toEqual([]);
    }
    const mixed = JSON.stringify({
      lines: [chai(1), { ...chai(1), quantity: 0 }, { ...chai(1), quantity: 1.5 }, { ...chai(1), modifier_ids: ["nope"] }, chai(2)],
    });
    expect(parseStoredCart(mixed)).toEqual([chai(3)]);
  });

  it("keeps one cart per menu and table", () => {
    const token = "a".repeat(64);
    expect(cartStorageKey("brew-and-bun", null)).toBe("sethly.cart.v1.brew-and-bun.web");
    expect(cartStorageKey("brew-and-bun", token)).toBe(`sethly.cart.v1.brew-and-bun.${"a".repeat(16)}`);
    expect(lastOrderStorageKey("brew-and-bun", null)).not.toBe(cartStorageKey("brew-and-bun", null));
  });

  it("remembers the guest and their last order for a while", () => {
    expect(parseStoredGuest(JSON.stringify({ name: "Neha", phone: "98290 12345" }))).toEqual({ name: "Neha", phone: "98290 12345" });
    expect(parseStoredGuest("oops")).toEqual({ name: "", phone: "" });
    const now = Date.UTC(2026, 11, 8, 8, 0);
    const order = { token: "b".repeat(64), orderNo: 41, at: now - 60_000 };
    expect(parseStoredOrder(JSON.stringify(order), now)).toEqual(order);
    expect(parseStoredOrder(JSON.stringify({ ...order, at: now - 13 * 3600_000 }), now)).toBeNull();
    expect(parseStoredOrder(JSON.stringify({ ...order, token: "nope" }), now)).toBeNull();
    expect(parseStoredOrder(null, now)).toBeNull();
  });
});
