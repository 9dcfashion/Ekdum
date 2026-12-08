import { Link, Text } from "@react-email/components";
import { EmailLayout, textStyle } from "./layout";

/**
 * Generic outbox email ('message' jobs: night report, alerts, offers, reward balance …).
 * The text is already written by the module that queued the message; this only frames it.
 */
export interface MessageEmailProps {
  businessName: string;
  brandColor: string;
  /** Plain text body. Blank lines separate paragraphs; links become clickable. */
  text: string;
  /**
   * Optional HTML body built by server code (e.g. a report table). Used instead of `text` when set.
   * Never put anything a guest or staff member typed into it without escaping it first.
   */
  html?: string | null;
  /** Small print under the message, e.g. why the guest receives it. */
  footer?: string | null;
}

/** Blank lines split paragraphs; single new lines stay as line breaks. */
export function messageParagraphs(text: string): string[][] {
  return text
    .replace(/\r\n?/g, "\n")
    .trim()
    .split(/\n(?:[ \t]*\n)+/)
    .map((paragraph) => paragraph.split("\n").map((line) => line.trimEnd()))
    .filter((lines) => lines.some((line) => line.trim().length > 0));
}

// A link ends before whitespace, quotes or angle brackets, and never with sentence punctuation.
const URL_PATTERN = /https?:\/\/[^\s<>"']*[^\s<>"'.,;:!?)\]]/g;

/** Splits a line into text and http(s) links, in order. */
export function linkParts(line: string): Array<{ text: string; href?: string }> {
  const parts: Array<{ text: string; href?: string }> = [];
  let last = 0;
  for (const match of line.matchAll(URL_PATTERN)) {
    const start = match.index ?? 0;
    if (start > last) parts.push({ text: line.slice(last, start) });
    parts.push({ text: match[0], href: match[0] });
    last = start + match[0].length;
  }
  if (last < line.length) parts.push({ text: line.slice(last) });
  return parts;
}

/** The inbox preview line: the start of the message on one line. */
export function messagePreview(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > 110 ? `${flat.slice(0, 109).trimEnd()}…` : flat;
}

export function MessageEmail(p: MessageEmailProps) {
  return (
    <EmailLayout
      preview={messagePreview(p.text)}
      brandColor={p.brandColor}
      heading={p.businessName}
      footer={p.footer ?? `${p.businessName} · Sent with Sethly, made by Nine Agents`}
    >
      {p.html ? (
        <div style={{ color: "#18181b", fontSize: 14, lineHeight: "22px" }} dangerouslySetInnerHTML={{ __html: p.html }} />
      ) : (
        messageParagraphs(p.text).map((lines, i) => (
          <Text key={i} style={textStyle}>
            {lines.map((line, j) => (
              <span key={j}>
                {j > 0 ? <br /> : null}
                {linkParts(line).map((part, k) =>
                  part.href ? (
                    <Link key={k} href={part.href} style={{ color: p.brandColor, textDecoration: "underline" }}>
                      {part.text}
                    </Link>
                  ) : (
                    part.text
                  ),
                )}
              </span>
            ))}
          </Text>
        ))
      )}
    </EmailLayout>
  );
}
