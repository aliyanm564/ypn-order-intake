/** Pure approval helpers: payload, final email, folder path, recipient, receipt. No network. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { customerFolderPath, demoSentBody, finalizeEmail, resolveRecipient, slugify } from "@/lib/approve/helpers";
import { buildApprovalPayload, PayloadError } from "@/lib/approve/payload";
import { buildReceipt, type ReceiptRows } from "@/lib/approve/receipt";
import type { PurchaseOrderExtraction } from "@/lib/extraction/schema";
import { SO_PLACEHOLDER } from "@/lib/review/email";
import { ackKey, type ReviewCurrent, validateOrder } from "@/lib/validation";

import { loadCsvRefData } from "../scripts/lib/csv-ref-data";

const fixture = (name: string) =>
  (JSON.parse(readFileSync(`tests/fixtures/extractions/${name}.json`, "utf8")) as { data: PurchaseOrderExtraction }).data;
const PO1 = fixture("PO_01_Bowridge_BES-PO-24187");
const PO3 = fixture("PO_03_Coastline_CMF-3391");
const PO4 = fixture("PO_04_GSLI_BC-2026-0917");
const PO5 = fixture("PO_05_Kestrel_KAS-00412");

const DOC = "33333333-3333-4333-8333-333333333333";
const refData = { ...loadCsvRefData(), existingOrders: [] };
const ENV = { DEMO_REDIRECT_ALL_EMAIL_TO: "demo@example.com", RESEND_FROM_EMAIL: "Prairieforge Orders <onboarding@resend.dev>" };
const ACTOR = { id: "44444444-4444-4444-8444-444444444444", email: "op@example.com" };
const SO = "SO-2026-00007";

const validate = (extracted: PurchaseOrderExtraction, current: ReviewCurrent = extracted) =>
  validateOrder({ extracted, current, refData, documentId: DOC });
const payloadFor = (extracted: PurchaseOrderExtraction, current: ReviewCurrent = extracted, draft = null as { subject: string; body: string } | null) => {
  const v = validate(extracted, current);
  return buildApprovalPayload(v, draft, ACTOR, { id: DOC, extracted, acknowledgedKeys: v.flags.map(ackKey) }, SO, ENV);
};

describe("customerFolderPath", () => {
  it("gives a display path and a slugified storage key", () => {
    expect(customerFolderPath({ folder: "/Customers/Bowridge Energy Services" }, "BES-PO-24187")).toEqual({
      folder: "/Customers/Bowridge Energy Services",
      fileName: "BES-PO-24187.pdf",
      displayPath: "/Customers/Bowridge Energy Services/BES-PO-24187.pdf",
      storageKey: "customers/bowridge-energy-services/bes-po-24187.pdf",
    });
  });

  it("drops accents and odd characters from the key, never makes sub-folders from the PO number", () => {
    const p = customerFolderPath({ folder: "/Customers/Métal Québécois & Fils/" }, "PO 12/34");
    expect(p.displayPath).toBe("/Customers/Métal Québécois & Fils/PO 12-34.pdf");
    expect(p.storageKey).toBe("customers/metal-quebecois-fils/po-12-34.pdf");
    expect(slugify("  Groupe Saint-Laurent Industriel inc. ")).toBe("groupe-saint-laurent-industriel-inc");
  });
});

describe("resolveRecipient", () => {
  it("always returns the redirect address", () => {
    expect(resolveRecipient("buyer@customer.example", ENV)).toEqual({ originalTo: "buyer@customer.example", actualTo: "demo@example.com" });
  });

  it("throws when DEMO_REDIRECT_ALL_EMAIL_TO is unset or empty, never falling back to the real address", () => {
    expect(() => resolveRecipient("buyer@customer.example", {})).toThrow(/DEMO_REDIRECT_ALL_EMAIL_TO/);
    expect(() => resolveRecipient("buyer@customer.example", { DEMO_REDIRECT_ALL_EMAIL_TO: "  " })).toThrow();
    expect(() => resolveRecipient("buyer@customer.example", { DEMO_REDIRECT_ALL_EMAIL_TO: null })).toThrow();
  });
});

describe("finalizeEmail", () => {
  it("replaces every placeholder, in an operator-edited draft too", () => {
    const draft = { subject: `PO X / ${SO_PLACEHOLDER}`, body: `SO ${SO_PLACEHOLDER}.\nAgain: ${SO_PLACEHOLDER}` };
    expect(finalizeEmail(draft, SO)).toEqual({ subject: `PO X / ${SO}`, body: `SO ${SO}.\nAgain: ${SO}` });
    expect(finalizeEmail({ subject: "a", body: "no placeholder" }, SO)).toEqual({ subject: "a", body: "no placeholder" });
  });

  it("puts the demo banner only on the sent copy", () => {
    expect(demoSentBody("Hi Dana,", "dana@bowridge.example")).toBe("[Demo: originally addressed to dana@bowridge.example]\n\nHi Dana,");
  });
});

describe("buildApprovalPayload", () => {
  it("PO 1: existing customer, totals, lines, CRM text, folder and email", () => {
    const p = payloadFor(PO1);
    expect(p.customer).toEqual({ kind: "existing", customer_id: "C-1001" });
    expect(p.order).toMatchObject({
      customer_name: "Bowridge Energy Services Inc.",
      customer_po_number: "BES-PO-24187",
      subtotal: 4514.4,
      tax_label: "GST 5%",
      tax_rate: 0.05,
      tax: 225.72,
      total: 4740.12,
      required_date: "2026-12-12",
      currency: "CAD",
    });
    expect(p.lines).toHaveLength(3);
    expect(p.lines[0]).toEqual({
      line_number: 1,
      customer_part_number: null,
      our_part_number: "PF-BRK-2040",
      description: "Steel mounting bracket 4x4x3/8 galv",
      qty: 120,
      uom: "EA",
      unit_price: 18.5,
      list_price: 18.5,
      extended: 2220,
    });
    expect(p.crm).toEqual({ po_received_summary: "PO BES-PO-24187 received, $4,514.40", customer_created_summary: null });
    expect(p.folder).toEqual({
      folder: "/Customers/Bowridge Energy Services",
      file_name: "BES-PO-24187.pdf",
      storage_path: "customers/bowridge-energy-services/bes-po-24187.pdf",
      display_path: "/Customers/Bowridge Energy Services/BES-PO-24187.pdf",
    });
    expect(p.email).toMatchObject({
      original_to: "dana.kowalski@bowridge.example",
      actual_to: "demo@example.com",
      subject: "Order confirmation - PO BES-PO-24187",
      language: "en",
    });
    expect(p.email.body).toContain(`entered it as sales order ${SO}.`);
    expect(p.email.body).not.toContain(SO_PLACEHOLDER);
    expect(p.email.body).not.toContain("[Demo");
    expect(p.actor).toEqual(ACTOR);
  });

  it("uses the CRM's canonical name on the order, and keeps the printed name in the snapshot", () => {
    const printed = { ...PO1, customer_name: "BOWRIDGE ENERGY SVCS" };
    const p = payloadFor(printed);
    expect(p.order.customer_name).toBe("Bowridge Energy Services Inc.");
    expect(p.snapshot.customer_name_as_printed).toBe("BOWRIDGE ENERGY SVCS");
  });

  it("PO 3: ship-to resolved from 'Same as billing' with the raw text kept; email and terms from the CRM", () => {
    const p = payloadFor(PO3);
    expect(p.order.ship_to_raw).toBe("Same as billing");
    expect(p.order.ship_to).toBe(p.order.bill_to);
    expect(p.order.ship_to).toBe("7350 River Road, Delta, BC V4G 1B9");
    expect(p.order.buyer_email).toBe("purchasing@coastlinemarine.example");
    expect(p.order.payment_terms).toBe("Net 30");
    expect(p.snapshot.acknowledged_flags).toHaveLength(2);
  });

  it("PO 4 (line 3 removed): French email with the SO number filled in", () => {
    const fixed = { ...PO4, lines: PO4.lines.filter((l) => l.line !== 3) };
    const p = payloadFor(PO4, fixed);
    expect(p.email.language).toBe("fr");
    expect(p.email.subject).toBe("Confirmation de commande - BC BC-2026-0917");
    expect(p.email.body).toContain(`l'avons saisi sous le numéro de commande client ${SO}.`);
    expect(p.email.body).toContain("Sous-total : 4 498,40 $");
    expect(p.lines.map((l) => l.line_number)).toEqual([1, 2]);
    expect(p.order.subtotal).toBe(4498.4);
  });

  it("PO 4 (part swapped): the order line uses the swapped part, the printed one stays in the snapshot", () => {
    const swapped: ReviewCurrent = { ...PO4, lines: PO4.lines.map((l) => (l.line === 3 ? { ...l, part_override: "PF-CVR-2200" } : l)) };
    const p = payloadFor(PO4, swapped);
    expect(p.lines[2]).toMatchObject({ line_number: 3, our_part_number: "PF-CVR-2200", unit_price: 118, list_price: 96.8 });
    expect(p.snapshot.validated.lines[2].part_number_as_written).toBe("PF-CVR-2400");
  });

  it("PO 5: new customer record with SK tax and folder", () => {
    const p = payloadFor(PO5);
    expect(p.customer).toEqual({
      kind: "new",
      record: expect.objectContaining({
        name: "Kestrel Agri Solutions Corp.",
        province: "SK",
        city: "Saskatoon",
        buyer_email: "owen@kestrelagri.example",
        tax_rate: 0.11,
        tax_label: "GST 5% + PST 6%",
        folder: "/Customers/Kestrel Agri Solutions",
      }),
    });
    expect(p.crm.customer_created_summary).toBe("New customer Kestrel Agri Solutions Corp. created from PO KAS-00412");
    expect(p.folder.storage_path).toBe("customers/kestrel-agri-solutions/kas-00412.pdf");
    expect(p.order.tax).toBe(442.09);
  });

  it("finalizes an operator-edited email draft", () => {
    const p = payloadFor(PO1, PO1, { subject: "Your order", body: `Thanks! Ref ${SO_PLACEHOLDER}` });
    expect(p.email.subject).toBe("Your order");
    expect(p.email.body).toBe(`Thanks! Ref ${SO}`);
    expect(p.snapshot.email_edited).toBe(true);
  });

  it("refuses an order that can't be approved", () => {
    expect(() => payloadFor(PO4)).toThrow(PayloadError);
    expect(() => payloadFor(PO1, { ...PO1, po_number: null })).toThrow(/PO number/);
  });

  it("refuses to build an email without the redirect", () => {
    const v = validate(PO1);
    expect(() => buildApprovalPayload(v, null, ACTOR, { id: DOC, extracted: PO1, acknowledgedKeys: [] }, SO, {})).toThrow(/DEMO_REDIRECT/);
  });
});

describe("buildReceipt", () => {
  const rows: ReceiptRows = {
    documentId: DOC,
    approvedAt: "2026-12-08T18:00:00Z",
    erp: { so_number: SO, customer_id: "C-1005" },
    customerName: "Kestrel Agri Solutions Corp.",
    crm: [{ activity_type: "po_received" }, { activity_type: "customer_created" }, { activity_type: "confirmation_sent" }],
    orderLog: { approved_by_email: "op@example.com" },
    folder: { folder: "/Customers/Kestrel Agri Solutions", file_name: "KAS-00412.pdf", copied_at: "2026-12-08T18:00:01Z" },
    folderError: null,
    outbox: { status: "sent", actual_to: "demo@example.com", original_to: "owen@kestrelagri.example", error: null },
    audit: { actor_email: "op@example.com" },
  };

  it("all systems done", () => {
    const r = buildReceipt(rows)!;
    expect(r.pending).toBe(false);
    expect(r.customer).toEqual({ id: "C-1005", name: "Kestrel Agri Solutions Corp.", isNew: true });
    expect(r.approvedByEmail).toBe("op@example.com");
    expect(r.systems.erp).toEqual({ ok: true, label: SO });
    expect(r.systems.crm).toEqual({ ok: true, label: "activity added (+ new customer C-1005)" });
    expect(r.systems.folder.label).toBe("/Customers/Kestrel Agri Solutions/KAS-00412.pdf");
    expect(r.systems.email).toEqual({ ok: true, label: "sent to demo@example.com" });
    expect(Object.values(r.systems).every((s) => s.ok)).toBe(true);
  });

  it("shows failed post-commit steps as retryable", () => {
    const r = buildReceipt({
      ...rows,
      folder: { ...rows.folder!, copied_at: null },
      folderError: "Object not found",
      outbox: { ...rows.outbox!, status: "failed", error: "rate limited" },
    })!;
    expect(r.pending).toBe(true);
    expect(r.systems.folder).toMatchObject({ ok: false, error: "Object not found", retryable: true });
    expect(r.systems.email).toMatchObject({ ok: false, error: "rate limited", retryable: true });
    expect(r.systems.erp.ok).toBe(true);
  });

  it("is null before approval", () => {
    expect(buildReceipt({ ...rows, erp: null })).toBeNull();
  });
});
