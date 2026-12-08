/** Order log sorting and CSV columns. Pure. */
import type { CsvColumn } from "./csv";

export type OrderLogRow = {
  id: string;
  order_date: string;
  logged_at: string;
  customer_id: string;
  customer_name: string;
  customer_po_number: string;
  so_number: string;
  subtotal: number;
  required_date: string | null;
  required_date_raw: string | null;
  approved_by_email: string | null;
};

export type SortKey = "order_date" | "customer_name" | "customer_po_number" | "so_number" | "subtotal" | "required_date" | "approved_by_email";

/** Stable sort; empty values always last. Ties on date fall back to log time. */
export function sortOrderLog(rows: OrderLogRow[], key: SortKey, dir: "asc" | "desc"): OrderLogRow[] {
  const sign = dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const av = a[key];
    const bv = b[key];
    if (av === null && bv === null) return 0;
    if (av === null) return 1;
    if (bv === null) return -1;
    const c = typeof av === "number" && typeof bv === "number" ? av - bv : String(av).localeCompare(String(bv), "en-CA");
    return c !== 0 ? sign * c : sign * a.logged_at.localeCompare(b.logged_at);
  });
}

export const ORDER_LOG_CSV_COLUMNS: CsvColumn<OrderLogRow>[] = [
  { header: "Date", value: (r) => r.order_date },
  { header: "Customer ID", value: (r) => r.customer_id },
  { header: "Customer", value: (r) => r.customer_name },
  { header: "PO number", value: (r) => r.customer_po_number },
  { header: "SO number", value: (r) => r.so_number },
  { header: "Subtotal (CAD)", value: (r) => r.subtotal.toFixed(2) },
  { header: "Required date", value: (r) => r.required_date ?? r.required_date_raw ?? "" },
  { header: "Approved by", value: (r) => r.approved_by_email ?? "" },
];
