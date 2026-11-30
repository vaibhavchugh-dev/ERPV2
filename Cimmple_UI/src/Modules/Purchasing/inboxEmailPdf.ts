import { jsPDF } from "jspdf";

export interface InboxEmailContent {
  fromLabel: string;
  subject?: string | null;
  receivedLabel?: string | null;
  bodyText?: string | null;
  bodyHtml?: string | null;
}

const BLOCK_TAGS = new Set([
  "P", "DIV", "BR", "TR", "LI", "UL", "OL", "H1", "H2", "H3", "H4", "H5", "H6",
  "TABLE", "SECTION", "ARTICLE", "BLOCKQUOTE", "PRE", "HR",
]);

/** Plain text from an HTML email body, keeping line / table-cell separation. */
export const htmlToPlainText = (html: string): string => {
  if (!html) return "";
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("script,style,head,title").forEach((n) => n.remove());

  let out = "";
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      out += (node.textContent || "").replace(/\s+/g, " ");
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as Element;
    const tag = el.tagName;
    if (tag === "BR") {
      out += "\n";
      return;
    }
    const isBlock = BLOCK_TAGS.has(tag);
    if (isBlock && !out.endsWith("\n")) out += "\n";
    el.childNodes.forEach(walk);
    if (tag === "TD" || tag === "TH") out += "  |  ";
    if (isBlock && !out.endsWith("\n")) out += "\n";
  };
  walk(doc.body);

  return out
    .split("\n")
    .map((l) => l.replace(/[ \t]+/g, " ").replace(/(\s\|\s*)+$/, "").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
};

/** The built-in PDF fonts only cover Latin-1: normalise typographic characters, drop the rest. */
const toLatin1 = (text: string): string => {
  const normalised = text
    .replace(/[\u2018\u2019\u201A\u2032]/g, "'")
    .replace(/[\u201C\u201D\u201E\u2033]/g, '"')
    .replace(/[\u2013\u2014\u2212]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/[\u00A0\u2007\u202F\u200B]/g, " ")
    .replace(/\u20AC/g, "EUR")
    .replace(/[\u2022\u25CF\u25AA]/g, "-");
  let out = "";
  for (const ch of normalised) {
    const code = ch.charCodeAt(0);
    if (code === 9 || code === 10 || (code >= 32 && code <= 255)) out += ch;
    else out += "?";
  }
  return out;
};

/** True when the email has any subject or body text worth extracting from. */
export const emailHasContent = (email: InboxEmailContent): boolean =>
  Boolean(
    (email.subject || "").trim() ||
      (email.bodyText || "").trim() ||
      htmlToPlainText(email.bodyHtml || "").trim()
  );

/**
 * Renders the email (sender, subject, date, body) as a text PDF so it can go through the same
 * `/DocumentExtraction/Extract` flow as an attached PDF.
 */
export const buildEmailPdfFile = (email: InboxEmailContent): File => {
  const body = (email.bodyText || "").trim() || htmlToPlainText(email.bodyHtml || "");

  const pdf = new jsPDF({ unit: "pt", format: "letter" });
  const margin = 48;
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const maxWidth = pageWidth - margin * 2;
  let y = margin;

  const writeLines = (text: string, size: number, bold: boolean) => {
    pdf.setFont("helvetica", bold ? "bold" : "normal");
    pdf.setFontSize(size);
    const lineHeight = size * 1.35;
    const lines = pdf.splitTextToSize(toLatin1(text), maxWidth) as string[];
    for (const line of lines) {
      if (y + lineHeight > pageHeight - margin) {
        pdf.addPage();
        y = margin;
      }
      pdf.text(line, margin, y);
      y += lineHeight;
    }
  };

  writeLines(`Subject: ${(email.subject || "").trim() || "(no subject)"}`, 13, true);
  y += 4;
  writeLines(`From: ${email.fromLabel || "Unknown sender"}`, 10, false);
  if (email.receivedLabel) writeLines(`Date: ${email.receivedLabel}`, 10, false);
  y += 10;
  writeLines(body || "(no text)", 11, false);

  const blob = pdf.output("blob");
  return new File([blob], "email.pdf", { type: "application/pdf" });
};
