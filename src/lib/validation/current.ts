/**
 * Canonical form of the review-screen "current" record (edits + overrides),
 * so that "no change" compares equal to the extraction and junk values never
 * reach the rules. Pure.
 */
import { PROVINCE_CODES, type ProvinceCode } from "./text";
import type { NewCustomerEdits, ReviewCurrent, ReviewLine } from "./types";

export const NEW_CUSTOMER_EDIT_FIELDS = [
  "name",
  "address",
  "city",
  "province",
  "buyer_name",
  "buyer_email",
  "buyer_phone",
  "payment_terms",
] as const satisfies readonly (keyof NewCustomerEdits)[];

export function isProvinceCode(v: unknown): v is ProvinceCode {
  return typeof v === "string" && (PROVINCE_CODES as readonly string[]).includes(v);
}

const cleanText = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);

function normalizeLine(line: ReviewLine): ReviewLine {
  const { part_override, ...rest } = line;
  const part = cleanText(part_override);
  return part ? { ...rest, part_override: part.toUpperCase() } : rest;
}

/**
 * - drops empty overrides (null / "" / unknown province), so an untouched
 *   record deep-equals the extraction
 * - trims new-customer edits ("" becomes null = "cleared"), uppercases provinces
 * - removes a part_override that is empty
 */
export function normalizeReviewCurrent(current: ReviewCurrent): ReviewCurrent {
  const { tax_province, customer_override, new_customer, lines, ...rest } = current;
  const out: ReviewCurrent = { ...rest, lines: lines.map(normalizeLine) };

  const province = cleanText(tax_province)?.toUpperCase();
  if (isProvinceCode(province)) out.tax_province = province;

  if (customer_override?.kind === "new") out.customer_override = { kind: "new" };
  else if (customer_override?.kind === "existing" && cleanText(customer_override.customer_id)) {
    out.customer_override = { kind: "existing", customer_id: cleanText(customer_override.customer_id)! };
  }

  if (new_customer) {
    const edits: NewCustomerEdits = {};
    for (const key of NEW_CUSTOMER_EDIT_FIELDS) {
      if (!(key in new_customer)) continue;
      const value = cleanText(new_customer[key]);
      edits[key] = key === "province" && value ? value.toUpperCase() : value;
    }
    if (Object.keys(edits).length > 0) out.new_customer = edits;
  }
  return out;
}
