import { createElement } from "react";
import { render } from "@react-email/components";
import { describe, expect, it } from "vitest";
import { MessageEmail, linkParts, messageParagraphs, messagePreview } from "@/emails/message";
import type { AdminClient } from "@/lib/supabase/admin";
import { queueMessage, type MessagePayload } from "./message";

const BUSINESS_ID = "11111111-1111-4111-8111-111111111111";
const CUSTOMER_ID = "55555555-5555-4555-8555-555555555555";
const USER_ID = "22222222-2222-4222-8222-222222222222";

function payload(overrides: Partial<MessagePayload> = {}): MessagePayload {
  return {
    kind: "loyalty",
    subject: "Your points at Brew & Bun",
    text: "Hi Anita, you now have 120 points.",
    business_name: "Brew & Bun",
    brand_color: "#191D3D",
    consent: "transactional",
    customer_id: CUSTOMER_ID,
    ...overrides,
  };
}

/** Records rpc() calls and answers like PostgREST would. */
function fakeAdmin(result: { data: unknown; error: { message: string; code?: string } | null }) {
  const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
  const admin = {
    rpc: async (fn: string, args: Record<string, unknown>) => {
      calls.push({ fn, args });
      return result;
    },
  } as unknown as AdminClient;
  return { admin, calls };
}

describe("queueMessage", () => {
  it("calls queue_message with every argument and returns the job id", async () => {
    const { admin, calls } = fakeAdmin({ data: "job-1", error: null });
    const id = await queueMessage(admin, {
      businessId: BUSINESS_ID,
      channel: "whatsapp",
      recipient: " +919812345678 ",
      payload: payload({ meta_template: { name_env: "META_WA_LOYALTY_TEMPLATE_NAME", params: ["Anita", "120"] } }),
      relatedTable: "sales_invoices",
      relatedId: "44444444-4444-4444-8444-444444444444",
      actorId: USER_ID,
      dedupeKey: " loyalty:44444444 ",
    });
    expect(id).toBe("job-1");
    expect(calls).toEqual([
      {
        fn: "queue_message",
        args: {
          p_business_id: BUSINESS_ID,
          p_channel: "whatsapp",
          p_recipient: "+919812345678",
          p_payload: {
            kind: "loyalty",
            subject: "Your points at Brew & Bun",
            text: "Hi Anita, you now have 120 points.",
            business_name: "Brew & Bun",
            brand_color: "#191D3D",
            consent: "transactional",
            customer_id: CUSTOMER_ID,
            meta_template: { name_env: "META_WA_LOYALTY_TEMPLATE_NAME", params: ["Anita", "120"] },
          },
          p_related_table: "sales_invoices",
          p_related_id: "44444444-4444-4444-8444-444444444444",
          p_actor: USER_ID,
          p_dedupe_key: "loyalty:44444444",
        },
      },
    ]);
  });

  it("defaults the optional arguments to null", async () => {
    const { admin, calls } = fakeAdmin({ data: "job-2", error: null });
    await queueMessage(admin, {
      businessId: BUSINESS_ID,
      channel: "email",
      recipient: "owner@brewbun.example",
      payload: payload({ kind: "night_report", consent: "none", customer_id: null, brand_color: "navy" }),
    });
    expect(calls[0].args).toMatchObject({
      p_related_table: null,
      p_related_id: null,
      p_actor: null,
      p_dedupe_key: null,
    });
    // An invalid colour is dropped rather than stored.
    expect((calls[0].args.p_payload as Record<string, unknown>).brand_color).toBeNull();
  });

  it("returns null when the database queued nothing (switched off, dedupe, no consent)", async () => {
    const { admin } = fakeAdmin({ data: null, error: null });
    expect(
      await queueMessage(admin, { businessId: BUSINESS_ID, channel: "email", recipient: "a@b.example", payload: payload() }),
    ).toBeNull();
  });

  it("skips a blank recipient without calling the database", async () => {
    const { admin, calls } = fakeAdmin({ data: "job-3", error: null });
    for (const recipient of ["", "   ", null, undefined]) {
      expect(await queueMessage(admin, { businessId: BUSINESS_ID, channel: "whatsapp", recipient, payload: payload() })).toBeNull();
    }
    expect(calls).toHaveLength(0);
  });

  it("throws on a malformed payload, naming the field", async () => {
    const { admin, calls } = fakeAdmin({ data: "job-4", error: null });
    await expect(
      queueMessage(admin, {
        businessId: BUSINESS_ID,
        channel: "email",
        recipient: "a@b.example",
        payload: payload({ consent: "marketing", customer_id: null }),
      }),
    ).rejects.toThrow(/customer_id/);
    await expect(
      queueMessage(admin, {
        businessId: BUSINESS_ID,
        channel: "email",
        recipient: "a@b.example",
        payload: payload({ meta_template: { name_env: "SUPABASE_SERVICE_ROLE_KEY", params: [] } }),
      }),
    ).rejects.toThrow(/meta_template\.name_env/);
    expect(calls).toHaveLength(0);
  });

  it("still queues WhatsApp text over 4096 characters (the worker marks it failed), so callers never break", async () => {
    const { admin, calls } = fakeAdmin({ data: "job-5", error: null });
    const long = payload({ text: "x".repeat(4097) });
    expect(
      await queueMessage(admin, { businessId: BUSINESS_ID, channel: "whatsapp", recipient: "+919812345678", payload: long }),
    ).toBe("job-5");
    expect(calls).toHaveLength(1);
  });

  it("sends numeric template params as text and cuts display-only fields instead of refusing them", async () => {
    const { admin, calls } = fakeAdmin({ data: "job-6", error: null });
    await queueMessage(admin, {
      businessId: BUSINESS_ID,
      channel: "whatsapp",
      recipient: "+919812345678",
      payload: payload({
        subject: "s".repeat(250),
        meta_template: { name_env: "META_WA_LOYALTY_TEMPLATE_NAME", params: [120 as unknown as string, "y".repeat(2000)] },
      }),
    });
    const sent = calls[0].args.p_payload as { subject: string; meta_template: { params: string[] } };
    expect(sent.subject).toHaveLength(200);
    expect(sent.meta_template.params[0]).toBe("120");
    expect(sent.meta_template.params[1]).toHaveLength(1024);
  });

  it("turns a database error into an ActionError", async () => {
    const { admin } = fakeAdmin({ data: null, error: { message: "permission denied for function queue_message", code: "42501" } });
    await expect(
      queueMessage(admin, { businessId: BUSINESS_ID, channel: "email", recipient: "a@b.example", payload: payload() }),
    ).rejects.toThrow("You don't have permission to do this");
  });
});

describe("MessageEmail", () => {
  it("splits paragraphs on blank lines and keeps line breaks", () => {
    expect(messageParagraphs("Sales: ₹42,180\r\n112 bills\n\n\n  \nTop dish: Cold coffee\n")).toEqual([
      ["Sales: ₹42,180", "112 bills"],
      ["Top dish: Cold coffee"],
    ]);
  });

  it("finds links without trailing punctuation", () => {
    expect(linkParts("Rate us: https://g.page/r/abc?x=1. Thanks!")).toEqual([
      { text: "Rate us: " },
      { text: "https://g.page/r/abc?x=1", href: "https://g.page/r/abc?x=1" },
      { text: ". Thanks!" },
    ]);
    expect(linkParts("No link here")).toEqual([{ text: "No link here" }]);
  });

  it("keeps the inbox preview short and on one line", () => {
    expect(messagePreview("Hi Anita,\n\nyou have 120 points.")).toBe("Hi Anita, you have 120 points.");
    expect(messagePreview("x ".repeat(200)).length).toBeLessThanOrEqual(110);
  });

  it("renders the text escaped, with clickable links, in the brand frame", async () => {
    const html = await render(
      createElement(MessageEmail, {
        businessName: "Brew & Bun",
        brandColor: "#0E7C66",
        text: "Hi <Anita>,\nyour table is ready.\n\nStop offers: https://app.example/u/tok123",
      }),
    );
    expect(html).toContain("Brew &amp; Bun");
    expect(html).toContain("#0E7C66");
    expect(html).toContain("Hi &lt;Anita&gt;,");
    expect(html).not.toContain("<Anita>");
    expect(html).toContain('href="https://app.example/u/tok123"');
    expect(html).toContain("Sent with Sethly");
  });

  it("uses server-built HTML instead of the text when given", async () => {
    const html = await render(
      createElement(MessageEmail, {
        businessName: "Brew & Bun",
        brandColor: "#191D3D",
        text: "Plain fallback",
        html: "<table><tr><td>Cash</td><td>₹12,000</td></tr></table>",
        footer: "You get offers because you said yes.",
      }),
    );
    expect(html).toContain("<td>Cash</td>");
    expect(html).not.toContain("Plain fallback</p>");
    expect(html).toContain("You get offers because you said yes.");
  });
});
