/**
 * Purchase-order extraction schema (brief section 6).
 *
 * - `purchaseOrderExtractionSchema` (Zod) is the stored shape: every field
 *   required, null for anything not printed, numbers as plain numbers (no "$"
 *   or thousands separators), dates YYYY-MM-DD or null, no extra properties.
 * - `purchaseOrderJsonSchema` is the structured-output schema sent to the API
 *   (see "Wire format" below for its one difference), with the per-field
 *   descriptions the model sees. additionalProperties: false on every object.
 * - `parseModelOutput()` validates the model's JSON and converts it to the
 *   stored shape.
 * tests/extraction-schema.test.ts keeps the forms in step.
 */
import { z } from "zod";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** YYYY-MM-DD that is also a real calendar date. */
const isoDate = z
  .string()
  .regex(ISO_DATE, "expected YYYY-MM-DD")
  .refine((s) => {
    const d = new Date(`${s}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
  }, "not a real calendar date");

export const extractedLineSchema = z.strictObject({
  line: z.number().int(),
  part_number_as_written: z.string().nullable(),
  description: z.string().nullable(),
  qty: z.number().nullable(),
  uom: z.string().nullable(),
  unit_price: z.number().nullable(),
  extended: z.number().nullable(),
});

export const purchaseOrderExtractionSchema = z.strictObject({
  document_type: z.enum(["purchase_order", "other"]),
  language: z.enum(["en", "fr"]),
  customer_name: z.string().nullable(),
  buyer_name: z.string().nullable(),
  buyer_email: z.string().nullable(),
  buyer_phone: z.string().nullable(),
  bill_to_address: z.string().nullable(),
  ship_to_address: z.string().nullable(),
  po_number: z.string().nullable(),
  po_date: isoDate.nullable(),
  required_date_raw: z.string().nullable(),
  required_date: isoDate.nullable(),
  ship_via: z.string().nullable(),
  terms: z.string().nullable(),
  lines: z.array(extractedLineSchema),
  subtotal: z.number().nullable(),
  notes: z.string().nullable(),
  confidence_notes: z.string().nullable(),
});

export type ExtractedLine = z.infer<typeof extractedLineSchema>;
export type PurchaseOrderExtraction = z.infer<typeof purchaseOrderExtractionSchema>;

// ---------------------------------------------------------------------------
// Wire format sent to the API
//
// The API allows at most 16 nullable/union fields in a structured-output
// schema; this shape has 20. So on the wire, TEXT fields are plain strings
// where "" means "not printed", while numbers and dates stay nullable.
// parseModelOutput() turns "" into null, so everything after extraction
// (fixtures, validation, database) sees null for anything not printed.
// ---------------------------------------------------------------------------

type JsonSchema = { [key: string]: unknown };

const NOT_PRINTED = ' Empty string "" if not printed.';

const text = (description: string): JsonSchema => ({
  type: "string",
  description: description + NOT_PRINTED,
});
const nullable = (schema: JsonSchema, description: string): JsonSchema => ({
  description: `${description} null if not printed.`,
  anyOf: [schema, { type: "null" }],
});
const num = (description: string) => nullable({ type: "number" }, description);
const date = (description: string) =>
  nullable({ type: "string", format: "date" }, `${description} Format YYYY-MM-DD.`);

/** Text fields that use "" on the wire for "not printed". */
export const LINE_TEXT_FIELDS = ["part_number_as_written", "description", "uom"] as const;
export const TOP_TEXT_FIELDS = [
  "customer_name",
  "buyer_name",
  "buyer_email",
  "buyer_phone",
  "bill_to_address",
  "ship_to_address",
  "po_number",
  "required_date_raw",
  "ship_via",
  "terms",
  "notes",
  "confidence_notes",
] as const;

const lineProperties = {
  line: {
    type: "integer",
    description: "Line number as printed. If lines are not numbered, their 1-based position.",
  },
  part_number_as_written: text(
    "The part/item number exactly as printed, character for character, from whichever column holds it.",
  ),
  description: text("The line description exactly as printed, in its original language."),
  qty: num("Quantity as printed."),
  uom: text("Unit of measure as printed (e.g. EA, PK, KT)."),
  unit_price: num("Unit price as printed, as a plain number."),
  extended: num("Extended/line total as printed, as a plain number. Never calculated."),
} satisfies Record<keyof ExtractedLine, JsonSchema>;

const topProperties = {
  document_type: {
    type: "string",
    enum: ["purchase_order", "other"],
    description: "purchase_order if the document is a customer purchase order, otherwise other.",
  },
  language: {
    type: "string",
    enum: ["en", "fr"],
    description: "Main language of the document.",
  },
  customer_name: text("The buying company's name (never the vendor/supplier)."),
  buyer_name: text("The buyer's name as printed."),
  buyer_email: text("The buyer's email as printed."),
  buyer_phone: text("The buyer's phone as printed."),
  bill_to_address: text("Bill-to street address as printed, without the company name."),
  ship_to_address: text(
    "Ship-to address as printed, including any site/location name, or its exact text if it refers elsewhere.",
  ),
  po_number: text("The customer's PO number exactly as printed."),
  po_date: date("The PO date."),
  required_date_raw: text("The required/need-by date text exactly as printed."),
  required_date: date("The required date, parsed per the instructions."),
  ship_via: text("Shipping method as printed."),
  terms: text("Payment terms as printed."),
  lines: {
    type: "array",
    description: "Every order line, in printed order.",
    items: {
      type: "object",
      properties: lineProperties,
      required: Object.keys(lineProperties),
      additionalProperties: false,
    },
  },
  subtotal: num("Subtotal as printed, as a plain number. Never calculated."),
  notes: text("Notes/remarks text as printed."),
  confidence_notes: text("Anything you were unsure about."),
} satisfies Record<keyof PurchaseOrderExtraction, JsonSchema>;

/** The structured-output schema sent to the API (wire format). */
export const purchaseOrderJsonSchema: JsonSchema = {
  type: "object",
  properties: topProperties,
  required: Object.keys(topProperties),
  additionalProperties: false,
};

/** Zod mirror of the wire format: text fields are non-null strings. */
const wireLineSchema = extractedLineSchema.extend({
  part_number_as_written: z.string(),
  description: z.string(),
  uom: z.string(),
});
const wireSchema = purchaseOrderExtractionSchema.extend({
  ...Object.fromEntries(TOP_TEXT_FIELDS.map((f) => [f, z.string()])),
  lines: z.array(wireLineSchema),
});

const emptyToNull = (value: string): string | null => (value.trim() === "" ? null : value);

/**
 * Validates raw model output (wire format) and returns the stored shape,
 * with "" text fields turned into null. Throws a ZodError on mismatch.
 */
export function parseModelOutput(json: unknown): PurchaseOrderExtraction {
  const wire = wireSchema.parse(json) as Record<string, unknown> & {
    lines: Record<string, unknown>[];
  };
  const converted = {
    ...wire,
    ...Object.fromEntries(TOP_TEXT_FIELDS.map((f) => [f, emptyToNull(wire[f] as string)])),
    lines: wire.lines.map((line) => ({
      ...line,
      ...Object.fromEntries(LINE_TEXT_FIELDS.map((f) => [f, emptyToNull(line[f] as string)])),
    })),
  };
  return purchaseOrderExtractionSchema.parse(converted);
}
