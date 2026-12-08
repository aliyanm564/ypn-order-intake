"use client";

import type { PurchaseOrderExtraction } from "@/lib/extraction/schema";
import type { HeaderField } from "@/lib/review/editing";
import type { FieldSource, ValidatedOrder } from "@/lib/validation";

import { Field } from "./field";

type Props = {
  validated: ValidatedOrder;
  extracted: PurchaseOrderExtraction;
  flagged: Set<string>;
  readOnly: boolean;
  onChange: (field: HeaderField, value: string | null) => void;
};

export function HeaderFields({ validated, extracted, flagged, readOnly, onChange }: Props) {
  const f = validated.fields;
  const field = (key: HeaderField, label: string, extra: Partial<React.ComponentProps<typeof Field>> = {}) => {
    const v = f[key];
    return (
      <Field
        id={`f-${key}`}
        label={label}
        value={v.value}
        source={v.source as FieldSource}
        original={extracted[key] as string | null}
        flagged={flagged.has(key)}
        readOnly={readOnly}
        onChange={(value) => onChange(key, value)}
        {...extra}
      />
    );
  };

  const shipResolved = f.ship_to_address.source === "computed" || (f.ship_to_raw.value !== f.ship_to_address.value && f.ship_to_raw.value);

  return (
    <section className="rounded-lg border p-4">
      <h2 className="mb-3 text-sm font-semibold">Order details</h2>
      <div className="grid grid-cols-3 gap-3">
        {field("po_number", "PO number")}
        {field("po_date", "PO date", { type: "date" })}
        {field("required_date", "Required date", {
          type: "date",
          flagged: flagged.has("required_date"),
          hint: f.required_date_raw.value ? <>Printed: “{f.required_date_raw.value}”</> : "Not printed",
        })}
        {field("buyer_name", "Buyer name")}
        {field("buyer_email", "Buyer email", { type: "email" })}
        {field("buyer_phone", "Buyer phone", { type: "tel" })}
        {field("bill_to_address", "Bill to", { multiline: true, className: "col-span-3" })}
        {shipResolved ? (
          <Field
            id="f-ship_to_address"
            label="Ship to"
            value={f.ship_to_raw.value}
            source={f.ship_to_raw.source}
            original={extracted.ship_to_address}
            multiline
            readOnly={readOnly}
            className="col-span-3"
            hint={<>Resolves to: {f.ship_to_address.value ?? "(no bill-to address)"}</>}
            onChange={(value) => onChange("ship_to_address", value)}
          />
        ) : (
          field("ship_to_address", "Ship to", { multiline: true, className: "col-span-3" })
        )}
        {field("ship_via", "Ship via")}
        {field("terms", "Terms")}
        {field("notes", "Notes", { multiline: true, className: "col-span-3" })}
      </div>
    </section>
  );
}
