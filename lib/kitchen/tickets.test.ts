import { describe, expect, it } from "vitest";
import {
  alertMinutesOf,
  applyItemStatus,
  bumpItemIds,
  formatElapsed,
  guestFirstName,
  nextItemStatus,
  orderReadyItemIds,
  readyItemIds,
  resolveStation,
  splitItemName,
  splitTickets,
  ticketElapsedMs,
  ticketReadyAt,
  ticketsForStation,
  timerTone,
  unseenTicketIds,
  type KdsItem,
  type KdsTicket,
} from "./tickets";

const BAR = "station-bar";
const GRILL = "station-grill";

function item(id: string, over: Partial<KdsItem> = {}): KdsItem {
  return {
    id,
    name: "Cold coffee",
    variant_label: null,
    quantity: 1,
    unit_code: "NOS",
    modifiers: [],
    note: null,
    status: "sent",
    station_id: null,
    sent_at: "2026-12-08T08:00:00.000Z",
    ready_at: null,
    food_type: "veg",
    ...over,
  };
}

function ticket(kotId: string, items: KdsItem[], over: Partial<KdsTicket> = {}): KdsTicket {
  return {
    kot_id: kotId,
    kot_no: Number(kotId.replace(/\D/g, "")) || 1,
    order_id: `order-${kotId}`,
    order_no: 7,
    order_type: "takeaway",
    channel: "counter",
    table_name: null,
    customer_name: null,
    order_note: null,
    created_at: "2026-12-08T08:00:00.000Z",
    age_minutes: 0,
    items,
    all_ready: items.every((i) => i.status === "ready"),
    ...over,
  };
}

describe("timer", () => {
  it("is amber from half the alert time and orange (late) from the alert time", () => {
    const min = 60_000;
    expect(timerTone(0, 10)).toBe("ok");
    expect(timerTone(5 * min - 1, 10)).toBe("ok");
    expect(timerTone(5 * min, 10)).toBe("warn");
    expect(timerTone(10 * min - 1, 10)).toBe("warn");
    expect(timerTone(10 * min, 10)).toBe("late");
    expect(timerTone(90 * min, 10)).toBe("late");
    // A one-minute alert turns amber at 30 seconds.
    expect(timerTone(29_999, 1)).toBe("ok");
    expect(timerTone(30_000, 1)).toBe("warn");
    expect(timerTone(60_000, 1)).toBe("late");
  });

  it("falls back to 10 minutes for an odd setting", () => {
    expect(alertMinutesOf(15)).toBe(15);
    expect(alertMinutesOf("7")).toBe(7);
    expect(alertMinutesOf(0)).toBe(10);
    expect(alertMinutesOf(500)).toBe(10);
    expect(alertMinutesOf(null)).toBe(10);
    expect(timerTone(6 * 60_000, 0)).toBe("warn");
  });

  it("formats mm:ss, and h:mm:ss past an hour, never negative", () => {
    expect(formatElapsed(0)).toBe("00:00");
    expect(formatElapsed(65_400)).toBe("01:05");
    expect(formatElapsed(59 * 60_000 + 59_999)).toBe("59:59");
    expect(formatElapsed(3_600_000 + 4 * 60_000 + 7_000)).toBe("1:04:07");
    expect(formatElapsed(-5_000)).toBe("00:00");
  });

  it("counts from the KOT time, or from the loader's age before the clock runs", () => {
    const t = ticket("k1", [item("a")], { created_at: "2026-12-08T08:00:00.000Z", age_minutes: 3 });
    expect(ticketElapsedMs(t, Date.parse("2026-12-08T08:02:30.000Z"))).toBe(150_000);
    expect(ticketElapsedMs(t, 0)).toBe(180_000);
    // A device clock slightly behind the server never shows a negative time.
    expect(ticketElapsedMs(t, Date.parse("2026-12-08T07:59:58.000Z"))).toBe(0);
  });
});

describe("stations", () => {
  const tickets = [
    ticket("k1", [item("a", { station_id: BAR }), item("b", { station_id: GRILL, status: "ready" }), item("c", { station_id: null })]),
    ticket("k2", [item("d", { station_id: GRILL })]),
    ticket("k3", [item("e", { station_id: BAR, status: "ready" })]),
  ];

  it("shows a station its own items plus items with no station", () => {
    const bar = ticketsForStation(tickets, BAR);
    expect(bar.map((t) => t.kot_id)).toEqual(["k1", "k3"]);
    expect(bar[0].items.map((i) => i.id)).toEqual(["a", "c"]);
    expect(bar[0].all_ready).toBe(false);
    expect(bar[1].all_ready).toBe(true);

    const grill = ticketsForStation(tickets, GRILL);
    expect(grill.map((t) => t.kot_id)).toEqual(["k1", "k2"]);
    expect(grill[0].items.map((i) => i.id)).toEqual(["b", "c"]);
  });

  it("treats an item of a switched-off station as unassigned, so every station still sees it", () => {
    const OLD = "station-old";
    const withOld = [ticket("k9", [item("x", { station_id: OLD }), item("y", { station_id: GRILL })])];
    const active = [
      { id: BAR, name: "Bar" },
      { id: GRILL, name: "Grill" },
    ];
    expect(ticketsForStation(withOld, BAR, active)[0].items.map((i) => i.id)).toEqual(["x"]);
    expect(ticketsForStation(withOld, GRILL, active)[0].items.map((i) => i.id)).toEqual(["x", "y"]);
    // Without the station list there is nothing to compare with: only its own and unassigned items.
    expect(ticketsForStation(withOld, BAR)).toEqual([]);
  });

  it("shows everything for All and does not change the input", () => {
    expect(ticketsForStation(tickets, null)).toEqual(tickets);
    expect(tickets[0].items).toHaveLength(3);
  });

  it("treats an unknown station in the link as All", () => {
    const stations = [{ id: BAR, name: "Bar" }];
    expect(resolveStation(BAR, stations)).toBe(BAR);
    expect(resolveStation("deleted-station", stations)).toBeNull();
    expect(resolveStation(null, stations)).toBeNull();
    expect(resolveStation("", stations)).toBeNull();
  });
});

describe("cooking and ready", () => {
  it("puts cooking tickets oldest first and the ready tray newest first", () => {
    const tickets = [
      ticket("k3", [item("c")], { created_at: "2026-12-08T08:05:00.000Z" }),
      ticket("k1", [item("a")], { created_at: "2026-12-08T08:01:00.000Z" }),
      ticket("k2", [item("b")], { created_at: "2026-12-08T08:01:00.000Z", kot_no: 2 }),
      ticket("k4", [item("d", { status: "ready", ready_at: "2026-12-08T08:10:00.000Z" })], { created_at: "2026-12-08T08:00:00.000Z" }),
      ticket("k5", [item("e", { status: "ready", ready_at: "2026-12-08T08:12:00.000Z" })], { created_at: "2026-12-08T07:59:00.000Z" }),
    ];
    const { cooking, ready } = splitTickets(tickets);
    expect(cooking.map((t) => t.kot_id)).toEqual(["k1", "k2", "k3"]);
    expect(ready.map((t) => t.kot_id)).toEqual(["k5", "k4"]);
  });

  it("keeps a partly ready ticket on the board and skips empty ones", () => {
    const { cooking, ready } = splitTickets([
      ticket("k1", [item("a", { status: "ready" }), item("b", { status: "preparing" })]),
      ticket("k2", []),
    ]);
    expect(cooking.map((t) => t.kot_id)).toEqual(["k1"]);
    expect(ready).toEqual([]);
  });

  it("knows when the last item became ready", () => {
    expect(
      ticketReadyAt(
        ticket("k1", [
          item("a", { status: "ready", ready_at: "2026-12-08T08:03:00.000Z" }),
          item("b", { status: "ready", ready_at: "2026-12-08T08:04:00.000Z" }),
        ]),
      ),
    ).toBe("2026-12-08T08:04:00.000Z");
    expect(ticketReadyAt(ticket("k2", [item("a", { status: "ready" }), item("b")]))).toBeNull();
  });
});

describe("taps", () => {
  it("cycles an item: new → cooking → ready → back to cooking", () => {
    expect(nextItemStatus("sent")).toBe("preparing");
    expect(nextItemStatus("preparing")).toBe("ready");
    expect(nextItemStatus("ready")).toBe("preparing");
    expect(nextItemStatus("served")).toBeNull();
    expect(nextItemStatus("void")).toBeNull();
    expect(nextItemStatus("new")).toBeNull();
  });

  it("bumps what is not ready, recalls what is ready, and hands over a whole order", () => {
    const t1 = ticket("k1", [item("a"), item("b", { status: "preparing" }), item("c", { status: "ready" })], { order_id: "o1" });
    const t2 = ticket("k2", [item("d", { status: "ready" })], { order_id: "o1" });
    const t3 = ticket("k3", [item("e", { status: "ready" })], { order_id: "o2" });
    expect(bumpItemIds(t1)).toEqual(["a", "b"]);
    expect(readyItemIds(t1)).toEqual(["c"]);
    expect(orderReadyItemIds([t1, t2, t3], "o1")).toEqual(["c", "d"]);
  });

  it("applies a change before the server confirms it", () => {
    const at = "2026-12-08T08:09:00.000Z";
    const tickets = [ticket("k1", [item("a"), item("b", { status: "preparing" })]), ticket("k2", [item("c", { status: "ready" })])];

    const bumped = applyItemStatus(tickets, ["a", "b"], "ready", at);
    expect(bumped[0].items.map((i) => [i.status, i.ready_at])).toEqual([
      ["ready", at],
      ["ready", at],
    ]);
    expect(bumped[0].all_ready).toBe(true);
    expect(bumped[1]).toBe(tickets[1]);

    const recalled = applyItemStatus(bumped, ["a"], "preparing", at);
    expect(recalled[0].items[0]).toMatchObject({ status: "preparing", ready_at: null });
    expect(recalled[0].all_ready).toBe(false);

    // Served items leave the screen, and an empty ticket with them.
    const served = applyItemStatus(tickets, ["c"], "served", at);
    expect(served.map((t) => t.kot_id)).toEqual(["k1"]);
    expect(applyItemStatus(tickets, [], "ready", at)).toEqual(tickets);
  });

  it("finds tickets this screen has not seen", () => {
    const seen = new Set(["k1", "k2"]);
    expect(unseenTicketIds(seen, [{ kot_id: "k1" }, { kot_id: "k3" }, { kot_id: "k4" }])).toEqual(["k3", "k4"]);
    expect(unseenTicketIds(seen, [{ kot_id: "k2" }])).toEqual([]);
  });
});

describe("display", () => {
  it("splits the size from the dish name unless the name already has it", () => {
    expect(splitItemName({ name: "Latte", variant_label: "Large" })).toEqual({ name: "Latte", size: "Large" });
    expect(splitItemName({ name: "Latte (Large)", variant_label: "Large" })).toEqual({ name: "Latte (Large)", size: null });
    expect(splitItemName({ name: " Brownie ", variant_label: null })).toEqual({ name: "Brownie", size: null });
  });

  it("calls the guest by first name", () => {
    expect(guestFirstName("Riya Sharma")).toBe("Riya");
    expect(guestFirstName("  Arjun  ")).toBe("Arjun");
    expect(guestFirstName("")).toBeNull();
    expect(guestFirstName(null)).toBeNull();
    expect(guestFirstName("Venkatanarasimharajuvaripeta")).toBe("Venkatanarasi…");
  });
});
