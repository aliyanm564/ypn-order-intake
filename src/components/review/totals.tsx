"use client";

import { formatCad } from "@/lib/intake/format";
import { cn } from "@/lib/utils";
import { PROVINCE_CODES, PROVINCE_TAX, type ValidatedTotals } from "@/lib/validation";

import { controlClass, flaggedClass } from "./field";

type Props = {
  totals: ValidatedTotals;
  taxProvinceOverride: string | null;
  canPickProvince: boolean;
  subtotalFlagged: boolean;
  readOnly: boolean;
  onProvince: (province: string | null) => void;
};

export function Totals({ totals, taxProvinceOverride, canPickProvince, subtotalFlagged, readOnly, onProvince }: Props) {
  const showPicker = canPickProvince && (totals.tax === null || taxProvinceOverride !== null) && totals.subtotal.value !== null;
  return (
    <section className="ml-auto w-full max-w-sm rounded-lg border p-4 text-sm">
      <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5">
        <dt className="text-muted-foreground">Subtotal{totals.subtotal.source === "computed" ? " (recalculated)" : ""}</dt>
        <dd className={cn("text-right tabular-nums", subtotalFlagged && "rounded bg-yellow-50 px-1")}>
          {formatCad(totals.subtotal.value)}
        </dd>

        {showPicker ? (
          <>
            <dt className="flex items-center">
              <select
                aria-label="Province for tax"
                className={cn(controlClass, "h-8", totals.tax === null && flaggedClass)}
                value={taxProvinceOverride ?? ""}
                disabled={readOnly}
                onChange={(e) => onProvince(e.target.value || null)}
              >
                <option value="">Choose a province for tax…</option>
                {PROVINCE_CODES.map((p) => (
                  <option key={p} value={p}>
                    {p}: {PROVINCE_TAX[p].label}
                  </option>
                ))}
              </select>
            </dt>
            <dd className="self-center text-right tabular-nums">{formatCad(totals.tax)}</dd>
          </>
        ) : (
          <>
            <dt className="text-muted-foreground">{totals.tax_label ?? "Tax"}</dt>
            <dd className="text-right tabular-nums">{formatCad(totals.tax)}</dd>
          </>
        )}

        <dt className="border-t pt-1.5 font-semibold">Total</dt>
        <dd className="border-t pt-1.5 text-right font-semibold tabular-nums">{formatCad(totals.total)}</dd>
      </dl>
    </section>
  );
}
