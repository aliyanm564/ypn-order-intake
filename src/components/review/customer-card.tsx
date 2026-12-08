"use client";

import { Badge } from "@/components/ui/badge";
import type { RefCustomer, ReviewCurrent, ValidatedOrder } from "@/lib/validation";
import { NEW_CUSTOMER_EDIT_FIELDS } from "@/lib/validation";
import { cn } from "@/lib/utils";

import { controlClass, Field, flaggedClass } from "./field";

const LABELS: Record<(typeof NEW_CUSTOMER_EDIT_FIELDS)[number], string> = {
  name: "Company name",
  address: "Street address",
  city: "City",
  province: "Province",
  buyer_name: "Buyer name",
  buyer_email: "Buyer email",
  buyer_phone: "Buyer phone",
  payment_terms: "Payment terms",
};

const MATCHED_BY: Record<string, string> = {
  email_domain: "matched by email domain",
  name: "matched by name",
  operator: "chosen by you",
};

type Props = {
  validated: ValidatedOrder;
  current: ReviewCurrent;
  customers: RefCustomer[];
  flagged: boolean;
  readOnly: boolean;
  onOverride: (value: string) => void;
  onNewField: (field: (typeof NEW_CUSTOMER_EDIT_FIELDS)[number], value: string | null) => void;
};

/** Select value: "" = automatic match, "new" = force new customer, else a customer id. */
export function overrideSelectValue(current: ReviewCurrent): string {
  const o = current.customer_override;
  return !o ? "" : o.kind === "new" ? "new" : o.customer_id;
}

export function CustomerCard({ validated, current, customers, flagged, readOnly, onOverride, onNewField }: Props) {
  const c = validated.customer;
  const select = (
    <select
      aria-label="Change customer"
      className={cn(controlClass, "h-8 w-auto")}
      value={overrideSelectValue(current)}
      disabled={readOnly}
      onChange={(e) => onOverride(e.target.value)}
    >
      <option value="">Automatic match</option>
      {customers.map((x) => (
        <option key={x.customer_id} value={x.customer_id}>
          {x.name} ({x.customer_id})
        </option>
      ))}
      <option value="new">New customer</option>
    </select>
  );

  return (
    <section className={cn("rounded-lg border p-4", flagged && c.kind === "new" && flaggedClass)}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold">Customer</h2>
        {!readOnly && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            Change {select}
          </div>
        )}
      </div>

      {c.kind === "matched" ? (
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
          <span className="font-medium">{c.record.name}</span>
          <Badge variant="outline">{c.customer_id}</Badge>
          <span className="text-muted-foreground">{c.record.province ?? "-"}</span>
          <span className="text-xs text-muted-foreground">({MATCHED_BY[c.matched_by]})</span>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-muted-foreground">
            <span className="font-medium text-foreground">New customer</span>, will be created on approval.
          </p>
          <div className="grid grid-cols-2 gap-3">
            {NEW_CUSTOMER_EDIT_FIELDS.map((key) => {
              const edited = current.new_customer && key in current.new_customer;
              return (
                <Field
                  key={key}
                  id={`new-${key}`}
                  label={LABELS[key]}
                  value={c.proposed[key]}
                  source={edited ? "operator" : "pdf"}
                  original={null}
                  readOnly={readOnly}
                  className={key === "address" ? "col-span-2" : undefined}
                  onChange={(v) => onNewField(key, v)}
                />
              );
            })}
          </div>
          <p className="text-xs text-muted-foreground">
            Tax: {c.proposed.tax_label ?? "no province yet"} · Folder: {c.proposed.folder ?? "-"}
          </p>
        </div>
      )}
    </section>
  );
}
