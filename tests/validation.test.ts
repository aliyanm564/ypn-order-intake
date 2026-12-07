import { describe, expect, it } from "vitest";

import { ackKey, canApprove, diffFields, flagKey, parseSingleDate, staleAcknowledgements, type PurchaseOrderExtraction, type RefData, validateOrder } from "@/lib/validation";
import { normalizeCompanyName, parseCanadianAddress } from "@/lib/validation/text";

import { loadCsvRefData } from "../scripts/lib/csv-ref-data";

const ref: RefData = { ...loadCsvRefData(), existingOrders: [] };

/** A PO built by hand from what is printed on the samples. */
function po(overrides: Partial<PurchaseOrderExtraction> = {}): PurchaseOrderExtraction {
  return {
    document_type: "purchase_order",
    language: "en",
    customer_name: "Bowridge Energy Services Inc.",
    buyer_name: "Dana Kowalski",
    buyer_email: "dana.kowalski@bowridge.example",
    buyer_phone: "403-555-0172",
    bill_to_address: "1820 Centre Avenue NE, Calgary, AB T2E 0A7",
    ship_to_address: "Bowridge Yard 3, 9205 48 Street SE, Calgary, AB T2C 2R1",
    po_number: "BES-PO-24187",
    po_date: "2026-11-24",
    required_date_raw: "2026-12-12",
    required_date: "2026-12-12",
    ship_via: "Customer pickup",
    terms: "Net 30",
    lines: [
      { line: 1, part_number_as_written: "PF-BRK-2040", description: "Steel mounting bracket", qty: 120, uom: "EA", unit_price: 18.5, extended: 2220 },
      { line: 2, part_number_as_written: "PF-PLT-1010", description: "Base plate", qty: 24, uom: "EA", unit_price: 64, extended: 1536 },
    ],
    subtotal: 3756,
    notes: null,
    confidence_notes: null,
    ...overrides,
  };
}

const PO3 = po({
  customer_name: "Coastline Marine Fabricators Ltd.",
  buyer_name: "Marcus Leblanc",
  buyer_email: null,
  buyer_phone: "604-555-0163",
  bill_to_address: "7350 River Road, Delta, BC V4G 1B9",
  ship_to_address: "Same as billing",
  po_number: "CMF-3391",
  po_date: "2026-11-26",
  required_date_raw: "ASAP - before Dec 15",
  required_date: "2026-12-15",
  ship_via: "Best way",
  terms: null,
  lines: [
    { line: 1, part_number_as_written: "PF-GRT-0450", description: "grating panels 3x10 galv", qty: 8, uom: "EA", unit_price: 298, extended: 2384 },
    { line: 2, part_number_as_written: "PF-RLG-0350", description: "handrail 10ft 2 rail", qty: 6, uom: "EA", unit_price: 245, extended: 1470 },
    { line: 3, part_number_as_written: "PF-STR-0750", description: "stair stringers 7 riser", qty: 2, uom: "EA", unit_price: 412.5, extended: 825 },
  ],
  subtotal: 4679,
});

const PO4 = po({
  language: "fr",
  customer_name: "Groupe Saint-Laurent Industriel inc.",
  buyer_name: "Sophie Tremblay",
  buyer_email: "s.tremblay@gsli.example",
  buyer_phone: "450-555-0137",
  bill_to_address: "3100 boulevard Industriel, Laval, QC H7L 4R9",
  ship_to_address: "Entrepot GSLI, 1450 rue Bergar, Laval, QC H7L 4Z7",
  po_number: "BC-2026-0917",
  po_date: "2026-11-27",
  required_date_raw: "2027-01-15",
  required_date: "2027-01-15",
  ship_via: "Transport Groupe Robert",
  terms: "Net 30",
  lines: [
    { line: 1, part_number_as_written: "PF-ENC-0800", description: "Boitier NEMA 4X", qty: 4, uom: "EA", unit_price: 689, extended: 2756 },
    { line: 2, part_number_as_written: "PF-CVR-2200", description: "Panneau 24 x 48 po", qty: 18, uom: "EA", unit_price: 96.8, extended: 1742.4 },
    { line: 3, part_number_as_written: "PF-CVR-2400", description: "Panneau 24 x 60 po", qty: 6, uom: "EA", unit_price: 118, extended: 708 },
  ],
  subtotal: 5206.4,
});

const PO5 = po({
  customer_name: "Kestrel Agri Solutions Corp.",
  buyer_name: "Owen Fairbanks",
  buyer_email: "owen@kestrelagri.example",
  buyer_phone: "306-555-0184",
  bill_to_address: "3315 Millar Avenue, Saskatoon, SK S7P 0B2",
  ship_to_address: "Kestrel Agri Solutions, 3315 Millar Avenue, Saskatoon, SK S7P 0B2",
  po_number: "KAS-00412",
  terms: "Prepaid / credit card",
  lines: [
    { line: 1, part_number_as_written: "PF-TNK-5000", description: "Tank saddle", qty: 3, uom: "PR", unit_price: 1265, extended: 3795 },
    { line: 2, part_number_as_written: "PF-SHM-0100", description: "SS shim pack", qty: 10, uom: "PK", unit_price: 22.4, extended: 224 },
  ],
  subtotal: 4019,
});

const run = (extracted: PurchaseOrderExtraction, opts: { current?: PurchaseOrderExtraction; refData?: RefData; documentId?: string } = {}) =>
  validateOrder({ extracted, current: opts.current ?? extracted, refData: opts.refData ?? ref, documentId: opts.documentId ?? "doc-1" });

const codes = (order: ReturnType<typeof run>) => order.flags.map(flagKey).sort();

describe("customer match and enrichment", () => {
  it("matches PO 3 by name when there is no email, and fills buyer email and terms from CRM", () => {
    const order = run(PO3);
    expect(order.customer).toMatchObject({ kind: "matched", customer_id: "C-1003", matched_by: "name" });
    expect(order.fields.buyer_email).toEqual({ value: "purchasing@coastlinemarine.example", source: "crm" });
    expect(order.fields.terms).toEqual({ value: "Net 30", source: "crm" });
    expect(order.fields.buyer_name).toEqual({ value: "Marcus Leblanc", source: "pdf" });
  });

  it("never overwrites a value from the PDF with the CRM value", () => {
    const order = run(po({ buyer_name: "Someone Else", terms: "Net 10" }));
    expect(order.fields.buyer_name).toEqual({ value: "Someone Else", source: "pdf" });
    expect(order.fields.terms).toEqual({ value: "Net 10", source: "pdf" });
  });

  it('resolves "Same as billing" to the bill-to address and keeps the raw text', () => {
    const order = run(PO3);
    expect(order.fields.ship_to_address).toEqual({ value: "7350 River Road, Delta, BC V4G 1B9", source: "computed" });
    expect(order.fields.ship_to_raw).toEqual({ value: "Same as billing", source: "pdf" });
    expect(run(po({ ship_to_address: "Même que facturation" })).fields.ship_to_address.value).toBe(
      "1820 Centre Avenue NE, Calgary, AB T2E 0A7",
    );
  });

  it('normalizes "inc." for GSLI and matches by name when the email domain is unknown', () => {
    expect(normalizeCompanyName("Groupe Saint-Laurent Industriel inc.")).toBe("groupe saint laurent industriel");
    expect(normalizeCompanyName("GROUPE SAINT LAURENT INDUSTRIEL")).toBe("groupe saint laurent industriel");
    expect(normalizeCompanyName("Exemple Ltée")).toBe("exemple");
    const order = run({ ...PO4, customer_name: "GROUPE SAINT-LAURENT INDUSTRIEL INC", buyer_email: "achats@autre.example" });
    expect(order.customer).toMatchObject({ kind: "matched", customer_id: "C-1004", matched_by: "name" });
  });

  it("matches by email domain first and ignores prairieforge.example", () => {
    expect(run(PO4).customer).toMatchObject({ customer_id: "C-1004", matched_by: "email_domain" });
    const ours = run(po({ customer_name: "Nobody Ltd.", buyer_email: "orders@prairieforge.example" }));
    expect(ours.customer.kind).toBe("new");
  });

  it("proposes a new customer record with NEW_CUSTOMER (PO 5)", () => {
    const order = run(PO5);
    expect(codes(order)).toEqual(["NEW_CUSTOMER"]);
    expect(order.customer).toEqual({
      kind: "new",
      proposed: {
        customer_id: null,
        name: "Kestrel Agri Solutions Corp.",
        address: "3315 Millar Avenue, Saskatoon, SK S7P 0B2",
        city: "Saskatoon",
        province: "SK",
        buyer_name: "Owen Fairbanks",
        buyer_email: "owen@kestrelagri.example",
        buyer_phone: "306-555-0184",
        payment_terms: "Prepaid / credit card",
        tax_rate: 0.11,
        tax_label: "GST 5% + PST 6%",
        folder: "/Customers/Kestrel Agri Solutions",
      },
    });
  });
});

describe("part mapping", () => {
  const lakeshoreLine = { line: 1, part_number_as_written: "LPE-44817", description: "FLANGE", qty: 16, uom: "EA", unit_price: 142.75, extended: 2284 };

  it("uses the cross-reference for the matched customer", () => {
    const order = run(
      po({ customer_name: "Lakeshore Process Equipment Ltd.", buyer_email: "praman@lakeshorepe.example", lines: [lakeshoreLine], subtotal: 2284 }),
    );
    expect(order.lines[0]).toMatchObject({
      mapping: "xref",
      customer_part_number: "LPE-44817",
      our_part_number: "PF-FLG-0612",
      list_price: 142.75,
    });
    expect(order.flags).toEqual([]);
  });

  it("does not use another customer's cross-reference", () => {
    const order = run(po({ lines: [lakeshoreLine], subtotal: 2284 }));
    expect(order.lines[0]).toMatchObject({ mapping: "unknown", our_part_number: null });
    expect(codes(order)).toEqual(["UNKNOWN_PART:line=1"]);
  });

  it("flags an unknown part and suggests the closest part number (PO 4)", () => {
    const order = run(PO4);
    expect(codes(order)).toEqual(["UNKNOWN_PART:line=3"]);
    expect(order.lines[2]).toMatchObject({ mapping: "unknown", suggestion: "PF-CVR-2200", list_price: null });
    expect(order.flags[0]).toMatchObject({
      severity: "blocking",
      message: "line 3 PF-CVR-2400 not found in item master (closest: PF-CVR-2200)",
    });
  });
});

describe("price check", () => {
  const priced = (unit: number) =>
    po({ lines: [{ line: 1, part_number_as_written: "PF-GRT-0450", description: "grating", qty: 1, uom: "EA", unit_price: unit, extended: unit }], subtotal: unit });

  it("does not flag 0.5% or less (list $318.00)", () => {
    expect(codes(run(priced(316.42)))).toEqual([]); // 0.497% under
    expect(codes(run(priced(319.59)))).toEqual([]); // exactly 0.5% over
  });

  it("flags more than 0.5%", () => {
    expect(codes(run(priced(316.4)))).toEqual(["PRICE_MISMATCH:line=1"]); // 0.503% under
    expect(codes(run(priced(319.6)))).toEqual(["PRICE_MISMATCH:line=1"]); // 0.503% over
  });

  it("flags PO 3 line 1 like the answer key", () => {
    const order = run(PO3);
    expect(codes(order)).toEqual(["DATE_UNCLEAR", "PRICE_MISMATCH:line=1"]);
    expect(order.flags.find((f) => f.code === "PRICE_MISMATCH")?.message).toBe("line 1 PF-GRT-0450 PO $298.00 vs list $318.00");
  });
});

describe("math check", () => {
  const wrongLine = po({
    lines: [
      { line: 1, part_number_as_written: "PF-BRK-2040", description: "bracket", qty: 120, uom: "EA", unit_price: 18.5, extended: 2200 },
      { line: 2, part_number_as_written: "PF-PLT-1010", description: "plate", qty: 24, uom: "EA", unit_price: 64, extended: 1536 },
    ],
    subtotal: 3736,
  });

  it("flags a line whose qty x price does not equal the extended amount", () => {
    expect(codes(run(wrongLine))).toEqual(["MATH_ERROR:line=1"]);
  });

  it("flags lines that don't add up to the subtotal, within $0.01", () => {
    expect(codes(run(po({ subtotal: 3756.02 })))).toEqual(["MATH_ERROR:subtotal"]);
    expect(codes(run(po({ subtotal: 3756.01 })))).toEqual([]);
  });

  it("recalculates instead of flagging once the operator edits the line", () => {
    const current = { ...wrongLine, lines: [{ ...wrongLine.lines[0], qty: 121 }, wrongLine.lines[1]] };
    const order = run(wrongLine, { current });
    expect(codes(order)).toEqual([]);
    expect(order.lines[0].extended).toEqual({ value: 2238.5, source: "computed" });
    expect(order.totals.subtotal).toEqual({ value: 3774.5, source: "computed" });
  });
});

describe("date check", () => {
  it("does not flag a single clear date", () => {
    expect(codes(run(po({ required_date_raw: "2026-12-12", required_date: "2026-12-12" })))).toEqual([]);
    expect(codes(run(po({ required_date_raw: "Dec 12, 2026", required_date: "2026-12-12" })))).toEqual([]);
    expect(codes(run(po({ required_date_raw: "12 décembre 2026", required_date: "2026-12-12" })))).toEqual([]);
  });

  it("flags vague, missing and mismatched dates", () => {
    expect(codes(run(po({ required_date_raw: "ASAP - before Dec 15", required_date: "2026-12-15" })))).toEqual(["DATE_UNCLEAR"]);
    expect(codes(run(po({ required_date_raw: "ASAP", required_date: null })))).toEqual(["DATE_UNCLEAR"]);
    expect(codes(run(po({ required_date_raw: null, required_date: null })))).toEqual(["DATE_UNCLEAR"]);
    expect(codes(run(po({ required_date_raw: "2026-12-12", required_date: "2026-12-13" })))).toEqual(["DATE_UNCLEAR"]);
  });

  it("matches the answer key's DATE_UNCLEAR message for PO 3", () => {
    expect(run(PO3).flags.find((f) => f.code === "DATE_UNCLEAR")?.message).toBe(
      "required date 'ASAP - before Dec 15' parsed as 2026-12-15, confirm with buyer",
    );
  });

  it("parses only unambiguous single dates", () => {
    expect(parseSingleDate("Dec 12, 2026")).toBe("2026-12-12");
    expect(parseSingleDate("15/01/2027")).toBe("2027-01-15");
    expect(parseSingleDate("03/04/2027")).toBeNull();
    expect(parseSingleDate("Dec 15")).toBeNull();
    expect(parseSingleDate("2026-02-30")).toBeNull();
  });
});

describe("duplicate check", () => {
  const withExisting = (status: string, id = "doc-0", customer_id: string | null = "C-1001", customer_name: string | null = null): RefData => ({
    ...ref,
    existingOrders: [{ intake_document_id: id, customer_id, customer_name, po_number: "BES-PO-24187", status }],
  });

  it("flags a PO that is already approved", () => {
    const order = run(po(), { refData: withExisting("approved") });
    expect(codes(order)).toEqual(["DUPLICATE_PO"]);
    expect(order.flags[0].severity).toBe("blocking");
  });

  it("flags a PO pending on another document", () => {
    expect(codes(run(po(), { refData: withExisting("needs_review") }))).toEqual(["DUPLICATE_PO"]);
    expect(codes(run(po(), { refData: withExisting("received") }))).toEqual(["DUPLICATE_PO"]);
  });

  it("does not match the document itself, rejected documents, or other customers", () => {
    expect(codes(run(po(), { refData: withExisting("needs_review", "doc-1") }))).toEqual([]);
    expect(codes(run(po(), { refData: withExisting("rejected") }))).toEqual([]);
    expect(codes(run(po(), { refData: withExisting("approved", "doc-0", "C-1002") }))).toEqual([]);
  });

  it("matches a new customer on normalized name + PO number", () => {
    const refData: RefData = {
      ...ref,
      existingOrders: [{ intake_document_id: "doc-0", customer_id: null, customer_name: "KESTREL AGRI SOLUTIONS", po_number: "KAS-00412", status: "needs_review" }],
    };
    expect(codes(run(PO5, { refData }))).toEqual(["DUPLICATE_PO", "NEW_CUSTOMER"]);
  });
});

describe("tax", () => {
  it("uses the matched customer's rate and label", () => {
    const order = run(PO4);
    expect(order.totals).toMatchObject({ tax_rate: 0.14975, tax_label: "GST 5% + QST 9.975%" });
  });

  it("uses the ship-to province for a new customer: SK = 11% GST 5% + PST 6%", () => {
    const order = run(PO5);
    expect(order.totals).toEqual({
      subtotal: { value: 4019, source: "pdf" },
      tax_rate: 0.11,
      tax_label: "GST 5% + PST 6%",
      tax_province: "SK",
      tax: 442.09,
      total: 4461.09,
    });
  });

  it("NS gives 14%, and ship-to wins over bill-to", () => {
    const order = run({ ...PO5, ship_to_address: "Kestrel East, 10 Water Street, Halifax, NS B3H 1A1" });
    expect(order.totals).toMatchObject({ tax_rate: 0.14, tax_label: "HST 14%", tax_province: "NS" });
  });

  it("rounds tax half-up to the cent", () => {
    // 0.50 x 5% = 0.025 -> 0.03
    const tiny = po({
      lines: [{ line: 1, part_number_as_written: "PF-CLP-0025", description: "clamp", qty: 1, uom: "EA", unit_price: 0.5, extended: 0.5 }],
      subtotal: 0.5,
    });
    const refData: RefData = { ...ref, parts: ref.parts.map((p) => (p.part_number === "PF-CLP-0025" ? { ...p, list_price_cad: 0.5 } : p)) };
    expect(run(tiny, { refData }).totals).toMatchObject({ tax: 0.03, total: 0.53 });
  });

  it("parses province, city and postal code from an address", () => {
    expect(parseCanadianAddress("3315 Millar Avenue, Saskatoon, SK S7P 0B2")).toEqual({
      address: "3315 Millar Avenue, Saskatoon, SK S7P 0B2",
      city: "Saskatoon",
      province: "SK",
      postal_code: "S7P 0B2",
    });
    expect(parseCanadianAddress("Same as billing")?.province).toBeNull();
  });
});

describe("PO 4 operator edits", () => {
  it("swapping line 3 to PF-CVR-2200 clears UNKNOWN_PART, adds PRICE_MISMATCH, no MATH_ERROR", () => {
    const current = { ...PO4, lines: PO4.lines.map((l) => (l.line === 3 ? { ...l, part_number_as_written: "PF-CVR-2200" } : l)) };
    const order = run(PO4, { current });
    expect(codes(order)).toEqual(["PRICE_MISMATCH:line=3"]);
    expect(order.lines[2]).toMatchObject({ source: "operator", our_part_number: "PF-CVR-2200", mapping: "direct", list_price: 96.8 });
    expect(order.totals.subtotal).toEqual({ value: 5206.4, source: "computed" });
    expect(order.edited).toBe(true);
  });

  it("removing line 3 clears the flag and recalculates the subtotal and tax", () => {
    const current = { ...PO4, lines: PO4.lines.filter((l) => l.line !== 3) };
    const order = run(PO4, { current });
    expect(codes(order)).toEqual([]);
    expect(order.totals.subtotal).toEqual({ value: 4498.4, source: "computed" });
    expect(order.totals.tax).toBe(673.64); // 4498.40 x 14.975% = 673.6354
    expect(order.totals.total).toBe(5172.04);
  });
});

describe("canApprove and acknowledgement keys", () => {
  const order = run(PO3); // DATE_UNCLEAR + PRICE_MISMATCH line 1 (both ack)
  const priceAck = ackKey(order.flags.find((f) => f.code === "PRICE_MISMATCH")!);
  const dateAck = ackKey(order.flags.find((f) => f.code === "DATE_UNCLEAR")!);

  it("includes the values the acknowledgement was given for", () => {
    expect(priceAck).toBe('PRICE_MISMATCH:line=1|{"po":"298.00","list":"318.00"}');
    expect(dateAck).toBe('DATE_UNCLEAR|{"raw":"ASAP - before Dec 15","parsed":"2026-12-15"}');
    expect(ackKey(run(PO5).flags[0])).toBe('NEW_CUSTOMER|{"name":"Kestrel Agri Solutions Corp."}');
  });

  it("needs every ack flag acknowledged", () => {
    expect(canApprove(order.flags, [])).toBe(false);
    expect(canApprove(order.flags, [priceAck])).toBe(false);
    expect(canApprove(order.flags, [priceAck, dateAck])).toBe(true);
    expect(canApprove([], [])).toBe(true);
  });

  it("does not accept the old identity-only keys", () => {
    expect(canApprove(order.flags, ["PRICE_MISMATCH:line=1", "DATE_UNCLEAR"])).toBe(false);
  });

  it("treats an acknowledgement as stale after the price is edited (PO 3 line 1)", () => {
    const current = { ...PO3, lines: PO3.lines.map((l) => (l.line === 1 ? { ...l, unit_price: 300 } : l)) };
    const edited = run(PO3, { current });
    // Still a mismatch ($300.00 vs $318.00), but the old acknowledgement was for $298.00.
    expect(edited.flags.map(flagKey)).toContain("PRICE_MISMATCH:line=1");
    expect(canApprove(edited.flags, [priceAck, dateAck])).toBe(false);
    expect(staleAcknowledgements(edited.flags, [priceAck, dateAck])).toEqual([priceAck]);
    const newPriceAck = ackKey(edited.flags.find((f) => f.code === "PRICE_MISMATCH")!);
    expect(canApprove(edited.flags, [newPriceAck, dateAck])).toBe(true);
  });

  it("treats a date acknowledgement as stale after the date changes", () => {
    const edited = run(PO3, { current: { ...PO3, required_date: "2026-12-14" } });
    expect(canApprove(edited.flags, [priceAck, dateAck])).toBe(false);
  });

  it("treats a new-customer acknowledgement as stale after the name changes", () => {
    const ack = ackKey(run(PO5).flags[0]);
    const renamed = run(PO5, { current: { ...PO5, customer_name: "Kestrel Agri Solutions Ltd." } });
    expect(canApprove(renamed.flags, [ack])).toBe(false);
  });

  it("is false while a blocking flag exists, whatever is acknowledged", () => {
    const blocked = run(PO4).flags;
    expect(canApprove(blocked, blocked.map(ackKey))).toBe(false);
  });
});

describe("diffFields", () => {
  it("lists field-level changes, matching lines by line number", () => {
    const after = {
      ...PO4,
      terms: "Net 45",
      lines: PO4.lines.filter((l) => l.line !== 1).map((l) => (l.line === 3 ? { ...l, part_number_as_written: "PF-CVR-2200" } : l)),
    };
    expect(diffFields(PO4, after)).toEqual([
      { field: "lines[line=1]", before: PO4.lines[0], after: null },
      { field: "lines[line=3].part_number_as_written", before: "PF-CVR-2400", after: "PF-CVR-2200" },
      { field: "terms", before: "Net 30", after: "Net 45" },
    ]);
    expect(diffFields(PO4, PO4)).toEqual([]);
  });
});

describe("determinism", () => {
  it("returns the same result for the same input and does not mutate it", () => {
    const input = structuredClone(PO3);
    const a = run(input);
    const b = run(input);
    expect(a).toEqual(b);
    expect(input).toEqual(PO3);
  });
});
