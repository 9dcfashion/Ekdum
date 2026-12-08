import { describe, expect, it } from "vitest";
import type { ItemStatus } from "@/lib/restaurant/types";
import { guestStatus, type StatusInput } from "./status";

function order(status: StatusInput["status"], items: ItemStatus[], over: Partial<StatusInput> = {}): StatusInput {
  return { status, order_type: "dine_in", order_no: 41, handed_over_at: null, items: items.map((s) => ({ status: s })), ...over };
}

const current = (s: ReturnType<typeof guestStatus>) => s.steps.find((x) => x.state === "current")?.key ?? null;

describe("what the guest's order page says", () => {
  it("waits for the staff, then follows the kitchen", () => {
    const waiting = guestStatus(order("pending", ["pending", "pending"]));
    expect(waiting).toMatchObject({ stage: "waiting", title: "Waiting for the staff to confirm", live: true });
    expect(current(waiting)).toBe("confirmed");

    expect(guestStatus(order("open", ["new"]))).toMatchObject({ stage: "confirmed", title: "Order confirmed" });
    const cooking = guestStatus(order("open", ["sent", "preparing", "ready"]));
    expect(cooking).toMatchObject({ stage: "preparing", title: "Preparing your order" });
    expect(current(cooking)).toBe("preparing");
    expect(cooking.steps.slice(0, 2).every((s) => s.state === "done")).toBe(true);
  });

  it("tells a takeaway guest to collect their token, and a table guest that food is coming", () => {
    const pickup = guestStatus(order("open", ["ready", "ready", "void"], { order_type: "takeaway" }));
    expect(pickup).toMatchObject({ stage: "ready", title: "Token 41 — please collect" });
    expect(pickup.steps.find((s) => s.key === "ready")?.label).toBe("Ready to collect");
    expect(guestStatus(order("open", ["ready", "served"]))).toMatchObject({ stage: "ready", title: "Coming to your table" });
  });

  it("is served once everything reached the guest", () => {
    expect(guestStatus(order("open", ["served", "served"]))).toMatchObject({ stage: "served", title: "Served. Enjoy your meal!" });
    expect(guestStatus(order("billed", ["served"]))).toMatchObject({ stage: "served", detail: "Your bill is ready." });
    const collected = guestStatus(order("open", ["ready"], { order_type: "takeaway", handed_over_at: "2026-12-08T08:00:00Z" }));
    expect(collected).toMatchObject({ stage: "served", title: "Collected. Enjoy your meal!" });
    expect(current(collected)).toBe("paid");
  });

  it("goes back to 'confirmed' when the guest adds dishes the staff have not sent yet", () => {
    const more = guestStatus(order("open", ["served", "new"]));
    expect(more).toMatchObject({ stage: "confirmed", detail: "The staff will send your new dishes to the kitchen shortly." });
  });

  it("ends when paid or cancelled", () => {
    const paid = guestStatus(order("settled", ["served"]));
    expect(paid).toMatchObject({ stage: "paid", live: false });
    expect(paid.steps.every((s) => s.state === "done")).toBe(true);
    const cancelled = guestStatus(order("cancelled", ["void"]));
    expect(cancelled).toMatchObject({ stage: "cancelled", title: "This order was cancelled", live: false });
    expect(cancelled.steps.map((s) => s.state)).toEqual(["done", "todo", "todo", "todo", "todo"]);
  });
});
