/**
 * Pure approval helpers: folder paths, the email recipient, the final email
 * text. No I/O; env values are passed in.
 */
import { type EmailDraft, SO_PLACEHOLDER } from "@/lib/review/email";

/** "Groupe Saint-Laurent Industriel" -> "groupe-saint-laurent-industriel" (accents dropped). */
export function slugify(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export type FolderPath = {
  /** Display folder, e.g. "/Customers/Bowridge Energy Services". */
  folder: string;
  /** "<PO#>.pdf" */
  fileName: string;
  /** "/Customers/Bowridge Energy Services/BES-PO-24187.pdf" */
  displayPath: string;
  /** Object key in the customer-folders bucket: "customers/bowridge-energy-services/bes-po-24187.pdf". */
  storageKey: string;
};

/**
 * Where an approved PO's PDF is filed. The display path keeps the customer's
 * folder as written; the Storage key is slugified (safe characters only).
 */
export function customerFolderPath(customer: { folder: string }, poNumber: string): FolderPath {
  const folder = customer.folder.replace(/\/+$/, "");
  // A PO number can't create sub-folders in the display name.
  const fileName = `${poNumber.trim().replace(/[\\/]/g, "-")}.pdf`;
  const segments = folder.split("/").filter(Boolean).map(slugify).filter(Boolean);
  const fileSlug = slugify(poNumber) || "po";
  return {
    folder,
    fileName,
    displayPath: `${folder}/${fileName}`,
    storageKey: [...segments, `${fileSlug}.pdf`].join("/"),
  };
}

/**
 * Demo rule: every email goes to DEMO_REDIRECT_ALL_EMAIL_TO. There is no
 * fallback to the real recipient: an unset redirect is an error.
 */
export function resolveRecipient(
  originalTo: string | null,
  env: { DEMO_REDIRECT_ALL_EMAIL_TO?: string | null },
): { originalTo: string | null; actualTo: string } {
  const redirect = env.DEMO_REDIRECT_ALL_EMAIL_TO?.trim();
  if (!redirect) throw new Error("DEMO_REDIRECT_ALL_EMAIL_TO is not set: refusing to send email to a real recipient.");
  return { originalTo, actualTo: redirect };
}

/** Replaces every "(assigned on approval)" with the real SO number (generated or operator-edited text). */
export function finalizeEmail(email: EmailDraft, soNumber: string): EmailDraft {
  const fill = (s: string) => s.split(SO_PLACEHOLDER).join(soNumber);
  return { subject: fill(email.subject), body: fill(email.body) };
}

/** The copy actually sent in demo mode: one banner line on top. The stored body has no banner. */
export function demoSentBody(body: string, originalTo: string | null): string {
  return `[Demo: originally addressed to ${originalTo ?? "no buyer email"}]\n\n${body}`;
}
