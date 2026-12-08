/**
 * Review-screen logic (pure, no network): overrides in validateOrder,
 * approvalBlockers, and the save / re-check / reject planners behind the
 * PATCH, GET and reject routes.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type { PurchaseOrderExtraction } from "@/lib/extraction/schema";
import { planReject, planRevalidate, planSave, type ReviewDocument } from "@/lib/review/save";
import {
  ackKey,
  approvalBlockers,
  canApprove,
  flagKey,
  type RefData,
  type ReviewCurrent,
  validateOrder,
} from "@/lib/validation";

import { loadCsvRefData } from "../scripts/lib/csv-ref-data";

const fixture = (name: string) =>
  (JSON.parse(readFileSync(`tests/fixtures/extractions/${name}.json`, "utf8")) as { data: PurchaseOrderExtraction }).data;
const PO1 = fixture("PO_01_Bowridge_BES-PO-24187");
const PO3 = fixture("PO_03_Coastline_CMF-3391");
const PO4 = fixture("PO_04_GSLI_BC-2026-0917");
const PO5 = fixture("PO_05_Kestrel_KAS-00412");

const DOC = "22222222-2222-4222-8222-222222222222";
const refData: RefData = { ...loadCsvRefData(), existingOrders: [] };
const run = (extracted: PurchaseOrderExtraction, current: ReviewCurrent = extracted, ref: RefData = refData) =>
  validateOrder({ extracted, current, refData: ref, documentId: DOC });
const codes = (v: ReturnType<typeof run>) => v.flags.map(flagKey);

const withPrice = (po: PurchaseOrderExtraction, line: number, unit_price: number): ReviewCurrent => ({
  ...po,
  lines: po.lines.map((l) => (l.line === line ? { ...l, unit_price } : l)),
});

// ---------------------------------------------------------------------------

describe("part swap (PO 4 line 3)", () => {
  it("swapping to the suggested part clears UNKNOWN_PART and shows a PRICE_MISMATCH to acknowledge", () => {
    expect(codes(run(PO4))).toEqual(["UNKNOWN_PART:line=3"]);
    const swapped: ReviewCurrent = { ...PO4, lines: PO4.lines.map((l) => (l.line === 3 ? { ...l, part_override: "PF-CVR-2200" } : l)) };
    const v = run(PO4, swapped);
    expect(codes(v)).toEqual(["PRICE_MISMATCH:line=3"]);
    const line3 = v.lines.find((l) => l.line === 3)!;
    expect(line3).toMatchObject({ part_number_as_written: "PF-CVR-2400", our_part_number: "PF-CVR-2200", mapping: "override", source: "operator" });
    expect(v.totals.subtotal).toEqual({ value: 5206.4, source: "computed" });
  });

  it("removing the line instead clears every flag and recalculates the subtotal", () => {
    const v = run(PO4, { ...PO4, lines: PO4.lines.filter((l) => l.line !== 3) });
    expect(v.flags).toEqual([]);
    expect(v.totals.subtotal).toEqual({ value: 4498.4, source: "computed" });
  });

  it("an override that is not a known part is still UNKNOWN_PART", () => {
    const v = run(PO4, { ...PO4, lines: PO4.lines.map((l) => (l.line === 3 ? { ...l, part_override: "pf-nope" } : l)) });
    expect(codes(v)).toEqual(["UNKNOWN_PART:line=3"]);
    expect(approvalBlockers(v, [])).toEqual(["Line 3: unknown part PF-NOPE"]);
  });

  it("an empty override is ignored", () => {
    const v = run(PO4, { ...PO4, lines: PO4.lines.map((l) => ({ ...l, part_override: " " })) });
    expect(v.edited).toBe(false);
    expect(codes(v)).toEqual(["UNKNOWN_PART:line=3"]);
  });
});

describe("tax province override", () => {
  const noAddress: PurchaseOrderExtraction = { ...PO5, bill_to_address: null, ship_to_address: "Site TBD" };

  it("tax is null without a parseable province, and approval is blocked", () => {
    const v = run(noAddress);
    expect(v.totals).toMatchObject({ tax: null, tax_rate: null, total: null, tax_province: null });
    expect(canApprove(v, v.flags.map(ackKey))).toBe(false);
    expect(approvalBlockers(v, v.flags.map(ackKey))).toEqual(["Choose a province for tax"]);
  });

  it("the operator's province is used when none can be parsed", () => {
    const v = run(noAddress, { ...noAddress, tax_province: "sk" });
    expect(v.totals).toMatchObject({ tax_province: "SK", tax_rate: 0.11, tax_label: "GST 5% + PST 6%", tax: 442.09, total: 4461.09 });
    expect(v.customer.kind === "new" && v.customer.proposed.province).toBe("SK");
    expect(canApprove(v, v.flags.map(ackKey))).toBe(true);
  });

  it("is ignored when the address has a province, or when it isn't a province", () => {
    expect(run(PO5, { ...PO5, tax_province: "ON" }).totals.tax_province).toBe("SK");
    expect(run(noAddress, { ...noAddress, tax_province: "XX" }).totals.tax).toBeNull();
  });

  it("matched customers keep the rate on their record", () => {
    expect(run(PO1, { ...PO1, tax_province: "ON" }).totals).toMatchObject({ tax_rate: 0.05, tax_label: "GST 5%" });
  });
});

describe("customer override", () => {
  it("picks an existing customer by id (no NEW_CUSTOMER, CRM enrichment and tax from that record)", () => {
    const v = run(PO5, { ...PO5, customer_override: { kind: "existing", customer_id: "C-1001" } });
    expect(v.customer).toMatchObject({ kind: "matched", customer_id: "C-1001", matched_by: "operator" });
    expect(codes(v)).toEqual([]);
    expect(v.totals).toMatchObject({ tax_rate: 0.05, tax_label: "GST 5%" });
  });

  it("an unknown customer id falls back to automatic matching", () => {
    const v = run(PO1, { ...PO1, customer_override: { kind: "existing", customer_id: "C-9999" } });
    expect(v.customer).toMatchObject({ kind: "matched", customer_id: "C-1001", matched_by: "email_domain" });
  });

  it("forces a new customer", () => {
    const v = run(PO1, { ...PO1, customer_override: { kind: "new" } });
    expect(v.customer.kind).toBe("new");
    expect(codes(v)).toEqual(["NEW_CUSTOMER"]);
    expect(v.customer.kind === "new" && v.customer.proposed).toMatchObject({
      name: "Bowridge Energy Services Inc.",
      province: "AB",
      tax_label: "GST 5%",
      folder: "/Customers/Bowridge Energy Services",
    });
  });

  it("new-customer edits change the proposed record; a renamed customer needs a fresh acknowledgement", () => {
    const before = run(PO5);
    const oldAck = ackKey(before.flags[0]);
    const v = run(PO5, { ...PO5, new_customer: { name: "Kestrel Agri Ltd.", province: "mb", buyer_phone: "" } });
    expect(v.customer.kind === "new" && v.customer.proposed).toMatchObject({
      name: "Kestrel Agri Ltd.",
      province: "MB",
      buyer_phone: null,
      tax_label: "GST 5% + RST 7%",
      folder: "/Customers/Kestrel Agri",
    });
    // Order tax still follows the ship-to province (SK), not the customer record.
    expect(v.totals.tax_label).toBe("GST 5% + PST 6%");
    expect(v.flags[0].details.customer_name).toBe("Kestrel Agri Ltd.");
    expect(canApprove(v, [oldAck])).toBe(false);
    expect(canApprove(v, [ackKey(v.flags[0])])).toBe(true);
  });
});

describe("approvalBlockers", () => {
  it("lists blocking flags, gaps and acknowledgements in plain words", () => {
    expect(approvalBlockers(run(PO4), [])).toEqual(["Line 3: unknown part PF-CVR-2400"]);
    expect(approvalBlockers(run(PO3), [])).toEqual(["Acknowledge: price on line 1", "Acknowledge: required date"]);
    expect(approvalBlockers(run(PO5), [])).toEqual(["Acknowledge: new customer Kestrel Agri Solutions Corp."]);
  });

  it("is empty once everything is acknowledged", () => {
    const v = run(PO3);
    expect(approvalBlockers(v, v.flags.map(ackKey))).toEqual([]);
    expect(approvalBlockers(run(PO1), [])).toEqual([]);
  });

  it("names a duplicate PO and says to reject", () => {
    const ref = {
      ...refData,
      existingOrders: [{ intake_document_id: "other", customer_id: "C-1001", customer_name: null, po_number: "BES-PO-24187", status: "approved" }],
    };
    expect(approvalBlockers(run(PO1, PO1, ref), [])).toEqual(["Duplicate PO BES-PO-24187: reject this document"]);
  });

  it("blocks an order with no lines", () => {
    expect(approvalBlockers(run(PO1, { ...PO1, lines: [] }), [])).toEqual(["The order has no lines"]);
  });

  it("blocks when the subtotal can't be calculated", () => {
    const v = run(PO1, { ...PO1, lines: PO1.lines.map((l) => (l.line === 1 ? { ...l, qty: null } : l)) });
    expect(approvalBlockers(v, [])).toEqual(["Subtotal can't be calculated: check line quantities and prices"]);
  });
});

// ---------------------------------------------------------------------------

function doc(overrides: Partial<ReviewDocument> = {}): ReviewDocument {
  const v = run(PO3);
  return {
    id: DOC,
    status: "needs_review",
    extracted_json: PO3,
    current_json: null,
    acknowledged_flags: [],
    email_draft: null,
    flags: v.flags,
    ...overrides,
  };
}
const body = (current: ReviewCurrent, acknowledgedKeys: string[] = [], emailDraft: { subject: string; body: string } | null = null) => ({
  current,
  acknowledgedKeys,
  emailDraft,
});
const priceAck = ackKey(run(PO3).flags.find((f) => f.code === "PRICE_MISMATCH")!);
const dateAck = ackKey(run(PO3).flags.find((f) => f.code === "DATE_UNCLEAR")!);

describe("planSave (PATCH)", () => {
  it("only saves documents that need review", () => {
    for (const status of ["received", "extracting", "approved", "rejected", "error"]) {
      expect(planSave(doc({ status }), body(PO3), refData)).toEqual({ kind: "conflict", status });
    }
  });

  it("rejects a malformed body", () => {
    expect(planSave(doc(), null, refData).kind).toBe("invalid");
    expect(planSave(doc(), { ...body(PO3), validated: { flags: [] } }, refData).kind).toBe("invalid");
    expect(planSave(doc(), body({ ...PO3, po_date: "2026-02-30" }), refData).kind).toBe("invalid");
  });

  it("re-validates on the server instead of trusting the client", () => {
    // The client doesn't know another copy of this PO was approved meanwhile.
    const ref = {
      ...refData,
      existingOrders: [{ intake_document_id: "other", customer_id: "C-1003", customer_name: null, po_number: "CMF-3391", status: "approved" }],
    };
    const plan = planSave(doc(), body({ ...PO3, document_type: "other" }, ["DUPLICATE_PO", "made-up-key"]), ref);
    if (plan.kind !== "ok") throw new Error(plan.kind);
    expect(plan.validated.flags.map(flagKey)).toContain("DUPLICATE_PO");
    expect(plan.patch.flags).toEqual(plan.validated.flags);
    // Blocking flags can't be acknowledged; unknown keys are dropped.
    expect(plan.patch.acknowledged_flags).toEqual([]);
    // document_type is not editable: it stays the AI's value, so nothing changed.
    expect(plan.patch.current_json).toBeNull();
    expect(plan.activities).toEqual([]);
  });

  it("drops an acknowledgement that went stale and logs it (PO 3 price edit)", () => {
    const plan = planSave(doc({ acknowledged_flags: [priceAck, dateAck] }), body(withPrice(PO3, 1, 300), [priceAck, dateAck]), refData);
    if (plan.kind !== "ok") throw new Error(plan.kind);
    expect(plan.patch.acknowledged_flags).toEqual([dateAck]);
    expect(plan.activities.map((a) => a.action)).toEqual(["fields_edited", "flag_unacknowledged"]);
    expect(plan.activities[0].details).toEqual({ changes: [{ field: "lines[line=1].unit_price", before: 298, after: 300 }] });
    expect(plan.activities[1].details).toMatchObject({ flag: "PRICE_MISMATCH:line=1", reason: "stale" });
  });

  it("writes one fields_edited entry per save, however many fields changed", () => {
    const current = { ...withPrice(PO3, 1, 318), notes: "Call before delivery", ship_via: "Courier" };
    const plan = planSave(doc(), body(current), refData);
    if (plan.kind !== "ok") throw new Error(plan.kind);
    expect(plan.activities.filter((a) => a.action === "fields_edited")).toHaveLength(1);
    expect((plan.activities[0].details.changes as unknown[]).length).toBe(3);
    expect(plan.patch.current_json).toMatchObject({ notes: "Call before delivery", ship_via: "Courier" });
    // Price now matches the list: the mismatch is gone.
    expect(plan.validated.flags.map(flagKey)).toEqual(["DATE_UNCLEAR"]);
  });

  it("diffs against the previously saved version, not the extraction", () => {
    const saved = withPrice(PO3, 1, 300);
    const plan = planSave(doc({ current_json: saved }), body(withPrice(PO3, 1, 305)), refData);
    if (plan.kind !== "ok") throw new Error(plan.kind);
    expect(plan.activities[0].details).toEqual({ changes: [{ field: "lines[line=1].unit_price", before: 300, after: 305 }] });
  });

  it("writes no activity when nothing changed", () => {
    const plan = planSave(doc({ acknowledged_flags: [dateAck] }), body(PO3, [dateAck]), refData);
    if (plan.kind !== "ok") throw new Error(plan.kind);
    expect(plan.activities).toEqual([]);
    expect(plan.patch.current_json).toBeNull();
  });

  it("logs acknowledgements, un-acknowledgements and email edits separately", () => {
    const draft = { subject: "Order confirmation - PO CMF-3391", body: "Hi Marcus" };
    const plan = planSave(doc({ acknowledged_flags: [dateAck] }), body(PO3, [priceAck], draft), refData);
    if (plan.kind !== "ok") throw new Error(plan.kind);
    expect(plan.activities.map((a) => a.action)).toEqual(["flag_acknowledged", "flag_unacknowledged", "email_edited"]);
    expect(plan.activities[0].details).toMatchObject({ flag: "PRICE_MISMATCH:line=1", key: priceAck });
    expect(plan.activities[1].details).toMatchObject({ flag: "DATE_UNCLEAR", reason: "operator" });
    expect(plan.activities[2].details).toEqual({ before: null, after: draft });
    expect(plan.patch.email_draft).toEqual(draft);
  });

  it("saves the matched customer id and PO number", () => {
    const plan = planSave(doc(), body({ ...PO3, po_number: "CMF-3391-A" }), refData);
    if (plan.kind !== "ok") throw new Error(plan.kind);
    expect(plan.patch).toMatchObject({ customer_id: "C-1003", po_number: "CMF-3391-A" });
  });
});

describe("planRevalidate (page open)", () => {
  it("returns a patch only when the flags changed", () => {
    expect(planRevalidate(doc(), refData)?.kind).toBe("unchanged");

    const ref = {
      ...refData,
      existingOrders: [{ intake_document_id: "other", customer_id: "C-1003", customer_name: null, po_number: "CMF-3391", status: "needs_review" }],
    };
    const plan = planRevalidate(doc({ acknowledged_flags: [priceAck] }), ref);
    if (plan?.kind !== "changed") throw new Error(String(plan?.kind));
    expect(plan.patch.flags.map(flagKey)).toContain("DUPLICATE_PO");
    expect(plan.patch.acknowledged_flags).toEqual([priceAck]);
    expect(plan.activity.action).toBe("flags_revalidated");
  });

  it("skips documents that aren't waiting for review", () => {
    expect(planRevalidate(doc({ status: "approved" }), refData)).toBeNull();
    expect(planRevalidate(doc({ extracted_json: null }), refData)).toBeNull();
  });
});

describe("planReject", () => {
  it("needs a reason", () => {
    expect(planReject("needs_review", {}).kind).toBe("invalid");
    expect(planReject("needs_review", { reason: "   " }).kind).toBe("invalid");
    expect(planReject("needs_review", { reason: 42 }).kind).toBe("invalid");
    expect(planReject("needs_review", { reason: "x".repeat(1001) }).kind).toBe("invalid");
    expect(planReject("needs_review", { reason: "  Duplicate  " })).toEqual({ kind: "ok", reason: "Duplicate" });
  });

  it("is allowed from needs_review or error only", () => {
    expect(planReject("error", { reason: "Not a PO" }).kind).toBe("ok");
    for (const status of ["received", "extracting", "approved", "rejected"]) {
      expect(planReject(status, { reason: "x" })).toEqual({ kind: "conflict", status });
    }
  });
});

describe("approvalBlockers: values approval can't do without", () => {
  it("needs a PO number, a buyer email and a new customer's name", () => {
    const v = run(PO5, { ...PO5, po_number: " ", buyer_email: null, new_customer: { name: "" } });
    expect(approvalBlockers(v, v.flags.map(ackKey))).toEqual([
      "Enter the PO number",
      "Enter the new customer's name",
      "Add a buyer email for the confirmation",
    ]);
  });
});
