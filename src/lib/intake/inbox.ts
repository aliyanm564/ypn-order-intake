import { ackKey } from "@/lib/validation";
import type { Flag, ValidatedOrder } from "@/lib/validation";

/** One row of the inbox table. Built from an intake_documents row; pure. */
export type InboxRow = {
  id: string;
  received_at: string;
  filename: string | null;
  /** Matched customer name, or the PDF's name for a new customer. */
  customer: string | null;
  customer_is_new: boolean;
  po_number: string | null;
  subtotal: number | null;
  status: string;
  error_message: string | null;
  /** Open blocking flags (UNKNOWN_PART, DUPLICATE_PO). */
  blocking: number;
  /** Flags that still need an acknowledge click. */
  needs_ack: number;
  /** Sales order number once approved. */
  so_number: string | null;
};

export type IntakeListRecord = {
  id: string;
  received_at: string;
  original_filename: string | null;
  po_number: string | null;
  status: string;
  error_message: string | null;
  flags: unknown;
  acknowledged_flags: unknown;
  validated_json: unknown;
  erp_sales_orders?: { so_number: string } | { so_number: string }[] | null;
};

const asArray = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

function soNumberOf(v: IntakeListRecord["erp_sales_orders"]): string | null {
  if (!v) return null;
  return Array.isArray(v) ? (v[0]?.so_number ?? null) : v.so_number;
}

export function toInboxRow(r: IntakeListRecord): InboxRow {
  const validated = (r.validated_json ?? null) as ValidatedOrder | null;
  const flags = asArray<Flag>(r.flags);
  const acked = new Set(asArray<string>(r.acknowledged_flags));

  let customer: string | null = null;
  let isNew = false;
  if (validated?.customer?.kind === "matched") {
    customer = validated.customer.record.name;
  } else if (validated?.customer?.kind === "new") {
    customer = validated.customer.proposed.name;
    isNew = true;
  }

  return {
    id: r.id,
    received_at: r.received_at,
    filename: r.original_filename,
    customer,
    customer_is_new: isNew,
    po_number: r.po_number,
    subtotal: validated?.totals?.subtotal?.value ?? null,
    status: r.status,
    error_message: r.error_message,
    blocking: flags.filter((f) => f.severity === "blocking").length,
    needs_ack: r.status === "approved" ? 0 : flags.filter((f) => f.severity === "ack" && !acked.has(ackKey(f))).length,
    so_number: soNumberOf(r.erp_sales_orders),
  };
}
