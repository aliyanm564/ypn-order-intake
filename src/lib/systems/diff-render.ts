/**
 * Turns a fields_edited entry ({ changes: [{ field, before, after }] }) into
 * rows for a before/after table. Pure.
 */

export type DiffRow = { field: string; before: string; after: string };

const FIELD_NAMES: Record<string, string> = {
  po_number: "PO number",
  po_date: "PO date",
  required_date: "Required date",
  required_date_raw: "Required date (printed)",
  buyer_name: "Buyer name",
  buyer_email: "Buyer email",
  buyer_phone: "Buyer phone",
  bill_to_address: "Bill to",
  ship_to_address: "Ship to",
  ship_via: "Ship via",
  terms: "Terms",
  notes: "Notes",
  customer_name: "Customer name",
  subtotal: "Subtotal",
  tax_province: "Tax province",
  customer_override: "Customer",
  new_customer: "New customer",
  part_number_as_written: "part as written",
  part_override: "matched part",
  description: "description",
  qty: "qty",
  uom: "UOM",
  unit_price: "PO price",
  extended: "extended",
  name: "name",
  address: "address",
  city: "city",
  province: "province",
  payment_terms: "terms",
};

/** "lines[line=3].part_override" -> "Line 3: matched part"; "new_customer.name" -> "New customer: name". */
export function fieldLabel(path: string): string {
  const line = /^lines\[line=(\d+)\](?:\.(.+))?$/.exec(path);
  if (line) return line[2] ? `Line ${line[1]}: ${FIELD_NAMES[line[2]] ?? line[2]}` : `Line ${line[1]}`;
  const [head, ...rest] = path.split(".");
  const top = FIELD_NAMES[head] ?? head;
  return rest.length ? `${top}: ${rest.map((r) => FIELD_NAMES[r] ?? r).join(".")}` : top;
}

/** A value as short readable text. A whole removed/added line is summarised. */
export function displayValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "(blank)";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (typeof value === "object" && !Array.isArray(value)) {
    const v = value as Record<string, unknown>;
    if ("line" in v && ("description" in v || "part_number_as_written" in v)) {
      return [v.qty ?? "?", "x", v.part_override ?? v.part_number_as_written ?? "", v.description ?? ""]
        .filter((s) => s !== "")
        .join(" ");
    }
    if (v.kind === "new") return "New customer";
    if (v.kind === "existing") return String(v.customer_id);
  }
  return JSON.stringify(value);
}

export function diffRows(details: unknown): DiffRow[] {
  const changes = (details as { changes?: unknown } | null)?.changes;
  if (!Array.isArray(changes)) return [];
  return changes
    .filter((c): c is { field: string; before: unknown; after: unknown } => typeof c === "object" && c !== null && typeof c.field === "string")
    .map((c) => ({
      field: fieldLabel(c.field),
      before: c.before === null || c.before === undefined ? (/^lines\[line=\d+\]$/.test(c.field) ? "(no line)" : "(blank)") : displayValue(c.before),
      after: c.after === null || c.after === undefined ? (/^lines\[line=\d+\]$/.test(c.field) ? "(removed)" : "(blank)") : displayValue(c.after),
    }));
}
