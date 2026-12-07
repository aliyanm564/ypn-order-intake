import { describe, expect, it } from "vitest";

import {
  LINE_TEXT_FIELDS,
  parseModelOutput,
  purchaseOrderExtractionSchema,
  purchaseOrderJsonSchema,
  TOP_TEXT_FIELDS,
} from "@/lib/extraction/schema";

type Obj = { type?: string; properties?: Record<string, Obj>; required?: string[]; additionalProperties?: boolean; items?: Obj; anyOf?: Obj[] };
const root = purchaseOrderJsonSchema as Obj;
const lineSchema = root.properties!.lines.items!;

function walkObjects(node: Obj, visit: (o: Obj) => void) {
  if (node.type === "object") visit(node);
  Object.values(node.properties ?? {}).forEach((child) => walkObjects(child, visit));
  if (node.items) walkObjects(node.items, visit);
  node.anyOf?.forEach((child) => walkObjects(child, visit));
}

const wireOutput = () => ({
  document_type: "purchase_order",
  language: "fr",
  customer_name: "Groupe Exemple inc.",
  buyer_name: "Sophie",
  buyer_email: "",
  buyer_phone: "  ",
  bill_to_address: "1 rue Principale, Laval, QC H7L 1A1",
  ship_to_address: "Same as billing",
  po_number: "BC-1",
  po_date: "2026-11-27",
  required_date_raw: "",
  required_date: null,
  ship_via: "",
  terms: "Net 30",
  lines: [
    { line: 1, part_number_as_written: "PF-X", description: "Boîtier, inox", qty: 4, uom: "", unit_price: 689, extended: null },
  ],
  subtotal: 2756,
  notes: "",
  confidence_notes: "",
});

describe("JSON schema sent to the API", () => {
  it("has additionalProperties: false and every property required on every object", () => {
    let objects = 0;
    walkObjects(root, (o) => {
      objects++;
      expect(o.additionalProperties).toBe(false);
      expect([...(o.required ?? [])].sort()).toEqual(Object.keys(o.properties ?? {}).sort());
    });
    expect(objects).toBe(2);
  });

  it("has exactly the Zod schema's fields, with the brief's names", () => {
    expect(Object.keys(root.properties!).sort()).toEqual(Object.keys(purchaseOrderExtractionSchema.shape).sort());
    expect(Object.keys(lineSchema.properties!).sort()).toEqual(
      Object.keys(purchaseOrderExtractionSchema.shape.lines.element.shape).sort(),
    );
  });

  it("stays within the API limit of 16 union-typed parameters", () => {
    let unions = 0;
    const count = (node: Obj) => {
      if (node.anyOf || Array.isArray(node.type)) unions++;
      Object.values(node.properties ?? {}).forEach(count);
      if (node.items) count(node.items);
    };
    count(root);
    expect(unions).toBeLessThanOrEqual(16);
  });

  it("uses plain strings on the wire only for the declared text fields", () => {
    const stringProps = (o: Obj) =>
      Object.entries(o.properties!)
        .filter(([, v]) => v.type === "string" && !("enum" in v))
        .map(([k]) => k)
        .sort();
    expect(stringProps(root)).toEqual([...TOP_TEXT_FIELDS].sort());
    expect(stringProps(lineSchema)).toEqual([...LINE_TEXT_FIELDS].sort());
  });
});

describe("parseModelOutput", () => {
  it('turns "" (and whitespace-only) text into null and keeps everything else', () => {
    const data = parseModelOutput(wireOutput());
    expect(data.buyer_email).toBeNull();
    expect(data.buyer_phone).toBeNull();
    expect(data.required_date_raw).toBeNull();
    expect(data.notes).toBeNull();
    expect(data.lines[0].uom).toBeNull();
    expect(data.lines[0].extended).toBeNull();
    expect(data.lines[0].description).toBe("Boîtier, inox");
    expect(data.terms).toBe("Net 30");
    expect(purchaseOrderExtractionSchema.safeParse(data).success).toBe(true);
  });

  it("rejects extra properties, wrong types and bad dates", () => {
    expect(() => parseModelOutput({ ...wireOutput(), extra: 1 })).toThrow();
    expect(() => parseModelOutput({ ...wireOutput(), subtotal: "$2,756.00" })).toThrow();
    expect(() => parseModelOutput({ ...wireOutput(), po_date: "2026-02-30" })).toThrow();
    expect(() => parseModelOutput({ ...wireOutput(), po_date: "27/11/2026" })).toThrow();
    expect(() => parseModelOutput({ ...wireOutput(), language: "de" })).toThrow();
  });
});
