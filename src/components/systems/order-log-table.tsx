"use client";

import { ArrowDownIcon, ArrowUpIcon, DownloadIcon } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { formatCad, formatDate } from "@/lib/intake/format";
import { type OrderLogRow, ORDER_LOG_CSV_COLUMNS, sortOrderLog, type SortKey } from "@/lib/systems/order-log";
import { toCsv } from "@/lib/systems/csv";
import { cn } from "@/lib/utils";

const COLUMNS: { key: SortKey; label: string; align?: "right" }[] = [
  { key: "order_date", label: "Date" },
  { key: "customer_name", label: "Customer" },
  { key: "customer_po_number", label: "PO number" },
  { key: "so_number", label: "SO number" },
  { key: "subtotal", label: "Subtotal", align: "right" },
  { key: "required_date", label: "Required" },
  { key: "approved_by_email", label: "Approved by" },
];

/** Spreadsheet-style order log: click a header to sort, Export CSV builds the file in the browser. */
export function OrderLogTable({ rows }: { rows: OrderLogRow[] }) {
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>({ key: "order_date", dir: "desc" });
  const sorted = useMemo(() => sortOrderLog(rows, sort.key, sort.dir), [rows, sort]);

  function exportCsv() {
    const blob = new Blob([toCsv(sorted, ORDER_LOG_CSV_COLUMNS)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "order-log.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex justify-end">
        <Button variant="outline" size="sm" onClick={exportCsv}>
          <DownloadIcon /> Export CSV
        </Button>
      </div>
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full border-collapse text-sm">
          <thead className="bg-muted/60">
            <tr>
              {COLUMNS.map((c) => {
                const active = sort.key === c.key;
                return (
                  <th
                    key={c.key}
                    aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}
                    className={cn("border-b border-r px-3 py-2 font-medium last:border-r-0", c.align === "right" ? "text-right" : "text-left")}
                  >
                    <button
                      className={cn("inline-flex items-center gap-1 hover:text-foreground", active ? "text-foreground" : "text-muted-foreground")}
                      onClick={() => setSort((s) => ({ key: c.key, dir: s.key === c.key && s.dir === "asc" ? "desc" : "asc" }))}
                    >
                      {c.label}
                      {active && (sort.dir === "asc" ? <ArrowUpIcon className="size-3" /> : <ArrowDownIcon className="size-3" />)}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {sorted.map((r) => (
              <tr key={r.id} className="even:bg-muted/20">
                <td className="border-b border-r px-3 py-1.5 whitespace-nowrap">{formatDate(r.order_date)}</td>
                <td className="border-b border-r px-3 py-1.5">
                  <Link href={`/crm/${r.customer_id}`} className="hover:underline">
                    {r.customer_name}
                  </Link>
                </td>
                <td className="border-b border-r px-3 py-1.5">{r.customer_po_number}</td>
                <td className="border-b border-r px-3 py-1.5">
                  <Link href={`/erp/${r.so_number}`} className="font-mono text-primary hover:underline">
                    {r.so_number}
                  </Link>
                </td>
                <td className="border-b border-r px-3 py-1.5 text-right tabular-nums">{formatCad(r.subtotal)}</td>
                <td className="border-b border-r px-3 py-1.5 whitespace-nowrap">{formatDate(r.required_date)}</td>
                <td className="border-b px-3 py-1.5 text-muted-foreground">{r.approved_by_email ?? "-"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
