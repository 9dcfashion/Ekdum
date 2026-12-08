/** Labels and colours for offers. Pure: safe for client and server. */
import type { Tone } from "@/components/shared/status-badge";
import { SEGMENT_INFO } from "@/lib/guests/segments";
import type { CampaignListRow, CampaignRow, CampaignState, RecipientStatus } from "./types";

export const CAMPAIGN_STATE: Record<CampaignState, { label: string; tone: Tone }> = {
  sending: { label: "Sending", tone: "blue" },
  sent: { label: "Sent", tone: "green" },
  cancelled: { label: "Stopped", tone: "gray" },
};

export const RECIPIENT_STATUS: Record<RecipientStatus, { label: string; tone: Tone }> = {
  queued: { label: "Waiting", tone: "gray" },
  sending: { label: "Sending", tone: "blue" },
  sent: { label: "Sent", tone: "green" },
  failed: { label: "Failed", tone: "red" },
  withdrawn: { label: "Not sent", tone: "gray" },
};

/** "Slipping away · Fatehpura" / "All guests · all outlets". */
export function audienceLabel(row: Pick<CampaignListRow, "segment" | "outlet_name">, outletCount = 1): string {
  const group = SEGMENT_INFO[row.segment].label;
  if (row.outlet_name) return `${group} · ${row.outlet_name}`;
  return outletCount > 1 ? `${group} · all outlets` : group;
}

export function channelLabel(channel: CampaignRow["channel"]): string {
  return channel === "whatsapp_email" ? "WhatsApp and email" : "WhatsApp";
}

/** "2 of 3 sent" style counts for a list row. */
export function deliveryLabel(f: { sent: number; recipients: number; failed: number; waiting: number }): string {
  const parts = [`${f.sent.toLocaleString("en-IN")} of ${f.recipients.toLocaleString("en-IN")} sent`];
  if (f.waiting > 0) parts.push(`${f.waiting.toLocaleString("en-IN")} waiting`);
  if (f.failed > 0) parts.push(`${f.failed.toLocaleString("en-IN")} failed`);
  return parts.join(" · ");
}

/** Friendly words for the hints the offer functions raise (the database message is used otherwise). */
export const SEND_HINT_MESSAGES: Record<string, string> = {
  too_many_campaigns: "You can send up to 3 offers a day. Please try again tomorrow.",
  whatsapp_off: "WhatsApp messages are switched off. Turn them on in Settings → Notifications.",
  no_recipients:
    "Nobody in this group can get an offer right now. Offers go only to guests who said yes to offers, have a phone number and did not get one in the last 24 hours.",
  app_url_invalid: "The app address is not set up. Ask your Sethly admin to set NEXT_PUBLIC_APP_URL.",
};
