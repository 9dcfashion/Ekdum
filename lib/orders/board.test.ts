import { describe, expect, it } from "vitest";
import type { ActiveOrder, FloorPlan, FloorTable } from "@/lib/restaurant/types";
import { busyCount, canHandOver, canPay, groupTablesByArea, kitchenState, splitBoard, tableState, tablesSection } from "./board";

function order(over: Partial<ActiveOrder> = {}): ActiveOrder {
  return {
    id: over.id ?? "o1",
    order_no: 1,
    order_date: "2026-12-08",
    order_type: "takeaway",
    channel: "counter",
    status: "open",
    table_id: null,
    table_name: null,
    guests: null,
    customer_name: null,
    customer_phone: null,
    note: null,
    captain_id: null,
    created_at: "2026-12-08T10:00:00.000Z",
    ready_at: null,
    billed_at: null,
    settled_at: null,
    handed_over_at: null,
    payment_claimed_at: null,
    item_count: 1,
    status_counts: { new: 1 },
    total_paise: 10000,
    ...over,
  };
}

function table(id: string, area: string | null, withOrder = false): FloorTable {
  return {
    id,
    area_id: area,
    name: id.toUpperCase(),
    seats: 4,
    sort_order: 0,
    is_active: true,
    order: withOrder
      ? {
          id: `o-${id}`,
          order_no: 7,
          status: "open",
          guests: 2,
          opened_at: "2026-12-08T10:00:00.000Z",
          billed_at: null,
          ready_at: null,
          payment_claimed_at: null,
          item_count: 2,
          unsent_count: 0,
          total_paise: 50000,
        }
      : null,
  };
}

describe("splitBoard", () => {
  it("puts waiting QR orders first, tables apart and everything else on the token list, oldest first", () => {
    const sections = splitBoard([
      order({ id: "late-token", created_at: "2026-12-08T10:05:00.000Z", order_no: 3 }),
      order({ id: "qr", status: "pending", channel: "qr", table_id: "t1" }),
      order({ id: "table", order_type: "dine_in", table_id: "t2" }),
      order({ id: "early-token", created_at: "2026-12-08T09:00:00.000Z", order_no: 1 }),
      order({ id: "paid", status: "settled", created_at: "2026-12-08T10:10:00.000Z" }),
      order({ id: "gone", status: "cancelled" }),
    ]);
    expect(sections.waiting.map((o) => o.id)).toEqual(["qr"]);
    expect(sections.seated.map((o) => o.id)).toEqual(["table"]);
    expect(sections.tokens.map((o) => o.id)).toEqual(["early-token", "late-token", "paid"]);
  });
});

describe("kitchenState", () => {
  it("follows an order from empty to handed over", () => {
    expect(kitchenState(order({ item_count: 0, status_counts: {} })).key).toBe("empty");
    expect(kitchenState(order({ status_counts: { new: 2 } }))).toMatchObject({ key: "not_sent", unsent: 2, tone: "red" });
    expect(kitchenState(order({ status_counts: { sent: 1, new: 1 } }))).toMatchObject({ key: "preparing", unsent: 1 });
    expect(kitchenState(order({ status_counts: { preparing: 1, ready: 1 } })).key).toBe("preparing");
    expect(kitchenState(order({ ready_at: "2026-12-08T10:09:00Z", status_counts: { ready: 2 } }))).toMatchObject({ key: "ready", label: "Ready" });
    expect(kitchenState(order({ status_counts: { served: 2 } })).label).toBe("Served");
    expect(kitchenState(order({ status_counts: { served: 2 }, handed_over_at: "2026-12-08T10:12:00Z" })).label).toBe("Handed over");
  });

  it("shows ready with dishes still to send, and waiting for QR orders", () => {
    expect(kitchenState(order({ ready_at: "2026-12-08T10:09:00Z", status_counts: { ready: 1, new: 1 } }))).toMatchObject({ key: "ready", unsent: 1 });
    expect(kitchenState(order({ status: "pending", status_counts: { pending: 2 } })).key).toBe("waiting");
    expect(kitchenState(order({ status_counts: { served: 1, new: 1 } })).key).toBe("not_sent");
  });
});

describe("hand over and pay", () => {
  it("hands over only when something is ready", () => {
    expect(canHandOver(order({ status_counts: { ready: 1 } }))).toBe(true);
    expect(canHandOver(order({ status: "settled", status_counts: { ready: 1, served: 1 } }))).toBe(true);
    expect(canHandOver(order({ status_counts: { preparing: 1 } }))).toBe(false);
    expect(canHandOver(order({ status: "pending", status_counts: { ready: 1 } }))).toBe(false);
  });

  it("offers Pay for unpaid orders with items", () => {
    expect(canPay(order())).toBe(true);
    expect(canPay(order({ status: "billed" }))).toBe(true);
    expect(canPay(order({ status: "settled" }))).toBe(false);
    expect(canPay(order({ status: "pending" }))).toBe(false);
    expect(canPay(order({ item_count: 0 }))).toBe(false);
  });
});

describe("tables", () => {
  const plan: FloorPlan = {
    areas: [
      { id: "a1", name: "Inside", sort_order: 0 },
      { id: "a2", name: "Terrace", sort_order: 1 },
      { id: "a3", name: "Empty area", sort_order: 2 },
    ],
    tables: [table("t1", "a1"), table("t2", "a2", true), table("t3", "gone-area"), table("t4", null)],
  };

  it("groups by area in floor order, drops empty areas and keeps loose tables last", () => {
    expect(groupTablesByArea(plan).map((g) => [g.name, g.tables.map((t) => t.id)])).toEqual([
      ["Inside", ["t1"]],
      ["Terrace", ["t2"]],
      ["Other tables", ["t3", "t4"]],
    ]);
    expect(groupTablesByArea({ areas: [], tables: [table("t1", null)] })[0].name).toBe("Tables");
    expect(groupTablesByArea({ areas: [], tables: [] })).toEqual([]);
  });

  it("decides whether the tables section shows", () => {
    expect(tablesSection("counter", 0)).toBe("hidden");
    expect(tablesSection("counter", 3)).toBe("show");
    expect(tablesSection("table", 0)).toBe("setup");
    expect(tablesSection("both", 0)).toBe("setup");
  });

  it("colours a table by its order", () => {
    const busy = table("t9", null, true);
    expect(tableState(table("t1", null))).toBe("free");
    expect(tableState(busy)).toBe("open");
    expect(tableState({ order: { ...busy.order!, status: "billed" } })).toBe("billed");
    expect(tableState({ order: { ...busy.order!, status: "pending" } })).toBe("waiting");
    expect(tableState({ order: { ...busy.order!, ready_at: "2026-12-08T10:00:00Z" } })).toBe("ready");
    expect(tableState({ order: { ...busy.order!, payment_claimed_at: "2026-12-08T10:00:00Z" } })).toBe("claimed");
    expect(busyCount(plan.tables)).toEqual({ busy: 1, total: 4 });
  });
});
