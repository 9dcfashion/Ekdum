import { describe, expect, it } from "vitest";
import { GUEST_SEGMENTS } from "@/lib/guests/segments";
import { audienceLabel, deliveryLabel } from "./format";
import { CAMPAIGN_IDEAS, findIdea } from "./ideas";
import { sendCampaignSchema, unsubscribeSchema } from "./schema";
import {
  estimateFeePaise,
  fillName,
  guestsLabel,
  isOptOutToken,
  MESSAGE_MAX,
  NAME_TOKEN,
  offerText,
  parseFeePaise,
  tidyMessage,
} from "./text";
import { parseAudience, parseCampaignList, parseFigures, parseRecipientPage, parseSendResult } from "./types";

const UUID = "4f1c2b3a-1d2e-4f5a-8b9c-0d1e2f3a4b5c";

describe("offer text", () => {
  it("fills in the first name everywhere it is typed", () => {
    expect(fillName("Hi {name}! {name}, see you.", "Rohan")).toBe("Hi Rohan! Rohan, see you.");
    expect(fillName("No name here", "Rohan")).toBe("No name here");
  });

  it("ends every message with the sender and the stop link, like the database", () => {
    expect(
      offerText({
        message: "Hi {name}, chai is on us.",
        firstName: "Neha",
        senderLabel: "Brew & Bun, Fatehpura",
        stopUrl: "https://sethly.in/u/abc",
      }),
    ).toBe("Hi Neha, chai is on us.\n\nBrew & Bun, Fatehpura\nTo stop offers: https://sethly.in/u/abc");
  });

  it("tidies what was typed the way the database does", () => {
    expect(tidyMessage("  Hi\r\n\n\n\nthere\u0007 \n ")).toBe("Hi\n\nthere");
    expect(tidyMessage("\t")).toBe("");
  });

  it("reads the per-message fee from the environment", () => {
    expect(parseFeePaise("88")).toBe(88);
    expect(parseFeePaise(" 78.46 ")).toBe(78.46);
    expect(parseFeePaise("")).toBeNull();
    expect(parseFeePaise(undefined)).toBeNull();
    expect(parseFeePaise("abc")).toBeNull();
    expect(parseFeePaise("0")).toBeNull();
    expect(parseFeePaise("-5")).toBeNull();
    expect(estimateFeePaise(78.46, 310)).toBe(24323);
    expect(estimateFeePaise(88, -1)).toBe(0);
  });

  it("labels counts and checks opt-out tokens", () => {
    expect(guestsLabel(1)).toBe("1 guest");
    expect(guestsLabel(1240)).toBe("1,240 guests");
    expect(isOptOutToken("a".repeat(64))).toBe(true);
    expect(isOptOutToken("short")).toBe(false);
    expect(isOptOutToken("x".repeat(40) + "/../")).toBe(false);
    expect(isOptOutToken(undefined)).toBe(false);
  });
});

describe("message ideas", () => {
  it("has the eight ideas from the deck, each for a real group and within the limits", () => {
    expect(CAMPAIGN_IDEAS.map((i) => i.title)).toEqual([
      "We miss you",
      "Birthday treat",
      "Fill a slow Tuesday",
      "Rain special",
      "New menu preview",
      "Festival pre-orders",
      "Make it right",
      "Private invite",
    ]);
    for (const idea of CAMPAIGN_IDEAS) {
      expect(GUEST_SEGMENTS).toContain(idea.segment);
      expect(idea.message).toContain(NAME_TOKEN);
      expect(idea.message.length).toBeLessThanOrEqual(MESSAGE_MAX);
      expect(idea.title.length).toBeLessThanOrEqual(80);
    }
    expect(new Set(CAMPAIGN_IDEAS.map((i) => i.key)).size).toBe(8);
    expect(findIdea("rain_special")?.title).toBe("Rain special");
    expect(findIdea("nope")).toBeNull();
  });
});

describe("send schema", () => {
  const base = { client_uuid: UUID, outlet_id: null, name: " Rain  special ", segment: "all", message: " Hi {name}\r\n " };

  it("tidies the name and message", () => {
    const r = sendCampaignSchema.parse(base);
    expect(r).toEqual({ client_uuid: UUID, outlet_id: null, name: "Rain special", segment: "all", message: "Hi {name}", also_email: false });
    expect(sendCampaignSchema.parse({ ...base, outlet_id: "" }).outlet_id).toBeNull();
  });

  it("refuses empty or long text, unknown groups and bad ids", () => {
    expect(sendCampaignSchema.safeParse({ ...base, message: " \n " }).success).toBe(false);
    expect(sendCampaignSchema.safeParse({ ...base, message: "x".repeat(1001) }).success).toBe(false);
    expect(sendCampaignSchema.safeParse({ ...base, message: "x".repeat(1000) }).success).toBe(true);
    expect(sendCampaignSchema.safeParse({ ...base, name: "  " }).success).toBe(false);
    expect(sendCampaignSchema.safeParse({ ...base, name: "x".repeat(81) }).success).toBe(false);
    expect(sendCampaignSchema.safeParse({ ...base, segment: "everyone" }).success).toBe(false);
    expect(sendCampaignSchema.safeParse({ ...base, client_uuid: "x" }).success).toBe(false);
    expect(sendCampaignSchema.safeParse({ ...base, outlet_id: "x" }).success).toBe(false);
  });

  it("checks the opt-out token shape", () => {
    expect(unsubscribeSchema.safeParse({ token: "a".repeat(64) }).success).toBe(true);
    expect(unsubscribeSchema.safeParse({ token: "bad token" }).success).toBe(false);
    expect(unsubscribeSchema.safeParse({}).success).toBe(false);
  });
});

describe("parsers", () => {
  it("fills every group in the audience, even when the database leaves one out", () => {
    const a = parseAudience({
      segments: { all: { total: 10, said_yes: 4, recent: 1, ready: 3 } },
      sent_today: "1",
      whatsapp_enabled: false,
      sender_label: "Brew & Bun",
    });
    expect(a.segments.all).toEqual({ total: 10, said_yes: 4, recent: 1, ready: 3 });
    expect(a.segments.regulars).toEqual({ total: 0, said_yes: 0, recent: 0, ready: 0 });
    expect(a).toMatchObject({ sent_today: 1, daily_limit: 3, max_recipients: 1000, whatsapp_enabled: false, email_enabled: true });
    expect(parseAudience(null).segments.all.total).toBe(0);
  });

  it("reads figures, list rows and recipients defensively", () => {
    expect(parseFigures({ sent: "5", state: "weird", window_open: true })).toMatchObject({ sent: 5, state: "sent", window_open: true });
    const list = parseCampaignList({
      total: 1,
      sent_today: 2,
      daily_limit: 3,
      rows: [{ id: UUID, name: "Rain", segment: "regulars", outlet_name: null, channel: "whatsapp_email", sent: 2, state: "sending" }],
    });
    expect(list.rows[0]).toMatchObject({ id: UUID, segment: "regulars", channel: "whatsapp_email", sent: 2, state: "sending" });
    expect(parseCampaignList({ rows: [{ segment: "nope" }] }).rows[0].segment).toBe("all");

    const page = parseRecipientPage({
      total: 2,
      rows: [
        { id: "a", phone: "98290 •••••", status: "sent", came_back: true, name: null },
        { id: "b", status: "nonsense" },
      ],
    });
    expect(page.rows[0]).toMatchObject({ name: null, phone: "98290 •••••", status: "sent", came_back: true, opted_out: false });
    expect(page.rows[1]).toMatchObject({ status: "withdrawn", phone: "•••••", email_status: null });
    expect(parseSendResult({ campaign_id: UUID, queued: 3, skipped: "2", existing: true })).toEqual({
      campaign_id: UUID,
      queued: 3,
      skipped: 2,
      emails: 0,
      existing: true,
    });
  });

  it("labels rows for the list", () => {
    expect(audienceLabel({ segment: "slipping_away", outlet_name: "Fatehpura" })).toBe("Slipping away · Fatehpura");
    expect(audienceLabel({ segment: "all", outlet_name: null }, 2)).toBe("All guests · all outlets");
    expect(audienceLabel({ segment: "all", outlet_name: null }, 1)).toBe("All guests");
    expect(deliveryLabel({ sent: 2, recipients: 5, failed: 1, waiting: 2 })).toBe("2 of 5 sent · 2 waiting · 1 failed");
  });
});
