/**
 * Confirmation email text, from the brief's English template or the French
 * template in CLAUDE.md (QC customers or language: fr). Pure and
 * deterministic: hand-rolled number/date formatting, no Intl/ICU differences.
 */
import type { ValidatedOrder } from "@/lib/validation";

export const SO_PLACEHOLDER = "(assigned on approval)";

export type EmailLanguage = "en" | "fr";

export type ConfirmationEmail = {
  language: EmailLanguage;
  /** The buyer's address before the demo redirect (PDF email, else the CRM's). */
  originalTo: string | null;
  subject: string;
  body: string;
};

export type EmailDraft = { subject: string; body: string };

const NBSP = " ";

/** "$2,756.00" (en) or "2 756,00 $" (fr, with non-breaking spaces). Integer-cent math. */
export function formatCad(amount: number, language: EmailLanguage): string {
  const cents = Math.round(Math.abs(amount) * 100);
  const whole = Math.floor(cents / 100).toString();
  const frac = (cents % 100).toString().padStart(2, "0");
  const sign = amount < 0 ? "-" : "";
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, language === "fr" ? NBSP : ",");
  return language === "fr" ? `${sign}${grouped},${frac}${NBSP}$` : `${sign}$${grouped}.${frac}`;
}

export function formatQty(qty: number, language: EmailLanguage): string {
  const text = Number.isInteger(qty) ? String(qty) : qty.toFixed(3).replace(/0+$/, "").replace(/\.$/, "");
  return language === "fr" ? text.replace(".", ",") : text;
}

const MONTHS_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MONTHS_FR = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

/** "December 12, 2026" / "12 décembre 2026" ("1er" for the first). Null if not an ISO date. */
export function formatIsoDate(iso: string | null, language: EmailLanguage): string | null {
  const m = iso ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso) : null;
  if (!m) return null;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (month < 1 || month > 12) return null;
  return language === "fr"
    ? `${day === 1 ? "1er" : day} ${MONTHS_FR[month - 1]} ${year}`
    : `${MONTHS_EN[month - 1]} ${day}, ${year}`;
}

/** "GST 5% + QST 9.975%" -> "TPS 5 % + TVQ 9,975 %". */
export function frenchTaxLabel(label: string): string {
  const names: Record<string, string> = { GST: "TPS", QST: "TVQ", HST: "TVH", PST: "TVP", RST: "TVD" };
  return label
    .replace(/\b(GST|QST|HST|PST|RST)\b/g, (n) => names[n])
    .replace(/(\d+)\.(\d+)/g, "$1,$2")
    .replace(/(\d)%/g, `$1${NBSP}%`);
}

export function emailLanguage(validated: Pick<ValidatedOrder, "customer" | "fields">): EmailLanguage {
  const province =
    validated.customer.kind === "matched" ? validated.customer.record.province : validated.customer.proposed.province;
  return validated.fields.language.value === "fr" || province === "QC" ? "fr" : "en";
}

export function buildConfirmationEmail(
  validated: Pick<ValidatedOrder, "customer" | "fields" | "lines" | "totals">,
  options: { soNumber?: string | null } = {},
): ConfirmationEmail {
  const lang = emailLanguage(validated);
  const fr = lang === "fr";
  const { fields, totals } = validated;

  const po = fields.po_number.value ?? "-";
  const so = options.soNumber || SO_PLACEHOLDER;
  const firstName = fields.buyer_name.value?.trim().split(/\s+/)[0] || null;
  const tbc = fr ? "à confirmer" : "to be confirmed";
  const money = (v: number | null) => (v === null ? tbc : formatCad(v, lang));

  const lineItems = validated.lines.map((l) => {
    const qty = l.qty === null ? "?" : formatQty(l.qty, lang);
    const description = l.description ?? l.our_part_number ?? l.part_number_as_written ?? "";
    return `${qty} x ${description} @ ${money(l.unit_price)}`;
  });

  const taxLabel = totals.tax_label ? (fr ? frenchTaxLabel(totals.tax_label) : totals.tax_label) : fr ? "Taxes" : "Tax";
  const requiredDate = formatIsoDate(fields.required_date.value, lang) ?? fields.required_date_raw.value ?? tbc;

  const body = fr
    ? [
        firstName ? `Bonjour ${firstName},` : "Bonjour,",
        "",
        `Merci pour votre commande. Nous avons bien reçu le bon de commande ${po} et l'avons saisi sous le numéro de commande client ${so}.`,
        "",
        ...lineItems,
        `Sous-total : ${money(totals.subtotal.value)}`,
        `${taxLabel} : ${money(totals.tax)}`,
        `Total : ${money(totals.total)}`,
        "",
        `Date requise : ${requiredDate}. Nous vous confirmerons la date d'expédition sous peu.`,
        "",
        "Merci,",
        "Prairieforge Industrial Ltd.",
      ]
    : [
        firstName ? `Hi ${firstName},` : "Hi there,",
        "",
        `Thanks for your order. We've received PO ${po} and entered it as sales order ${so}.`,
        "",
        ...lineItems,
        `Subtotal: ${money(totals.subtotal.value)}`,
        `${taxLabel}: ${money(totals.tax)}`,
        `Total: ${money(totals.total)}`,
        "",
        `Requested date: ${requiredDate}. We'll confirm the ship date shortly.`,
        "",
        "Thanks,",
        "Prairieforge Industrial Ltd.",
      ];

  return {
    language: lang,
    originalTo: fields.buyer_email.value,
    subject: fr ? `Confirmation de commande - BC ${po}` : `Order confirmation - PO ${po}`,
    body: body.join("\n"),
  };
}
