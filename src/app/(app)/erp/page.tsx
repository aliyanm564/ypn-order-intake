import Link from "next/link";
import { Suspense } from "react";

import { CapNote, capped, EmptyState, LIST_CAP, Loading, PageShell } from "@/components/systems/page-shell";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requirePageUser } from "@/lib/auth/server";
import { formatCadValue, formatCalgaryTime, formatDate } from "@/lib/intake/format";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata = { title: "Sales orders (ERP) · Prairieforge Order Intake" };

export default function ErpPage() {
  return (
    <PageShell
      title="Sales orders (ERP)"
      description="This stands in for Prairieforge's ERP. Orders appear here only after someone clicks Approve."
    >
      <Suspense fallback={<Loading />}>
        <SalesOrders />
      </Suspense>
    </PageShell>
  );
}

async function SalesOrders() {
  await requirePageUser();
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("erp_sales_orders")
    .select("so_number, created_at, customer_id, customer_po_number, subtotal, tax, total, required_date, customers(name)")
    .order("created_at", { ascending: false })
    .limit(LIST_CAP + 1);
  const { rows, more } = capped(data);

  if (rows.length === 0) {
    return <EmptyState>No sales orders yet. Approve a purchase order in the Inbox and it will appear here.</EmptyState>;
  }
  return (
    <>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>SO number</TableHead>
            <TableHead>Date</TableHead>
            <TableHead>Customer</TableHead>
            <TableHead>Customer PO</TableHead>
            <TableHead className="text-right">Subtotal</TableHead>
            <TableHead className="text-right">Tax</TableHead>
            <TableHead className="text-right">Total</TableHead>
            <TableHead>Required</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((o) => (
            <TableRow key={o.so_number}>
              <TableCell>
                <Link href={`/erp/${o.so_number}`} className="font-mono text-primary hover:underline">
                  {o.so_number}
                </Link>
              </TableCell>
              <TableCell className="whitespace-nowrap text-muted-foreground">{formatCalgaryTime(o.created_at)}</TableCell>
              <TableCell>
                <Link href={`/crm/${o.customer_id}`} className="hover:underline">
                  {o.customers?.name ?? o.customer_id}
                </Link>
              </TableCell>
              <TableCell>{o.customer_po_number}</TableCell>
              <TableCell className="text-right tabular-nums">{formatCadValue(o.subtotal)}</TableCell>
              <TableCell className="text-right tabular-nums">{formatCadValue(o.tax)}</TableCell>
              <TableCell className="text-right font-medium tabular-nums">{formatCadValue(o.total)}</TableCell>
              <TableCell className="whitespace-nowrap">{formatDate(o.required_date)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {more && <CapNote shown={LIST_CAP} />}
    </>
  );
}
