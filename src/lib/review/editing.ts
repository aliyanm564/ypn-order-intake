/**
 * Pure edit operations on the review-screen "current" record, and display
 * helpers. Used by the review screen; no React, no I/O.
 */
import type { PurchaseOrderExtraction } from "@/lib/extraction/schema";
import type { CustomerOverride, Flag, NewCustomerEdits, ReviewCurrent, ReviewLine } from "@/lib/validation";

/** Header fields the operator can edit directly. */
export type HeaderField =
  | "po_number"
  | "po_date"
  | "required_date"
  | "buyer_name"
  | "buyer_email"
  | "buyer_phone"
  | "bill_to_address"
  | "ship_to_address"
  | "ship_via"
  | "terms"
  | "notes";

/** Empty input means "not set". */
const blankToNull = (v: string | null): string | null => (v === null || v.trim() === "" ? null : v);

export function setHeaderField(current: ReviewCurrent, field: HeaderField, value: string | null): ReviewCurrent {
  return { ...current, [field]: blankToNull(value) };
}

export type LinePatch = Partial<Pick<ReviewLine, "description" | "qty" | "uom" | "unit_price" | "part_override">>;

export function setLine(current: ReviewCurrent, line: number, patch: LinePatch): ReviewCurrent {
  return { ...current, lines: current.lines.map((l) => (l.line === line ? { ...l, ...patch } : l)) };
}

export function removeLine(current: ReviewCurrent, line: number): ReviewCurrent {
  return { ...current, lines: current.lines.filter((l) => l.line !== line) };
}

/** Puts a removed line back (its last version), keeping lines in printed order. */
export function restoreLine(current: ReviewCurrent, restored: ReviewLine): ReviewCurrent {
  if (current.lines.some((l) => l.line === restored.line)) return current;
  return { ...current, lines: [...current.lines, restored].sort((a, b) => a.line - b.line) };
}

export function setCustomerOverride(current: ReviewCurrent, override: CustomerOverride | null): ReviewCurrent {
  return { ...current, customer_override: override };
}

export function setNewCustomerField(current: ReviewCurrent, field: keyof NewCustomerEdits, value: string | null): ReviewCurrent {
  return { ...current, new_customer: { ...(current.new_customer ?? {}), [field]: blankToNull(value) } };
}

export function setTaxProvince(current: ReviewCurrent, province: string | null): ReviewCurrent {
  return { ...current, tax_province: blankToNull(province) };
}

/** Line numbers printed on the PDF that are no longer in current (removed by the operator). */
export function removedLineNumbers(extracted: PurchaseOrderExtraction, current: ReviewCurrent): number[] {
  const kept = new Set(current.lines.map((l) => l.line));
  return extracted.lines.map((l) => l.line).filter((n) => !kept.has(n));
}

/**
 * Field paths a flag points at, for yellow highlights: "po_number",
 * "required_date", "subtotal", "customer", "lines[3].unit_price", ...
 */
export function flaggedFields(flags: Flag[]): Set<string> {
  const out = new Set<string>();
  for (const f of flags) {
    if (f.code === "NEW_CUSTOMER") out.add("customer");
    if (!f.field) continue;
    out.add(f.field);
    // An unknown part is fixed in the matched-part cell.
    if (f.code === "UNKNOWN_PART" && f.line !== undefined) out.add(`lines[${f.line}].part`);
  }
  return out;
}

/** "How to fix" hint for a blocking flag. */
export function fixHint(flag: Flag): string {
  switch (flag.code) {
    case "UNKNOWN_PART": {
      const s = flag.details?.suggestion;
      return typeof s === "string" && s
        ? `Use ${s} in the matched part column, type another part number, or remove the line.`
        : "Type a known part number in the matched part column, or remove the line.";
    }
    case "DUPLICATE_PO":
      return "This PO is already in the system. Reject this document.";
    default:
      return "";
  }
}

/** "PO price" / "required date" etc. for the acknowledge label. */
export function ackLabel(flag: Flag): string {
  switch (flag.code) {
    case "PRICE_MISMATCH":
      return `Price on line ${flag.line}`;
    case "DATE_UNCLEAR":
      return "Required date";
    case "NEW_CUSTOMER":
      return "New customer";
    case "MATH_ERROR":
      return flag.line !== undefined ? `Math on line ${flag.line}` : "Subtotal math";
    default:
      return flag.code;
  }
}
