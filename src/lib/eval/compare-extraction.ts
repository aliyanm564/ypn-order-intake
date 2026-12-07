/**
 * Compares an extraction result with the answer key
 * (docs/kit/test_answers/customer_po_answers.json). Pure logic, no I/O.
 *
 * The answer key uses different names and mixes extracted fields with
 * fields produced by later phases (matching, enrichment, validation):
 *
 *   answer key                                  extraction schema
 *   required_date_as_written                    required_date_raw
 *   ship_to                                     ship_to_address
 *   lines[].description_on_po                   lines[].description
 *   lines[].unit_price_on_po                    lines[].unit_price
 *   lines[].customer_part_number ?? our_part_number   lines[].part_number_as_written
 *
 * Later-phase fields are reported as SKIPPED, not failures.
 */
import { z } from "zod";

import type { PurchaseOrderExtraction } from "@/lib/extraction/schema";
import type { Flag, ValidatedOrder } from "@/lib/validation/types";

// ---------------------------------------------------------------------------
// Answer key shape
// ---------------------------------------------------------------------------

const answerLineSchema = z.object({
  line: z.number(),
  customer_part_number: z.string().nullable(),
  our_part_number: z.string(),
  description_on_po: z.string(),
  qty: z.number(),
  uom: z.string(),
  unit_price_on_po: z.number(),
  list_price: z.number().nullable(),
  extended: z.number(),
});

export const answerEntrySchema = z.object({
  file: z.string(),
  scenario: z.string().optional(),
  customer_id: z.string().nullable(),
  customer_name: z.string(),
  buyer_name: z.string(),
  buyer_email: z.string(),
  po_number: z.string(),
  po_date: z.string(),
  required_date_as_written: z.string(),
  ship_to: z.string(),
  ship_via: z.string(),
  terms: z.string(),
  lines: z.array(answerLineSchema),
  subtotal: z.number(),
  tax_rate_for_order_ack: z.number(),
  expected_flags: z.array(z.string()),
});

export const answerKeySchema = z.array(answerEntrySchema);
export type AnswerEntry = z.infer<typeof answerEntrySchema>;

/**
 * Answer-key fields that are NOT printed on the PDF. The answer key holds the
 * final (enriched) value; extraction must return null for them, and a later
 * phase fills them from the customer record (CLAUDE.md, "Comparing against
 * the answer key").
 */
export const FILLED_BY_ENRICHMENT: Record<string, string[]> = {
  "PO_03_Coastline_CMF-3391.pdf": ["buyer_email", "terms"],
};

// ---------------------------------------------------------------------------
// Normalization
// ---------------------------------------------------------------------------

/** Free text (addresses, descriptions, names): case, whitespace, line breaks and commas ignored. */
export function normalizeText(value: string): string {
  return value.toLowerCase().replace(/[,\r\n]/g, " ").replace(/\s+/g, " ").trim();
}

export const MONEY_TOLERANCE = 0.005;

export function moneyEqual(a: number, b: number): boolean {
  return Math.abs(a - b) <= MONEY_TOLERANCE + 1e-9;
}

type Kind = "text" | "exact" | "money" | "number";

function matches(kind: Kind, expected: string | number | null, got: string | number | null): boolean {
  if (expected === null || got === null) return expected === got;
  switch (kind) {
    case "text":
      return typeof expected === "string" && typeof got === "string" && normalizeText(expected) === normalizeText(got);
    case "exact":
      return expected === got;
    case "money":
      return typeof expected === "number" && typeof got === "number" && moneyEqual(expected, got);
    case "number":
      return typeof expected === "number" && typeof got === "number" && expected === got;
  }
}

// ---------------------------------------------------------------------------
// Comparison
// ---------------------------------------------------------------------------

/**
 * KEY_ISSUE: the difference comes from the answer key itself (see the note on
 * each one). Reported, never counted as PASS, and not a failure of the code.
 */
export type FieldStatus = "PASS" | "FAIL" | "SKIPPED" | "KEY_ISSUE";

export type FieldResult = {
  field: string;
  status: FieldStatus;
  expected?: unknown;
  got?: unknown;
  note?: string;
};

export type PoComparison = { file: string; results: FieldResult[] };

/**
 * Expected parsed required_date: the date in a DATE_UNCLEAR flag
 * ("... parsed as YYYY-MM-DD ..."), otherwise the as-written text when it is
 * already a YYYY-MM-DD date, otherwise null.
 */
export function expectedRequiredDate(answer: AnswerEntry): string | null {
  for (const flag of answer.expected_flags) {
    const m = /^DATE_UNCLEAR:.*parsed as (\d{4}-\d{2}-\d{2})/.exec(flag);
    if (m) return m[1];
  }
  return /^\d{4}-\d{2}-\d{2}$/.test(answer.required_date_as_written)
    ? answer.required_date_as_written
    : null;
}

export function compareExtraction(answer: AnswerEntry, got: PurchaseOrderExtraction): PoComparison {
  const results: FieldResult[] = [];
  const enriched = new Set(FILLED_BY_ENRICHMENT[answer.file] ?? []);

  const check = (field: string, kind: Kind, expected: string | number | null, actual: string | number | null) => {
    const pass = matches(kind, expected, actual);
    results.push(pass ? { field, status: "PASS" } : { field, status: "FAIL", expected, got: actual });
  };

  const top = (field: keyof PurchaseOrderExtraction, kind: Kind, expected: string | number | null) => {
    const actual = got[field] as string | number | null;
    if (enriched.has(field)) {
      results.push(
        actual === null
          ? { field, status: "PASS", note: "expected null; filled by enrichment later" }
          : {
              field,
              status: "FAIL",
              expected: null,
              got: actual,
              note: "not printed on the PDF; expected null (filled by enrichment later)",
            },
      );
      return;
    }
    check(field, kind, expected, actual);
  };

  top("customer_name", "text", answer.customer_name);
  top("buyer_name", "text", answer.buyer_name);
  top("buyer_email", "exact", answer.buyer_email);
  top("po_number", "exact", answer.po_number);
  top("po_date", "exact", answer.po_date);
  top("required_date_raw", "exact", answer.required_date_as_written);
  top("required_date", "exact", expectedRequiredDate(answer));
  top("ship_to_address", "text", answer.ship_to);
  top("ship_via", "text", answer.ship_via);
  top("terms", "text", answer.terms);
  top("subtotal", "money", answer.subtotal);

  results.push(
    got.lines.length === answer.lines.length
      ? { field: "lines.count", status: "PASS" }
      : { field: "lines.count", status: "FAIL", expected: answer.lines.length, got: got.lines.length },
  );

  answer.lines.forEach((expectedLine, i) => {
    const p = `lines[${i + 1}]`;
    const line = got.lines[i];
    if (!line) {
      results.push({ field: p, status: "FAIL", expected: `line ${expectedLine.line}`, got: "missing" });
      return;
    }
    check(`${p}.line`, "number", expectedLine.line, line.line);
    check(
      `${p}.part_number_as_written`,
      "exact",
      expectedLine.customer_part_number ?? expectedLine.our_part_number,
      line.part_number_as_written,
    );
    check(`${p}.description`, "text", expectedLine.description_on_po, line.description);
    check(`${p}.qty`, "number", expectedLine.qty, line.qty);
    check(`${p}.uom`, "exact", expectedLine.uom, line.uom);
    check(`${p}.unit_price`, "money", expectedLine.unit_price_on_po, line.unit_price);
    check(`${p}.extended`, "money", expectedLine.extended, line.extended);
    if (expectedLine.customer_part_number !== null) {
      results.push({
        field: `${p}.our_part_number`,
        status: "SKIPPED",
        note: `${expectedLine.customer_part_number} -> ${expectedLine.our_part_number}: cross-reference mapping (Phase 3)`,
      });
    }
    results.push({ field: `${p}.list_price`, status: "SKIPPED", note: "item master lookup (Phase 3)" });
  });

  results.push({ field: "customer_id", status: "SKIPPED", note: "customer matching (Phase 3)" });
  results.push({ field: "tax_rate_for_order_ack", status: "SKIPPED", note: "tax rules (Phase 3)" });
  results.push({ field: "expected_flags", status: "SKIPPED", note: "validation rules (Phase 3)" });

  return { file: answer.file, results };
}

export function summarize(comparisons: PoComparison[]): Record<FieldStatus, number> {
  const counts: Record<FieldStatus, number> = { PASS: 0, FAIL: 0, SKIPPED: 0, KEY_ISSUE: 0 };
  for (const c of comparisons) for (const r of c.results) counts[r.status]++;
  return counts;
}

// ---------------------------------------------------------------------------
// Full mode: validated order vs EVERY answer-key field
// ---------------------------------------------------------------------------

/** "PRICE_MISMATCH: line 1 ..." -> "PRICE_MISMATCH:line=1"; "NEW_CUSTOMER: ..." -> "NEW_CUSTOMER". */
export function answerFlagKey(flag: string): string {
  const m = /^([A-Z_]+):\s*(?:line\s+(\d+)\b)?/.exec(flag);
  if (!m) throw new Error(`Unrecognized answer-key flag: ${flag}`);
  return m[2] ? `${m[1]}:line=${m[2]}` : m[1];
}

/** Flags compared by code + line only (not message text). */
export function validatedFlagKey(flag: Pick<Flag, "code" | "line">): string {
  return flag.line !== undefined ? `${flag.code}:line=${flag.line}` : flag.code;
}

export function compareValidated(answer: AnswerEntry, order: ValidatedOrder): PoComparison {
  const results: FieldResult[] = [];
  const enriched = new Set(FILLED_BY_ENRICHMENT[answer.file] ?? []);
  const f = order.fields;

  const check = (field: string, kind: Kind, expected: string | number | null, actual: string | number | null, note?: string) => {
    const pass = matches(kind, expected, actual);
    results.push(
      pass
        ? { field, status: "PASS", ...(note ? { note } : {}) }
        : { field, status: "FAIL", expected, got: actual, ...(note ? { note } : {}) },
    );
  };

  /** Fields not printed on the PDF must now come from the customer record. */
  const fromCrm = (field: "buyer_email" | "terms", kind: Kind, expected: string) => {
    const sourced = f[field];
    if (!enriched.has(field)) return check(field, kind, expected, sourced.value);
    if (sourced.source !== "crm") {
      results.push({ field, status: "FAIL", expected: `${expected} (source crm)`, got: `${sourced.value} (source ${sourced.source})` });
    } else {
      check(field, kind, expected, sourced.value, "filled from CRM");
    }
  };

  const customerId = order.customer.kind === "matched" ? order.customer.customer_id : null;
  check("customer_id", "exact", answer.customer_id, customerId);
  check("customer_name", "text", answer.customer_name, f.customer_name.value);
  check("buyer_name", "text", answer.buyer_name, f.buyer_name.value);
  fromCrm("buyer_email", "exact", answer.buyer_email);
  check("po_number", "exact", answer.po_number, f.po_number.value);
  check("po_date", "exact", answer.po_date, f.po_date.value);
  check("required_date_raw", "exact", answer.required_date_as_written, f.required_date_raw.value);
  check("required_date", "exact", expectedRequiredDate(answer), f.required_date.value);
  // The answer key's ship_to is the text as printed ("Same as billing"), so it
  // is compared with the raw ship-to, not the resolved address.
  check("ship_to (as printed)", "text", answer.ship_to, f.ship_to_raw.value);
  check("ship_via", "text", answer.ship_via, f.ship_via.value);
  fromCrm("terms", "text", answer.terms);
  check("subtotal", "money", answer.subtotal, order.totals.subtotal.value);
  results.push(
    order.totals.tax_rate !== null && Math.abs(order.totals.tax_rate - answer.tax_rate_for_order_ack) < 1e-9
      ? { field: "tax_rate_for_order_ack", status: "PASS" }
      : { field: "tax_rate_for_order_ack", status: "FAIL", expected: answer.tax_rate_for_order_ack, got: order.totals.tax_rate },
  );

  results.push(
    order.lines.length === answer.lines.length
      ? { field: "lines.count", status: "PASS" }
      : { field: "lines.count", status: "FAIL", expected: answer.lines.length, got: order.lines.length },
  );
  answer.lines.forEach((expected, i) => {
    const p = `lines[${i + 1}]`;
    const line = order.lines[i];
    if (!line) {
      results.push({ field: p, status: "FAIL", expected: `line ${expected.line}`, got: "missing" });
      return;
    }
    check(`${p}.line`, "number", expected.line, line.line);
    check(`${p}.customer_part_number`, "exact", expected.customer_part_number, line.customer_part_number);

    const keyListsPrintedNumberForUnknownPart =
      expected.list_price === null &&
      line.mapping === "unknown" &&
      line.our_part_number === null &&
      line.part_number_as_written === expected.our_part_number;
    if (keyListsPrintedNumberForUnknownPart) {
      results.push({
        field: `${p}.our_part_number`,
        status: "KEY_ISSUE",
        expected: expected.our_part_number,
        got: null,
        note: "the answer key lists the printed number as our_part_number for a part that is not in the item master; validation leaves it null and raises UNKNOWN_PART",
      });
    } else {
      check(`${p}.our_part_number`, "exact", expected.our_part_number, line.our_part_number);
    }

    check(`${p}.description`, "text", expected.description_on_po, line.description);
    check(`${p}.qty`, "number", expected.qty, line.qty);
    check(`${p}.uom`, "exact", expected.uom, line.uom);
    check(`${p}.unit_price`, "money", expected.unit_price_on_po, line.unit_price);
    check(`${p}.list_price`, "money", expected.list_price, line.list_price);
    check(`${p}.extended`, "money", expected.extended, line.extended.value);
  });

  // Flags: exact set of code + line, no extras allowed.
  const expectedFlags = new Set(answer.expected_flags.map(answerFlagKey));
  const gotFlags = new Set(order.flags.map(validatedFlagKey));
  const missing = [...expectedFlags].filter((k) => !gotFlags.has(k)).sort();
  const extra = [...gotFlags].filter((k) => !expectedFlags.has(k)).sort();
  if (missing.length === 0 && extra.length === 0) {
    results.push({ field: "expected_flags", status: "PASS", note: [...expectedFlags].sort().join(", ") || "none" });
  } else {
    results.push({
      field: "expected_flags",
      status: "FAIL",
      expected: [...expectedFlags].sort(),
      got: [...gotFlags].sort(),
      note: [missing.length ? `missing ${missing.join(", ")}` : "", extra.length ? `extra ${extra.join(", ")}` : ""].filter(Boolean).join("; "),
    });
  }

  return { file: answer.file, results };
}
