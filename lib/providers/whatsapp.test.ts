import { afterEach, describe, expect, it, vi } from "vitest";
import type { WhatsAppInvoiceMessage, WhatsAppTextMessage } from "./types";
import {
  ConsoleMockWhatsAppProvider,
  EvolutionWhatsAppProvider,
  MetaWhatsAppProvider,
  NO_META_TEMPLATE,
  evolutionCaption,
  isPublicUrl,
  metaTemplateParam,
} from "./whatsapp";

const KEY = "3F125318-8303-49DA-B4B5-D68F7FCC1808";

function message(overrides: Partial<WhatsAppInvoiceMessage> = {}): WhatsAppInvoiceMessage {
  return {
    to: "+91 98123 45678",
    customerName: "Anita Deshmukh",
    businessName: "Sharma Kirana",
    invoiceNumber: "A/2627/00042",
    amount: "₹2,360.00",
    pdfUrl: "https://shop.example/api/invoices/x/pdf?token=t",
    pdfFilename: "Invoice-A-2627-00042.pdf",
    publicToken: "t",
    publicUrl: "https://shop.example/i/t",
    pdf: Buffer.from("%PDF-fake"),
    ...overrides,
  };
}

function mockFetch(status: number, body: unknown) {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const provider = () => new EvolutionWhatsAppProvider("https://evo.example", "Shop Main", KEY);

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("EvolutionWhatsAppProvider", () => {
  it("uploads the PDF as a document with the receipt caption", async () => {
    const fetchMock = mockFetch(201, { key: { id: "3EB0ABC", remoteJid: "919812345678@s.whatsapp.net" } });
    const result = await provider().sendInvoice(message());

    expect(result).toEqual({ ok: true, messageId: "3EB0ABC" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://evo.example/message/sendMedia/Shop%20Main");
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({ apikey: KEY, "Content-Type": "application/json" });
    expect(JSON.parse(init.body as string)).toEqual({
      number: "919812345678",
      mediatype: "document",
      mimetype: "application/pdf",
      fileName: "Invoice-A-2627-00042.pdf",
      caption:
        "Hi Anita Deshmukh, thank you for shopping at Sharma Kirana.\n" +
        "Your bill A/2627/00042 for ₹2,360.00 is attached.\n\n" +
        "View bill: https://shop.example/i/t",
      media: Buffer.from("%PDF-fake").toString("base64"),
    });
  });

  it("treats a number without WhatsApp as permanent", async () => {
    mockFetch(400, {
      status: 400,
      error: "Bad Request",
      response: { message: [{ exists: false, jid: "919812345678@s.whatsapp.net", number: "919812345678" }] },
    });
    expect(await provider().sendInvoice(message())).toEqual({
      ok: false,
      error: "This number is not on WhatsApp",
      permanent: true,
    });
  });

  it("keeps configuration errors retryable and never echoes the key", async () => {
    mockFetch(401, { status: 401, error: "Unauthorized", response: { message: "Unauthorized" } });
    const unauthorised = await provider().sendInvoice(message());
    expect(unauthorised).toMatchObject({ ok: false, permanent: false });
    expect(unauthorised.error).toContain("EVOLUTION_API_KEY");
    expect(unauthorised.error).not.toContain(KEY);

    mockFetch(404, { status: 404, error: "Not Found", response: { message: ['The "Shop Main" instance does not exist'] } });
    expect(await provider().sendInvoice(message())).toMatchObject({ ok: false, permanent: false });
  });

  it("passes other server errors through as retryable", async () => {
    mockFetch(500, { status: 500, error: "Internal Server Error", response: { message: "Connection Closed" } });
    expect(await provider().sendInvoice(message())).toEqual({
      ok: false,
      error: "Evolution API returned 500: Connection Closed",
      permanent: false,
    });
  });

  it("turns a network failure into a retryable error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("fetch failed");
      }),
    );
    expect(await provider().sendInvoice(message())).toEqual({ ok: false, error: "fetch failed" });
  });

  it("refuses obviously invalid numbers and a missing PDF without calling the API", async () => {
    const fetchMock = mockFetch(201, {});
    expect(await provider().sendInvoice(message({ to: "12345" }))).toMatchObject({ ok: false, permanent: true });
    expect(await provider().sendInvoice(message({ pdf: undefined }))).toMatchObject({ ok: false });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("evolutionCaption", () => {
  it("leaves out the bill link when the app runs on a private address", () => {
    const caption = evolutionCaption(message({ publicUrl: "http://localhost:3000/i/t" }));
    expect(caption).toBe(
      "Hi Anita Deshmukh, thank you for shopping at Sharma Kirana.\nYour bill A/2627/00042 for ₹2,360.00 is attached.",
    );
  });
});

describe("isPublicUrl", () => {
  it.each([
    ["https://ekdum.nineagents.in/i/t", true],
    ["http://203.0.113.7:3000/i/t", true],
    ["http://localhost:3000/i/t", false],
    ["http://127.0.0.1:3000/i/t", false],
    ["http://192.168.1.20:3000/i/t", false],
    ["http://10.0.0.5/i/t", false],
    ["http://172.20.1.1/i/t", false],
    ["http://shop.local/i/t", false],
    ["not a url", false],
  ])("%s → %s", (url, expected) => {
    expect(isPublicUrl(url)).toBe(expected);
  });
});

describe("getWhatsAppProvider", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("selects Evolution when its variables are set", async () => {
    vi.stubEnv("WHATSAPP_PROVIDER", "evolution");
    vi.stubEnv("EVOLUTION_API_URL", "https://evo.example/");
    vi.stubEnv("EVOLUTION_INSTANCE", "Shop");
    vi.stubEnv("EVOLUTION_API_KEY", KEY);
    const { getWhatsAppProvider } = await import("./whatsapp");
    const p = getWhatsAppProvider();
    expect(p.name).toBe("evolution");
    expect(p.attachesPdf).toBe(true);
  });

  it("falls back to the mock provider when a variable is missing", async () => {
    vi.stubEnv("WHATSAPP_PROVIDER", "evolution");
    vi.stubEnv("EVOLUTION_API_URL", "https://evo.example");
    vi.stubEnv("EVOLUTION_INSTANCE", "Shop");
    vi.stubEnv("EVOLUTION_API_KEY", "");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { getWhatsAppProvider } = await import("./whatsapp");
    expect(getWhatsAppProvider().name).toBe("mock");
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

function textMessage(overrides: Partial<WhatsAppTextMessage> = {}): WhatsAppTextMessage {
  return {
    to: "+91 98123 45678",
    text: "Hi Anita, you have 120 points at Brew & Bun.\nShow this at the counter.",
    metaTemplate: null,
    ...overrides,
  };
}

describe("EvolutionWhatsAppProvider.sendMessage", () => {
  it("posts plain text to sendText", async () => {
    const fetchMock = mockFetch(201, { key: { id: "3EB0TXT", remoteJid: "919812345678@s.whatsapp.net" } });
    const result = await provider().sendMessage(
      textMessage({ metaTemplate: { name_env: "META_WA_LOYALTY_TEMPLATE_NAME", params: ["Anita"] } }),
    );

    expect(result).toEqual({ ok: true, messageId: "3EB0TXT" });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://evo.example/message/sendText/Shop%20Main");
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({ apikey: KEY, "Content-Type": "application/json" });
    expect(JSON.parse(init.body as string)).toEqual({
      number: "919812345678",
      text: "Hi Anita, you have 120 points at Brew & Bun.\nShow this at the counter.",
    });
  });

  it("maps errors the same way as receipts", async () => {
    mockFetch(400, { status: 400, response: { message: [{ exists: false, number: "919812345678" }] } });
    expect(await provider().sendMessage(textMessage())).toEqual({
      ok: false,
      error: "This number is not on WhatsApp",
      permanent: true,
    });

    mockFetch(401, { status: 401, response: { message: "Unauthorized" } });
    const unauthorised = await provider().sendMessage(textMessage());
    expect(unauthorised).toMatchObject({ ok: false, permanent: false });
    expect(unauthorised.error).not.toContain(KEY);

    mockFetch(500, { status: 500, response: { message: "Connection Closed" } });
    expect(await provider().sendMessage(textMessage())).toEqual({
      ok: false,
      error: "Evolution API returned 500: Connection Closed",
      permanent: false,
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("fetch failed");
      }),
    );
    expect(await provider().sendMessage(textMessage())).toEqual({ ok: false, error: "fetch failed" });
  });

  it("refuses an invalid number or empty text without calling the API", async () => {
    const fetchMock = mockFetch(201, {});
    expect(await provider().sendMessage(textMessage({ to: "12345" }))).toMatchObject({ ok: false, permanent: true });
    expect(await provider().sendMessage(textMessage({ text: "  " }))).toMatchObject({ ok: false, permanent: true });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("MetaWhatsAppProvider", () => {
  const TOKEN = "EAAGm0PX4ZCpsBAKZCZBtestTOKENvalue1234567890";
  const meta = () => new MetaWhatsAppProvider("1098765432", TOKEN, "invoice_receipt", "en");

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("sends the approved template named by the environment variable, with body parameters", async () => {
    vi.stubEnv("META_WA_LOYALTY_TEMPLATE_NAME", " points_balance ");
    const fetchMock = mockFetch(200, { messages: [{ id: "wamid.HBgM" }] });
    const result = await meta().sendMessage(
      textMessage({
        metaTemplate: { name_env: "META_WA_LOYALTY_TEMPLATE_NAME", params: ["Anita", "120 points\n\tthis   month", ""] },
      }),
    );

    expect(result).toEqual({ ok: true, messageId: "wamid.HBgM" });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/^https:\/\/graph\.facebook\.com\/v[\d.]+\/1098765432\/messages$/);
    expect(init.headers).toMatchObject({ Authorization: `Bearer ${TOKEN}` });
    expect(JSON.parse(init.body as string)).toEqual({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: "919812345678",
      type: "template",
      template: {
        name: "points_balance",
        language: { code: "en" },
        components: [
          {
            type: "body",
            parameters: [
              { type: "text", text: "Anita" },
              { type: "text", text: "120 points this month" },
              { type: "text", text: "-" },
            ],
          },
        ],
      },
    });
  });

  it("leaves out the body when the template has no parameters", async () => {
    vi.stubEnv("META_WA_ORDER_READY_TEMPLATE_NAME", "order_ready");
    const fetchMock = mockFetch(200, { messages: [{ id: "wamid.2" }] });
    await meta().sendMessage(textMessage({ metaTemplate: { name_env: "META_WA_ORDER_READY_TEMPLATE_NAME", params: [] } }));
    const body = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(body.template).toEqual({ name: "order_ready", language: { code: "en" } });
  });

  it("fails permanently without an approved template, never reading other variables", async () => {
    const fetchMock = mockFetch(200, { messages: [{ id: "x" }] });
    vi.stubEnv("META_WA_CAMPAIGN_TEMPLATE_NAME", "");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role-secret");
    const cases: WhatsAppTextMessage["metaTemplate"][] = [
      null,
      undefined,
      { name_env: "META_WA_CAMPAIGN_TEMPLATE_NAME", params: [] },
      { name_env: "META_WA_UNSET_TEMPLATE_NAME", params: [] },
      { name_env: "SUPABASE_SERVICE_ROLE_KEY", params: [] },
    ];
    for (const metaTemplate of cases) {
      expect(await meta().sendMessage(textMessage({ metaTemplate }))).toEqual({
        ok: false,
        error: NO_META_TEMPLATE,
        permanent: true,
      });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("treats template and opt-out errors as permanent, rate limits as retryable", async () => {
    vi.stubEnv("META_WA_CAMPAIGN_TEMPLATE_NAME", "weekend_offer");
    const message = textMessage({ metaTemplate: { name_env: "META_WA_CAMPAIGN_TEMPLATE_NAME", params: ["Anita"] } });

    mockFetch(404, { error: { message: "Template name does not exist in the translation", code: 132001 } });
    expect(await meta().sendMessage(message)).toEqual({
      ok: false,
      error: "Template name does not exist in the translation (code 132001)",
      permanent: true,
    });

    mockFetch(400, { error: { message: "Recipient has stopped marketing messages", code: 131050 } });
    expect(await meta().sendMessage(message)).toMatchObject({ ok: false, permanent: true });

    mockFetch(400, { error: { message: "Rate limit hit", code: 131056 } });
    const limited = await meta().sendMessage(message);
    expect(limited).toMatchObject({ ok: false, permanent: false });
    expect(limited.error).not.toContain(TOKEN);
  });

  it("still sends receipts with the invoice template", async () => {
    const fetchMock = mockFetch(200, { messages: [{ id: "wamid.inv" }] });
    expect(await meta().sendInvoice(message({ to: "+919812345678" }))).toEqual({ ok: true, messageId: "wamid.inv" });
    const body = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(body.to).toBe("919812345678");
    expect(body.template.name).toBe("invoice_receipt");
    expect(body.template.components.map((c: { type: string }) => c.type)).toEqual(["header", "body", "button"]);
  });
});

describe("metaTemplateParam", () => {
  it("removes what Meta rejects in parameters", () => {
    expect(metaTemplateParam("  two\nlines\tand     spaces ")).toBe("two lines and spaces");
    expect(metaTemplateParam(" ")).toBe("-");
  });
});

describe("ConsoleMockWhatsAppProvider.sendMessage", () => {
  it("prints the message and reports success", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const result = await new ConsoleMockWhatsAppProvider().sendMessage(textMessage());
    expect(result.ok).toBe(true);
    expect(result.messageId).toMatch(/^mock-wa-/);
    expect(info.mock.calls[0][0]).toContain("Show this at the counter.");
    info.mockRestore();
  });
});
