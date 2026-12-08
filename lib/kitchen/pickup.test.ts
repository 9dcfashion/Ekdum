import { describe, expect, it } from "vitest";
import {
  countPickupItems,
  isReadyToCollect,
  isTodaysPickup,
  LATE_NIGHT_WINDOW_MS,
  newlyReady,
  partitionPickup,
  pickupWindowStart,
  type PickupOrder,
} from "./pickup";

function order(id: string, over: Partial<PickupOrder> = {}): PickupOrder {
  return {
    id,
    order_no: Number(id.replace(/\D/g, "")) || 1,
    order_date: "2026-12-08",
    order_type: "takeaway",
    channel: "counter",
    status: "settled",
    customer_name: null,
    created_at: "2026-12-08T08:00:00.000Z",
    ready_at: null,
    handed_over_at: null,
    cooking: 0,
    ready: 0,
    served: 0,
    ...over,
  };
}

describe("pickup screen", () => {
  it("counts kitchen items and ignores void and unsent ones", () => {
    expect(countPickupItems(["new", "sent", "preparing", "ready", "ready", "served", "void", "pending"])).toEqual({
      cooking: 2,
      ready: 2,
      served: 1,
    });
  });

  it("splits orders into preparing and ready", () => {
    const board = partitionPickup([
      // Something still cooking.
      order("o1", { cooking: 2, created_at: "2026-12-08T08:02:00.000Z", customer_name: "Riya Sharma" }),
      // Ready and waiting at the pass.
      order("o2", { ready: 2, ready_at: "2026-12-08T08:05:00.000Z" }),
      order("o3", { ready: 1, ready_at: "2026-12-08T08:07:00.000Z", customer_name: "Arjun" }),
      // Part ready but more food coming: still preparing.
      order("o4", { cooking: 1, ready: 1, created_at: "2026-12-08T08:01:00.000Z" }),
      // Handed over: gone.
      order("o5", { served: 2, ready_at: "2026-12-08T08:03:00.000Z", handed_over_at: "2026-12-08T08:04:00.000Z" }),
      // Everything served by hand without a hand-over: gone too.
      order("o6", { served: 1, ready_at: "2026-12-08T08:03:00.000Z" }),
      // Nothing sent to the kitchen yet: not on the screen.
      order("o7", { status: "open" }),
      // Waiting for staff to accept, or cancelled: never shown.
      order("o8", { status: "pending", cooking: 1 }),
      order("o9", { status: "cancelled", ready: 1, ready_at: "2026-12-08T08:03:00.000Z" }),
    ]);
    expect(board.preparing.map((t) => t.order_no)).toEqual([4, 1]);
    expect(board.preparing[1]).toMatchObject({ order_id: "o1", name: "Riya", since: "2026-12-08T08:02:00.000Z" });
    // Newest ready on top.
    expect(board.ready.map((t) => t.order_no)).toEqual([3, 2]);
    expect(board.ready[0]).toMatchObject({ name: "Arjun", since: "2026-12-08T08:07:00.000Z" });
    expect(board.ready[1].name).toBeNull();
  });

  it("brings a handed-over token back when a new KOT goes in", () => {
    // send_kot clears handed_over_at and ready_at, so the order is cooking again.
    const board = partitionPickup([order("o1", { cooking: 1, served: 2 })]);
    expect(board.preparing.map((t) => t.order_id)).toEqual(["o1"]);
    expect(board.ready).toEqual([]);
  });

  it("shows the rest of an order that was handed over while a second KOT was still cooking", () => {
    // Handed over at 08:04 (first KOT), the second KOT turned ready at 08:09: the guest is waiting again.
    const late = order("o1", { ready: 1, served: 2, ready_at: "2026-12-08T08:09:00.000Z", handed_over_at: "2026-12-08T08:04:00.000Z" });
    expect(isReadyToCollect(late)).toBe(true);
    expect(partitionPickup([late]).ready.map((t) => t.order_id)).toEqual(["o1"]);
    // Handed over after it became ready: gone.
    const done = order("o2", { ready: 0, served: 2, ready_at: "2026-12-08T08:03:00.000Z", handed_over_at: "2026-12-08T08:04:00.000Z" });
    expect(isReadyToCollect(done)).toBe(false);
    expect(isReadyToCollect({ ready: 1, ready_at: "2026-12-08T08:03:00.000Z", handed_over_at: "2026-12-08T08:04:00.000Z" })).toBe(false);
    expect(isReadyToCollect({ ready: 1, ready_at: null, handed_over_at: null })).toBe(false);
  });

  it("reads from IST midnight, or six hours back just after midnight", () => {
    // 14:00 IST: from midnight IST (18:30 UTC the day before).
    expect(pickupWindowStart("2026-12-08", Date.parse("2026-12-08T08:30:00.000Z"))).toBe("2026-12-07T18:30:00.000Z");
    // 00:30 IST: six hours back (18:30 IST the evening before).
    expect(pickupWindowStart("2026-12-09", Date.parse("2026-12-08T19:00:00.000Z"))).toBe("2026-12-08T13:00:00.000Z");
  });

  it("keeps last night's tokens for a few hours after midnight", () => {
    const now = Date.parse("2026-12-08T19:00:00.000Z"); // 00:30 IST on 9 Dec
    const lateNight = order("o1", { order_date: "2026-12-08", created_at: "2026-12-08T18:20:00.000Z" });
    expect(isTodaysPickup(lateNight, "2026-12-09", now)).toBe(true);
    const morning = order("o2", { order_date: "2026-12-08", created_at: "2026-12-08T03:00:00.000Z" });
    expect(isTodaysPickup(morning, "2026-12-09", now)).toBe(false);
    expect(isTodaysPickup(order("o3", { order_date: "2026-12-09" }), "2026-12-09", now)).toBe(true);
    expect(isTodaysPickup(order("o4", { created_at: new Date(now - LATE_NIGHT_WINDOW_MS - 1).toISOString() }), "2026-12-09", now)).toBe(
      false,
    );
  });

  it("finds tokens that just turned ready", () => {
    const ready = partitionPickup([
      order("o1", { ready: 1, ready_at: "2026-12-08T08:05:00.000Z" }),
      order("o2", { ready: 1, ready_at: "2026-12-08T08:06:00.000Z" }),
    ]).ready;
    expect(newlyReady(new Set(["o1"]), ready).map((t) => t.order_id)).toEqual(["o2"]);
    expect(newlyReady(new Set(["o1", "o2"]), ready)).toEqual([]);
  });
});
