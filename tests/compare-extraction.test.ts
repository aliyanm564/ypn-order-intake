import { describe, expect, it } from "vitest";

import {
  type AnswerEntry,
  compareExtraction,
  expectedRequiredDate,
  moneyEqual,
  normalizeText,
  summarize,
} from "@/lib/eval/compare-extraction";
import type { PurchaseOrderExtraction } from "@/lib/extraction/schema";

const answer = (overrides: Partial<AnswerEntry> = {}): AnswerEntry => ({
  file: "PO_TEST.pdf",
  customer_id: "C-9999",
  customer_name: "Acme Widgets Ltd.",
  buyer_name: "Jo Buyer",
  buyer_email: "jo@acme.example",
  po_number: "PO-1",
  po_date: "2026-11-01",
  required_date_as_written: "2026-12-01",
  ship_to: "1 Main Street, Calgary, AB  T2T 2T2",
  ship_via: "Courier",
  terms: "Net 30",
  lines: [
    {
      line: 1,
      customer_part_number: null,
      our_part_number: "PF-AAA-0001",
      description_on_po: "Widget, large",
      qty: 2,
      uom: "EA",
      unit_price_on_po: 10.5,
      list_price: 10.5,
      extended: 21,
    },
  ],
  subtotal: 21,
  tax_rate_for_order_ack: 0.05,
  expected_flags: [],
  ...overrides,
});

const extraction = (overrides: Partial<PurchaseOrderExtraction> = {}): PurchaseOrderExtraction => ({
  document_type: "purchase_order",
  language: "en",
  customer_name: "Acme Widgets Ltd.",
  buyer_name: "Jo Buyer",
  buyer_email: "jo@acme.example",
  buyer_phone: null,
  bill_to_address: null,
  ship_to_address: "1 Main Street\nCalgary AB T2T 2T2",
  po_number: "PO-1",
  po_date: "2026-11-01",
  required_date_raw: "2026-12-01",
  required_date: "2026-12-01",
  ship_via: "Courier",
  terms: "Net 30",
  lines: [
    {
      line: 1,
      part_number_as_written: "PF-AAA-0001",
      description: "WIDGET LARGE",
      qty: 2,
      uom: "EA",
      unit_price: 10.5,
      extended: 21,
    },
  ],
  subtotal: 21,
  notes: null,
  confidence_notes: null,
  ...overrides,
});

const statusOf = (results: { field: string; status: string }[], field: string) =>
  results.find((r) => r.field === field)?.status;

describe("normalization", () => {
  it("ignores case, whitespace, line breaks and commas in free text", () => {
    expect(normalizeText("1 Main Street,\nCalgary, AB  T2T 2T2")).toBe(normalizeText("1 MAIN STREET CALGARY AB T2T 2T2"));
  });

  it("compares money within half a cent", () => {
    expect(moneyEqual(18.5, 18.504)).toBe(true);
    expect(moneyEqual(18.5, 18.506)).toBe(false);
    expect(moneyEqual(0.1 + 0.2, 0.3)).toBe(true);
  });
});

describe("expectedRequiredDate", () => {
  it("uses the raw date when it is already YYYY-MM-DD", () => {
    expect(expectedRequiredDate(answer())).toBe("2026-12-01");
  });

  it("uses the date from a DATE_UNCLEAR flag", () => {
    expect(
      expectedRequiredDate(
        answer({
          required_date_as_written: "ASAP - before Dec 15",
          expected_flags: ["DATE_UNCLEAR: required date 'ASAP - before Dec 15' parsed as 2026-12-15, confirm"],
        }),
      ),
    ).toBe("2026-12-15");
  });

  it("is null for vague text without a flag", () => {
    expect(expectedRequiredDate(answer({ required_date_as_written: "ASAP" }))).toBeNull();
  });
});

describe("compareExtraction", () => {
  it("passes a matching extraction, with loose text and exact codes", () => {
    const { results } = compareExtraction(answer(), extraction());
    expect(results.filter((r) => r.status === "FAIL")).toEqual([]);
    expect(statusOf(results, "ship_to_address")).toBe("PASS");
    expect(statusOf(results, "lines[1].description")).toBe("PASS");
  });

  it("fails codes and dates that differ only in case or format", () => {
    const { results } = compareExtraction(answer(), extraction({ po_number: "po-1", po_date: "2026-11-1" }));
    expect(results.find((r) => r.field === "po_number")).toMatchObject({
      status: "FAIL",
      expected: "PO-1",
      got: "po-1",
    });
    expect(statusOf(results, "po_date")).toBe("FAIL");
  });

  it("fails money off by more than half a cent and passes within it", () => {
    const line = extraction().lines[0];
    expect(
      statusOf(compareExtraction(answer(), extraction({ lines: [{ ...line, unit_price: 10.51 }] })).results, "lines[1].unit_price"),
    ).toBe("FAIL");
    expect(statusOf(compareExtraction(answer(), extraction({ subtotal: 21.004 })).results, "subtotal")).toBe("PASS");
  });

  it("expects the customer's own part number when there is one, and skips the mapping", () => {
    const a = answer();
    a.lines[0] = { ...a.lines[0], customer_part_number: "CUST-77" };
    const ok = compareExtraction(a, extraction({ lines: [{ ...extraction().lines[0], part_number_as_written: "CUST-77" }] }));
    expect(statusOf(ok.results, "lines[1].part_number_as_written")).toBe("PASS");
    expect(statusOf(ok.results, "lines[1].our_part_number")).toBe("SKIPPED");
    const bad = compareExtraction(a, extraction());
    expect(statusOf(bad.results, "lines[1].part_number_as_written")).toBe("FAIL");
  });

  it("reports missing and extra lines", () => {
    const { results } = compareExtraction(answer(), extraction({ lines: [] }));
    expect(statusOf(results, "lines.count")).toBe("FAIL");
    expect(statusOf(results, "lines[1]")).toBe("FAIL");
  });

  it("expects null for fields filled by enrichment (PO 3 buyer_email and terms)", () => {
    const a = answer({ file: "PO_03_Coastline_CMF-3391.pdf" });
    const ok = compareExtraction(a, extraction({ buyer_email: null, terms: null }));
    expect(ok.results.find((r) => r.field === "buyer_email")).toMatchObject({
      status: "PASS",
      note: "expected null; filled by enrichment later",
    });
    const guessed = compareExtraction(a, extraction());
    expect(statusOf(guessed.results, "buyer_email")).toBe("FAIL");
    expect(statusOf(guessed.results, "terms")).toBe("FAIL");
  });

  it("skips later-phase fields instead of failing them", () => {
    const { results } = compareExtraction(answer(), extraction());
    for (const field of ["customer_id", "tax_rate_for_order_ack", "expected_flags", "lines[1].list_price"]) {
      expect(statusOf(results, field)).toBe("SKIPPED");
    }
    expect(summarize([{ file: "x", results }]).FAIL).toBe(0);
  });
});
