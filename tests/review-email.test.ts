/** Confirmation email builder (pure). Uses the saved extraction fixtures and the CSV reference data. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type { PurchaseOrderExtraction } from "@/lib/extraction/schema";
import { buildConfirmationEmail, formatCad, formatIsoDate, formatQty, frenchTaxLabel, SO_PLACEHOLDER } from "@/lib/review/email";
import { validateOrder } from "@/lib/validation";

import { loadCsvRefData } from "../scripts/lib/csv-ref-data";

const fixture = (name: string) =>
  (JSON.parse(readFileSync(`tests/fixtures/extractions/${name}.json`, "utf8")) as { data: PurchaseOrderExtraction }).data;
const refData = { ...loadCsvRefData(), existingOrders: [] };
const validate = (po: PurchaseOrderExtraction) => validateOrder({ extracted: po, current: po, refData, documentId: "doc" });
const NB = " ";

describe("formatting", () => {
  it("formats CAD in English and French", () => {
    expect(formatCad(2756, "en")).toBe("$2,756.00");
    expect(formatCad(1234567.5, "en")).toBe("$1,234,567.50");
    expect(formatCad(0.05, "en")).toBe("$0.05");
    expect(formatCad(2756, "fr")).toBe(`2${NB}756,00${NB}$`);
    expect(formatCad(96.8, "fr")).toBe(`96,80${NB}$`);
  });

  it("formats quantities and dates", () => {
    expect(formatQty(120, "en")).toBe("120");
    expect(formatQty(2.5, "fr")).toBe("2,5");
    expect(formatIsoDate("2026-12-12", "en")).toBe("December 12, 2026");
    expect(formatIsoDate("2027-01-15", "fr")).toBe("15 janvier 2027");
    expect(formatIsoDate("2027-03-01", "fr")).toBe("1er mars 2027");
    expect(formatIsoDate(null, "en")).toBeNull();
  });

  it("translates tax labels for French", () => {
    expect(frenchTaxLabel("GST 5% + QST 9.975%")).toBe(`TPS 5${NB}% + TVQ 9,975${NB}%`);
    expect(frenchTaxLabel("HST 13%")).toBe(`TVH 13${NB}%`);
  });
});

describe("buildConfirmationEmail", () => {
  it("PO 1 (Bowridge, AB): English template, GST 5%", () => {
    const email = buildConfirmationEmail(validate(fixture("PO_01_Bowridge_BES-PO-24187")));
    expect(email.language).toBe("en");
    expect(email.originalTo).toBe("dana.kowalski@bowridge.example");
    expect(email.subject).toBe("Order confirmation - PO BES-PO-24187");
    expect(email.body).toBe(
      [
        "Hi Dana,",
        "",
        `Thanks for your order. We've received PO BES-PO-24187 and entered it as sales order ${SO_PLACEHOLDER}.`,
        "",
        "120 x Steel mounting bracket 4x4x3/8 galv @ $18.50",
        "24 x Base plate 12x12x1 A36 @ $64.00",
        "24 x Anchor bolt kit 3/4 x 12 (set of 4) @ $31.60",
        "Subtotal: $4,514.40",
        "GST 5%: $225.72",
        "Total: $4,740.12",
        "",
        "Requested date: December 12, 2026. We'll confirm the ship date shortly.",
        "",
        "Thanks,",
        "Prairieforge Industrial Ltd.",
      ].join("\n"),
    );
  });

  it("uses the SO number when given", () => {
    const email = buildConfirmationEmail(validate(fixture("PO_01_Bowridge_BES-PO-24187")), { soNumber: "SO-2026-00042" });
    expect(email.body).toContain("entered it as sales order SO-2026-00042.");
    expect(email.body).not.toContain(SO_PLACEHOLDER);
  });

  it("PO 4 (Groupe Saint-Laurent, QC, language fr): French template and French number formatting", () => {
    const email = buildConfirmationEmail(validate(fixture("PO_04_GSLI_BC-2026-0917")));
    expect(email.language).toBe("fr");
    expect(email.subject).toBe("Confirmation de commande - BC BC-2026-0917");
    const lines = email.body.split("\n");
    expect(lines[0]).toBe("Bonjour Sophie,");
    expect(lines[2]).toBe(
      `Merci pour votre commande. Nous avons bien reçu le bon de commande BC-2026-0917 et l'avons saisi sous le numéro de commande client ${SO_PLACEHOLDER}.`,
    );
    expect(lines).toContain(`4 x Boitier NEMA 4X 24 x 20 x 8 po, inox 304 @ 689,00${NB}$`);
    expect(lines).toContain(`18 x Panneau de protection convoyeur 24 x 48 po @ 96,80${NB}$`);
    expect(lines).toContain(`Sous-total : 5${NB}206,40${NB}$`);
    // 5 206,40 x 14.975% = 779.658 -> 779,66
    expect(lines).toContain(`TPS 5${NB}% + TVQ 9,975${NB}% : 779,66${NB}$`);
    expect(lines).toContain(`Total : 5${NB}986,06${NB}$`);
    expect(lines).toContain("Date requise : 15 janvier 2027. Nous vous confirmerons la date d'expédition sous peu.");
    expect(lines.at(-2)).toBe("Merci,");
  });

  it("picks French for a QC customer even when the PO is in English", () => {
    const po4 = fixture("PO_04_GSLI_BC-2026-0917");
    expect(buildConfirmationEmail(validate({ ...po4, language: "en" })).language).toBe("fr");
  });

  it("PO 5 (Kestrel, new customer in SK): GST 5% + PST 6% = 11%", () => {
    const validated = validate(fixture("PO_05_Kestrel_KAS-00412"));
    expect(validated.customer.kind).toBe("new");
    const email = buildConfirmationEmail(validated);
    expect(email.language).toBe("en");
    expect(email.body).toContain("Hi Owen,");
    expect(email.body).toContain("3 x Tank saddle 48 in dia (pair) @ $1,265.00");
    expect(email.body).toContain("Subtotal: $4,019.00");
    expect(email.body).toContain("GST 5% + PST 6%: $442.09");
    expect(email.body).toContain("Total: $4,461.09");
    expect(email.body).toContain("Requested date: December 19, 2026.");
  });

  it("PO 3 (no buyer email on the PDF): recipient comes from the CRM", () => {
    const email = buildConfirmationEmail(validate(fixture("PO_03_Coastline_CMF-3391")));
    expect(email.originalTo).toBe("purchasing@coastlinemarine.example");
  });

  it("says 'to be confirmed' when tax can't be worked out", () => {
    const po5 = fixture("PO_05_Kestrel_KAS-00412");
    const noAddress = { ...po5, bill_to_address: null, ship_to_address: "Site TBD" };
    const email = buildConfirmationEmail(validate(noAddress));
    expect(email.body).toContain("Tax: to be confirmed");
    expect(email.body).toContain("Total: to be confirmed");
  });
});
