/**
 * Messaging providers sit behind these interfaces so a BSP (Gupshup, Interakt,
 * AiSensy …) or another email service can be swapped in without touching callers.
 */

export interface SendResult {
  ok: boolean;
  /** Provider's id for the message, shown on the invoice page. */
  messageId?: string;
  error?: string;
  /** True when retrying cannot help (bad address, template rejected, opted out). */
  permanent?: boolean;
}

export interface EmailAttachment {
  filename: string;
  content: Buffer;
  contentType?: string;
}

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  attachments?: EmailAttachment[];
  replyTo?: string;
  /** Display name for the From header, e.g. the shop's name. The address always comes from EMAIL_FROM. */
  fromName?: string;
}

export interface EmailProvider {
  readonly name: string;
  send(message: EmailMessage): Promise<SendResult>;
}

/** An invoice receipt sent with an approved WhatsApp utility template. */
export interface WhatsAppInvoiceMessage {
  /** E.164, e.g. +919876543210. */
  to: string;
  customerName: string;
  businessName: string;
  invoiceNumber: string;
  /** Already formatted, e.g. "₹1,234.00". */
  amount: string;
  /** Publicly reachable PDF URL (the document header). */
  pdfUrl: string;
  pdfFilename: string;
  /** The token part of /i/{token}, used as the URL button's dynamic suffix. */
  publicToken: string;
  /** Full public link, used by providers that take a whole URL. */
  publicUrl: string;
  /** The rendered invoice PDF. Set only for providers with `attachesPdf` (they upload the file instead of linking it). */
  pdf?: Buffer;
}

/**
 * Only environment variables named like this may hold a Meta template name, so a queued payload can
 * never make the worker read another secret from the environment (and send it to Meta).
 */
export const META_TEMPLATE_ENV_PATTERN = /^META_WA_[A-Z0-9_]+_TEMPLATE_NAME$/;

/**
 * The approved Meta template to use for a message. Business-initiated WhatsApp messages on the
 * Cloud API must be templates, so `name_env` names the environment variable that holds the
 * template's name (for example META_WA_CAMPAIGN_TEMPLATE_NAME) and `params` fill {{1}}, {{2}} … in its body.
 */
export interface MetaTemplateRef {
  name_env: string;
  params: string[];
}

/** A plain text WhatsApp message (night report, alert, offer, reward balance …). */
export interface WhatsAppTextMessage {
  /** E.164, e.g. +919876543210. */
  to: string;
  /** Sent as is by providers that allow free-form text (mock, Evolution). */
  text: string;
  /** Used by the Meta provider instead of `text`; without it Meta cannot send the message. */
  metaTemplate?: MetaTemplateRef | null;
}

export interface WhatsAppProvider {
  readonly name: string;
  /**
   * True when the provider uploads the PDF itself rather than giving WhatsApp `pdfUrl` to fetch.
   * The worker then renders the PDF and passes it as `message.pdf`.
   */
  readonly attachesPdf?: boolean;
  sendInvoice(message: WhatsAppInvoiceMessage): Promise<SendResult>;
  sendMessage(message: WhatsAppTextMessage): Promise<SendResult>;
}
