import { describe, expect, it } from "vitest";
import { ITEM_GONE_MESSAGE, friendlyOrderError } from "./errors";

describe("friendlyOrderError", () => {
  it("says what to do and refreshes when another device changed the order", () => {
    expect(friendlyOrderError("This order has just changed. Refresh and try again.")).toEqual({
      message: "This order was just changed on another device. The screen is up to date now, please try again.",
      refresh: true,
    });
    expect(friendlyOrderError("That table already has an open order. Open it from the orders board or pick another table.").refresh).toBe(true);
    expect(friendlyOrderError("This table already has a running order").message).toMatch(/^That table already has an order/);
    expect(friendlyOrderError("The check for this order is already printed. Reopen the order to change it.")).toEqual({
      message: "The check is printed. Reopen the order to change it.",
      refresh: true,
    });
    expect(friendlyOrderError("This order is already paid or cancelled.").refresh).toBe(true);
    expect(friendlyOrderError("This order has already been accepted").message).toBe("Someone has already accepted this order.");
  });

  it("keeps the dish names the database put in the message", () => {
    expect(friendlyOrderError('"Cold Coffee" is sold out today')).toEqual({ message: '"Cold Coffee" is sold out today', refresh: true });
    expect(friendlyOrderError('Choose at least 1 from "Milk"')).toEqual({ message: 'Choose at least 1 from "Milk"', refresh: false });
    expect(friendlyOrderError('"Latte" cannot be marked served now (it is preparing)').refresh).toBe(true);
  });

  it("maps item and permission problems", () => {
    expect(friendlyOrderError("This item has gone to the kitchen. Void it instead.").message).toMatch(/Cancel it with a reason/);
    expect(friendlyOrderError("There are no new items to send to the kitchen.").message).toBe("Everything is already in the kitchen. Add dishes first.");
    expect(friendlyOrderError("You don't have permission to do this").message).toMatch(/Ask the owner or a manager/);
    // A manager-only cancel keeps its own explanation.
    const cancel = "You can't cancel this order. Once food has gone to the kitchen, a manager has to cancel it.";
    expect(friendlyOrderError(cancel)).toEqual({ message: cancel, refresh: false });
  });

  it("treats a refused dish change as a dish that changed elsewhere, and refreshes", () => {
    // lock_restaurant_item answers "Not allowed" when the dish was removed on another device.
    expect(friendlyOrderError("You don't have permission to do this", "item")).toEqual({ message: ITEM_GONE_MESSAGE, refresh: true });
    expect(friendlyOrderError("Not allowed", "item").refresh).toBe(true);
    // Other dish problems keep their own message.
    expect(friendlyOrderError("This item is already cancelled", "item").message).toBe("This item is already cancelled.");
    // On the order itself it stays a permission message.
    expect(friendlyOrderError("Not allowed").message).toMatch(/Ask the owner or a manager/);
  });

  it("says a retried request was already saved", () => {
    expect(friendlyOrderError("Duplicate request id")).toEqual({ message: "This was already saved. The screen is up to date now.", refresh: true });
  });

  it("passes unknown messages through and never shows an empty toast", () => {
    expect(friendlyOrderError("Give a reason (at least 3 letters)")).toEqual({ message: "Give a reason (at least 3 letters)", refresh: false });
    expect(friendlyOrderError("").message).toBe("Something went wrong. Please try again.");
    expect(friendlyOrderError(undefined).refresh).toBe(false);
  });
});
