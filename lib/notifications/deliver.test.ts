import { describe, expect, it } from "vitest";
import type { InvoiceBundle } from "@/lib/invoices/types";
import { FIXTURE_TOKEN, fixtureBundle } from "@/lib/invoices/fixtures";
import type { MessageEmailProps } from "@/emails/message";
import type { EmailMessage, SendResult, WhatsAppInvoiceMessage, WhatsAppTextMessage } from "@/lib/providers/types";
import {
  FAILURE,
  blockingReason,
  buildEmailProps,
  buildMessageEmailProps,
  buildWhatsAppMessage,
  deliverJob,
  messageBlockingReason,
  parseMessagePayload,
  runPool,
  safeErrorText,
  type CustomerConsent,
  type DeliveryDeps,
  type MessageBusiness,
  type OutboxJob,
} from "./deliver";

const INVOICE_ID = "44444444-4444-4444-8444-444444444444";
const BUSINESS_ID = "11111111-1111-4111-8111-111111111111";

function job(overrides: Partial<OutboxJob> = {}): OutboxJob {
  return {
    id: "job-1",
    business_id: BUSINESS_ID,
    channel: "email",
    template: "invoice_receipt",
    recipient: "anita@example.com",
    related_table: "sales_invoices",
    related_id: INVOICE_ID,
    ...overrides,
  };
}

const CUSTOMER_ID = "55555555-5555-4555-8555-555555555555";

const BUSINESS: MessageBusiness = {
  name: "Brew & Bun",
  email: "hello@brewbun.example",
  brand_color: "#0E7C66",
  notify_email_enabled: true,
  notify_whatsapp_enabled: true,
};

function fakes(options: {
  bundle?: InvoiceBundle | null;
  optedIn?: boolean;
  emailResult?: SendResult;
  whatsappResult?: SendResult;
  renderPdf?: () => Promise<Buffer>;
  business?: MessageBusiness | null;
  consent?: CustomerConsent | null;
  loadConsent?: () => Promise<CustomerConsent | null>;
} = {}) {
  const emails: EmailMessage[] = [];
  const whatsapps: WhatsAppInvoiceMessage[] = [];
  const texts: WhatsAppTextMessage[] = [];
  const renderedMessages: MessageEmailProps[] = [];
  const consentLookups: Array<[string, string]> = [];
  const deps: DeliveryDeps = {
    loadBundle: async () => (options.bundle === undefined ? fixtureBundle() : options.bundle),
    customerOptedIn: async () => options.optedIn ?? true,
    renderPdf: options.renderPdf ?? (async () => Buffer.from("%PDF-fake")),
    renderEmailHtml: async (props) => `<p>${props.invoiceNumber}</p>`,
    loadMessageBusiness: async () => (options.business === undefined ? BUSINESS : options.business),
    loadCustomerConsent: async (customerId, businessId) => {
      consentLookups.push([customerId, businessId]);
      if (options.loadConsent) return options.loadConsent();
      return options.consent === undefined ? { whatsapp_opt_in: true, marketing_opt_in: true } : options.consent;
    },
    renderMessageEmailHtml: async (props) => {
      renderedMessages.push(props);
      return `<p>${props.text}</p>`;
    },
    email: {
      name: "fake",
      send: async (message) => {
        emails.push(message);
        return options.emailResult ?? { ok: true, messageId: "email-1" };
      },
    },
    whatsapp: {
      name: "fake",
      sendInvoice: async (message) => {
        whatsapps.push(message);
        return options.whatsappResult ?? { ok: true, messageId: "wa-1" };
      },
      sendMessage: async (message) => {
        texts.push(message);
        return options.whatsappResult ?? { ok: true, messageId: "wa-2" };
      },
    },
    absoluteUrl: (path) => `https://app.example${path}`,
  };
  return { deps, emails, whatsapps, texts, renderedMessages, consentLookups };
}

describe("deliverJob: email", () => {
  it("sends a branded email with the PDF attached and the public link", async () => {
    const { deps, emails } = fakes();
    const outcome = await deliverJob(job(), deps);
    expect(outcome).toEqual({ success: true, messageId: "email-1", permanent: false });
    expect(emails).toHaveLength(1);
    const message = emails[0];
    expect(message.to).toBe("anita@example.com");
    expect(message.subject).toBe("Your bill A/2627/00042 from Sharma Kirana");
    expect(message.fromName).toBe("Sharma Kirana");
    expect(message.replyTo).toBe("hello@sharmakirana.example");
    expect(message.html).toContain("A/2627/00042");
    expect(message.text).toContain(`https://app.example/i/${FIXTURE_TOKEN}`);
    expect(message.text).toContain("₹2,360.00");
    expect(message.attachments).toHaveLength(1);
    expect(message.attachments?.[0]).toMatchObject({ filename: "Invoice-A-2627-00042.pdf", contentType: "application/pdf" });
    expect(message.attachments?.[0].content.toString()).toBe("%PDF-fake");
  });

  it("omits reply-to when the business has no email", async () => {
    const { deps, emails } = fakes({ bundle: fixtureBundle({ business: { email: null } }) });
    await deliverJob(job(), deps);
    expect(emails[0].replyTo).toBeUndefined();
  });

  it("passes a provider failure through, keeping whether it is permanent", async () => {
    const temporary = await deliverJob(job(), fakes({ emailResult: { ok: false, error: "Rate limited" } }).deps);
    expect(temporary).toEqual({ success: false, error: "Rate limited", permanent: false });
    const permanent = await deliverJob(job(), fakes({ emailResult: { ok: false, error: "Bad address", permanent: true } }).deps);
    expect(permanent).toEqual({ success: false, error: "Bad address", permanent: true });
  });

  it("turns a rendering crash into a retryable failure instead of throwing", async () => {
    const { deps, emails } = fakes({
      renderPdf: async () => {
        throw new Error("render exploded");
      },
    });
    const outcome = await deliverJob(job(), deps);
    expect(outcome).toEqual({ success: false, error: "render exploded", permanent: false });
    expect(emails).toHaveLength(0);
  });
});

describe("deliverJob: WhatsApp", () => {
  const whatsappJob = () => job({ channel: "whatsapp", recipient: "+919812345678" });

  it("sends the template message with the public PDF and page links", async () => {
    const { deps, whatsapps } = fakes();
    const outcome = await deliverJob(whatsappJob(), deps);
    expect(outcome).toEqual({ success: true, messageId: "wa-1", permanent: false });
    expect(whatsapps[0]).toEqual({
      to: "+919812345678",
      customerName: "Anita Deshmukh",
      businessName: "Sharma Kirana",
      invoiceNumber: "A/2627/00042",
      amount: "₹2,360.00",
      pdfUrl: `https://app.example/api/invoices/${INVOICE_ID}/pdf?token=${FIXTURE_TOKEN}`,
      pdfFilename: "Invoice-A-2627-00042.pdf",
      publicToken: FIXTURE_TOKEN,
      publicUrl: `https://app.example/i/${FIXTURE_TOKEN}`,
    });
  });

  it("falls back to 'Customer' when the bill has no name", () => {
    const message = buildWhatsAppMessage(
      { recipient: "+919812345678" },
      fixtureBundle({ invoice: { customer_name: null } }),
      (p) => p,
    );
    expect(message.customerName).toBe("Customer");
  });

  it("does not render a PDF for providers that link to it", async () => {
    let renders = 0;
    const { deps, whatsapps } = fakes({
      renderPdf: async () => {
        renders += 1;
        return Buffer.from("%PDF-fake");
      },
    });
    await deliverJob(whatsappJob(), deps);
    expect(renders).toBe(0);
    expect(whatsapps[0].pdf).toBeUndefined();
  });

  it("attaches the rendered PDF for providers that upload it", async () => {
    const { deps, whatsapps } = fakes();
    deps.whatsapp = { ...deps.whatsapp, attachesPdf: true, sendInvoice: deps.whatsapp.sendInvoice };
    const outcome = await deliverJob(whatsappJob(), deps);
    expect(outcome).toEqual({ success: true, messageId: "wa-1", permanent: false });
    expect(whatsapps[0].pdf?.toString()).toBe("%PDF-fake");
    expect(whatsapps[0].pdfFilename).toBe("Invoice-A-2627-00042.pdf");
  });

  it("retries later when rendering the PDF for an uploading provider fails", async () => {
    const { deps, whatsapps } = fakes({
      renderPdf: async () => {
        throw new Error("render exploded");
      },
    });
    deps.whatsapp = { ...deps.whatsapp, attachesPdf: true, sendInvoice: deps.whatsapp.sendInvoice };
    const outcome = await deliverJob(whatsappJob(), deps);
    expect(outcome).toEqual({ success: false, error: "render exploded", permanent: false });
    expect(whatsapps).toHaveLength(0);
  });

  it("does not send when the customer has not opted in (checked at send time)", async () => {
    const { deps, whatsapps } = fakes({ optedIn: false });
    const outcome = await deliverJob(whatsappJob(), deps);
    expect(outcome).toEqual({ success: false, error: "Customer has not opted in", permanent: true });
    expect(whatsapps).toHaveLength(0);
  });
});

describe("deliverJob: bills that must not be sent", () => {
  const cases: Array<[string, InvoiceBundle | null, string]> = [
    ["missing bill", null, FAILURE.notFound],
    ["bill of another business", fixtureBundle({ invoice: { business_id: "00000000-0000-4000-8000-000000000000" } }), FAILURE.notFound],
    ["cancelled bill", fixtureBundle({ invoice: { status: "cancelled" } }), FAILURE.cancelled],
    ["revoked public link", fixtureBundle({ invoice: { public_token_revoked_at: "2026-11-12T08:00:00Z" } }), FAILURE.linkRevoked],
  ];
  for (const channel of ["email", "whatsapp"] as const) {
    for (const [name, bundle, reason] of cases) {
      it(`${channel}: ${name} is a permanent failure`, async () => {
        const { deps, emails, whatsapps } = fakes({ bundle });
        const outcome = await deliverJob(job({ channel }), deps);
        expect(outcome).toEqual({ success: false, error: reason, permanent: true });
        expect(emails.length + whatsapps.length).toBe(0);
      });
    }
  }

  it("respects the per-channel switches in settings", async () => {
    const emailOff = fakes({ bundle: fixtureBundle({ business: { notify_email_enabled: false } }) });
    expect(await deliverJob(job(), emailOff.deps)).toEqual({ success: false, error: "Disabled in settings", permanent: true });
    expect(await deliverJob(job({ channel: "whatsapp" }), emailOff.deps)).toMatchObject({ success: true });

    const whatsappOff = fakes({ bundle: fixtureBundle({ business: { notify_whatsapp_enabled: false } }) });
    expect(await deliverJob(job({ channel: "whatsapp" }), whatsappOff.deps)).toEqual({
      success: false,
      error: "Disabled in settings",
      permanent: true,
    });
    expect(whatsappOff.whatsapps).toHaveLength(0);
  });

  it("rejects jobs it does not understand", () => {
    expect(blockingReason(job({ template: "something_else" }), fixtureBundle())).toBe(FAILURE.unknownJob);
    expect(blockingReason(job({ related_table: "purchase_bills" }), fixtureBundle())).toBe(FAILURE.unknownJob);
    expect(blockingReason(job({ related_id: null }), null)).toBe(FAILURE.unknownJob);
    expect(blockingReason(job({ recipient: "  " }), fixtureBundle())).toBe(FAILURE.noRecipient);
    expect(blockingReason(job(), fixtureBundle())).toBeNull();
  });
});

describe("helpers", () => {
  it("builds the email fields from the bill", () => {
    expect(buildEmailProps(fixtureBundle({ documentType: "cash_memo" }), "https://x/i/t")).toMatchObject({
      businessName: "Sharma Kirana",
      documentTitle: "Cash Memo",
      invoiceDate: "12/11/2026",
      customerName: "Anita Deshmukh",
      publicUrl: "https://x/i/t",
    });
  });

  it("hides token-like strings in error text", () => {
    expect(safeErrorText(new Error(`fetch failed for /i/${FIXTURE_TOKEN}`))).toBe("fetch failed for /i/[hidden]");
    expect(safeErrorText(undefined)).toBe("Unknown error");
    expect(safeErrorText("x".repeat(10) + " y".repeat(400)).length).toBeLessThanOrEqual(300);
  });

  it("runs a bounded pool and keeps result order", async () => {
    let running = 0;
    let peak = 0;
    const results = await runPool([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
      running += 1;
      peak = Math.max(peak, running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running -= 1;
      return n * 2;
    });
    expect(results).toEqual([2, 4, 6, 8, 10, 12, 14]);
    expect(peak).toBeLessThanOrEqual(3);
    expect(await runPool([], 3, async (n: number) => n)).toEqual([]);
  });
});

// ── 'message' jobs ──────────────────────────────────────────────────────────

function messagePayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    kind: "night_report",
    subject: "Night report · 08/12/2026",
    text: "Sales today: ₹42,180.00\n112 bills\n\nSee more: https://app.example/app/day-close.",
    html: null,
    business_name: "Brew & Bun",
    brand_color: "#191D3D",
    consent: "none",
    customer_id: null,
    meta_template: null,
    ...overrides,
  };
}

function messageJob(overrides: Partial<OutboxJob> = {}, payload: Record<string, unknown> = {}): OutboxJob {
  return job({
    template: "message",
    recipient: "owner@brewbun.example",
    related_table: null,
    related_id: null,
    payload: messagePayload(payload),
    ...overrides,
  });
}

const guestWhatsApp = (consent: "transactional" | "marketing", payload: Record<string, unknown> = {}) =>
  messageJob(
    { channel: "whatsapp", recipient: " +919812345678 " },
    { kind: consent === "marketing" ? "campaign" : "loyalty", consent, customer_id: CUSTOMER_ID, ...payload },
  );

describe("deliverJob: message by email", () => {
  it("frames the text in the shared layout with the business as sender", async () => {
    const { deps, emails, renderedMessages, consentLookups } = fakes();
    const outcome = await deliverJob(messageJob(), deps);
    expect(outcome).toEqual({ success: true, messageId: "email-1", permanent: false });
    expect(renderedMessages).toEqual([
      {
        businessName: "Brew & Bun",
        brandColor: "#191D3D",
        text: "Sales today: ₹42,180.00\n112 bills\n\nSee more: https://app.example/app/day-close.",
        html: null,
        footer: null,
      },
    ]);
    expect(emails).toHaveLength(1);
    expect(emails[0]).toEqual({
      to: "owner@brewbun.example",
      subject: "Night report · 08/12/2026",
      html: "<p>Sales today: ₹42,180.00\n112 bills\n\nSee more: https://app.example/app/day-close.</p>",
      text: "Sales today: ₹42,180.00\n112 bills\n\nSee more: https://app.example/app/day-close.",
      fromName: "Brew & Bun",
      replyTo: "hello@brewbun.example",
    });
    // Staff messages need no guest consent.
    expect(consentLookups).toHaveLength(0);
  });

  it("passes server-built HTML through and falls back to the business colour and name", async () => {
    const { deps, emails, renderedMessages } = fakes({ business: { ...BUSINESS, email: null } });
    await deliverJob(messageJob({}, { html: "<table><tr><td>Cash</td></tr></table>", brand_color: "red", business_name: null, subject: null }), deps);
    expect(renderedMessages[0]).toMatchObject({
      businessName: "Brew & Bun",
      brandColor: "#0E7C66",
      html: "<table><tr><td>Cash</td></tr></table>",
    });
    expect(emails[0].subject).toBe("A message from Brew & Bun");
    expect(emails[0].replyTo).toBeUndefined();
  });

  it("sends a transactional email to a guest without WhatsApp consent", async () => {
    const { deps, emails, consentLookups } = fakes({ consent: { whatsapp_opt_in: false, marketing_opt_in: false } });
    const outcome = await deliverJob(
      messageJob({ recipient: "anita@example.com" }, { kind: "loyalty", consent: "transactional", customer_id: CUSTOMER_ID }),
      deps,
    );
    expect(outcome).toMatchObject({ success: true });
    expect(emails).toHaveLength(1);
    expect(consentLookups).toEqual([[CUSTOMER_ID, BUSINESS_ID]]);
  });

  it("adds a why-you-get-this line to offers", async () => {
    const { deps, renderedMessages } = fakes();
    await deliverJob(messageJob({ recipient: "anita@example.com" }, { kind: "campaign", consent: "marketing", customer_id: CUSTOMER_ID }), deps);
    expect(renderedMessages[0].footer).toContain("You get offers from Brew & Bun");
  });

  it("passes a provider failure through, keeping whether it is permanent", async () => {
    expect(await deliverJob(messageJob(), fakes({ emailResult: { ok: false, error: "Rate limited" } }).deps)).toEqual({
      success: false,
      error: "Rate limited",
      permanent: false,
    });
    expect(
      await deliverJob(messageJob(), fakes({ emailResult: { ok: false, error: "Bad address", permanent: true } }).deps),
    ).toEqual({ success: false, error: "Bad address", permanent: true });
  });
});

describe("deliverJob: message on WhatsApp", () => {
  it("sends the text with the Meta template reference", async () => {
    const { deps, texts, emails } = fakes();
    const meta = { name_env: "META_WA_LOYALTY_TEMPLATE_NAME", params: ["Anita", "120"] };
    const outcome = await deliverJob(guestWhatsApp("transactional", { meta_template: meta }), deps);
    expect(outcome).toEqual({ success: true, messageId: "wa-2", permanent: false });
    expect(texts).toEqual([
      {
        to: "+919812345678",
        text: "Sales today: ₹42,180.00\n112 bills\n\nSee more: https://app.example/app/day-close.",
        metaTemplate: meta,
      },
    ]);
    expect(emails).toHaveLength(0);
  });

  it("sends staff alerts without a template reference", async () => {
    const { deps, texts } = fakes();
    await deliverJob(messageJob({ channel: "whatsapp", recipient: "+919800000001" }, { kind: "feedback_alert" }), deps);
    expect(texts[0]).toMatchObject({ to: "+919800000001", metaTemplate: null });
  });

  it("reads payloads built in SQL: number params are sent as text, display fields are cut, not refused", async () => {
    const { deps, texts, emails } = fakes();
    await deliverJob(
      messageJob(
        { channel: "whatsapp", recipient: "+919800000001" },
        { meta_template: { name_env: "META_WA_NIGHT_REPORT_TEMPLATE_NAME", params: [42180, "112", "z".repeat(1500)] } },
      ),
      deps,
    );
    expect(texts[0].metaTemplate).toEqual({
      name_env: "META_WA_NIGHT_REPORT_TEMPLATE_NAME",
      params: ["42180", "112", "z".repeat(1024)],
    });
    await deliverJob(messageJob({}, { meta_template: { name_env: "META_WA_NIGHT_REPORT_TEMPLATE_NAME", params: null } }), deps);
    await deliverJob(messageJob({}, { subject: "s".repeat(300), business_name: "b".repeat(300) }), deps);
    await deliverJob(messageJob({}, { subject: "Night report\n8 Dec", business_name: " Brew &\tBun " }), deps);
    expect(emails).toHaveLength(3);
    expect(emails[1].subject).toHaveLength(200);
    expect(emails[1].fromName).toHaveLength(200);
    expect(emails[2]).toMatchObject({ subject: "Night report 8 Dec", fromName: "Brew & Bun" });
  });

  it("keeps provider failures retryable or permanent as reported", async () => {
    const temporary = fakes({ whatsappResult: { ok: false, error: "Evolution API returned 500: Connection Closed" } });
    expect(await deliverJob(guestWhatsApp("transactional"), temporary.deps)).toEqual({
      success: false,
      error: "Evolution API returned 500: Connection Closed",
      permanent: false,
    });
    const permanent = fakes({
      whatsappResult: { ok: false, error: "No approved WhatsApp template is set up for this message", permanent: true },
    });
    expect(await deliverJob(guestWhatsApp("marketing"), permanent.deps)).toEqual({
      success: false,
      error: "No approved WhatsApp template is set up for this message",
      permanent: true,
    });
  });
});

describe("deliverJob: messages that must not be sent", () => {
  it("re-checks WhatsApp consent for transactional guest messages at send time", async () => {
    const { deps, texts } = fakes({ consent: { whatsapp_opt_in: false, marketing_opt_in: true } });
    expect(await deliverJob(guestWhatsApp("transactional"), deps)).toEqual({
      success: false,
      error: FAILURE.notOptedIn,
      permanent: true,
    });
    expect(texts).toHaveLength(0);
  });

  it("needs marketing consent for offers on both channels", async () => {
    const noOffers = { whatsapp_opt_in: true, marketing_opt_in: false };
    const whatsapp = fakes({ consent: noOffers });
    expect(await deliverJob(guestWhatsApp("marketing"), whatsapp.deps)).toEqual({
      success: false,
      error: FAILURE.notOptedInMarketing,
      permanent: true,
    });
    const email = fakes({ consent: noOffers });
    const outcome = await deliverJob(
      messageJob({ recipient: "anita@example.com" }, { kind: "campaign", consent: "marketing", customer_id: CUSTOMER_ID }),
      email.deps,
    );
    expect(outcome).toEqual({ success: false, error: FAILURE.notOptedInMarketing, permanent: true });
    expect(whatsapp.texts.length + email.emails.length).toBe(0);
  });

  it("does not send to a guest who is gone or belongs to another business", async () => {
    const { deps, texts } = fakes({ consent: null });
    expect(await deliverJob(guestWhatsApp("marketing"), deps)).toEqual({
      success: false,
      error: FAILURE.customerGone,
      permanent: true,
    });
    expect(texts).toHaveLength(0);
  });

  it("respects the per-channel switches in settings", async () => {
    const emailOff = fakes({ business: { ...BUSINESS, notify_email_enabled: false } });
    expect(await deliverJob(messageJob(), emailOff.deps)).toEqual({
      success: false,
      error: FAILURE.disabled,
      permanent: true,
    });
    expect(await deliverJob(guestWhatsApp("transactional"), emailOff.deps)).toMatchObject({ success: true });

    const whatsappOff = fakes({ business: { ...BUSINESS, notify_whatsapp_enabled: false } });
    expect(await deliverJob(guestWhatsApp("transactional"), whatsappOff.deps)).toEqual({
      success: false,
      error: FAILURE.disabled,
      permanent: true,
    });
    expect(whatsappOff.texts).toHaveLength(0);
  });

  it("fails permanently when the business is gone or the payload cannot be read", async () => {
    expect(await deliverJob(messageJob(), fakes({ business: null }).deps)).toEqual({
      success: false,
      error: FAILURE.businessGone,
      permanent: true,
    });
    for (const payload of [
      null,
      "text",
      messagePayload({ text: "   " }),
      messagePayload({ consent: "maybe" }),
      messagePayload({ consent: "marketing", customer_id: null }),
      messagePayload({ meta_template: { name_env: "SUPABASE_SERVICE_ROLE_KEY", params: [] } }),
      messagePayload({ meta_template: { name_env: "META_WA_X_TEMPLATE_NAME", params: [{ nested: true }] } }),
    ]) {
      const { deps, emails } = fakes();
      expect(await deliverJob(messageJob({ payload }), deps)).toEqual({
        success: false,
        error: FAILURE.badPayload,
        permanent: true,
      });
      expect(emails).toHaveLength(0);
    }
  });

  it("refuses WhatsApp text that is too long and a blank recipient", () => {
    const payload = parseMessagePayload(messagePayload({ text: "x".repeat(4097) }));
    expect(payload).not.toBeNull();
    expect(messageBlockingReason({ channel: "whatsapp", recipient: "+919812345678" }, payload!, BUSINESS, undefined)).toBe(
      FAILURE.tooLongForWhatsApp,
    );
    expect(messageBlockingReason({ channel: "email", recipient: "a@b.example" }, payload!, BUSINESS, undefined)).toBeNull();
    expect(messageBlockingReason({ channel: "email", recipient: "  " }, payload!, BUSINESS, undefined)).toBe(
      FAILURE.noRecipient,
    );
  });

  it("retries later when loading consent crashes", async () => {
    const { deps, texts } = fakes({
      loadConsent: async () => {
        throw new Error("Could not check the guest's consent: timeout");
      },
    });
    expect(await deliverJob(guestWhatsApp("transactional"), deps)).toEqual({
      success: false,
      error: "Could not check the guest's consent: timeout",
      permanent: false,
    });
    expect(texts).toHaveLength(0);
  });

  it("fails unknown templates without loading anything", async () => {
    let loads = 0;
    const { deps } = fakes();
    deps.loadBundle = async () => {
      loads += 1;
      return fixtureBundle();
    };
    expect(await deliverJob(job({ template: "campaign_offer" }), deps)).toEqual({
      success: false,
      error: FAILURE.unknownJob,
      permanent: true,
    });
    expect(loads).toBe(0);
  });
});

describe("buildMessageEmailProps", () => {
  it("uses Sethly navy when neither the payload nor the business has a valid colour", () => {
    const payload = parseMessagePayload(messagePayload({ brand_color: null }))!;
    expect(buildMessageEmailProps(payload, { ...BUSINESS, brand_color: "teal" }).brandColor).toBe("#191D3D");
  });
});
