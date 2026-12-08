import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { Detail, Loading, PageShell } from "@/components/systems/page-shell";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requirePageUser } from "@/lib/auth/server";
import { formatCadValue, formatCalgaryDateTime, formatDate } from "@/lib/intake/format";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export default function SalesOrderPage({ params }: PageProps<"/erp/[soNumber]">) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto w-full max-w-6xl px-4 py-6">
          <Loading />
        </div>
      }
    >
      <SalesOrder params={params} />
    </Suspense>
  );
}

async function SalesOrder({ params }: { params: Promise<{ soNumber: string }> }) {
  await requirePageUser();
  const soNumber = decodeURIComponent((await params).soNumber);
  const supabase = await createSupabaseServerClient();
  const { data: o } = await supabase
    .from("erp_sales_orders")
    .select("*, customers(name), erp_sales_order_lines(*)")
    .eq("so_number", soNumber)
    .maybeSingle();
  if (!o) notFound();

  // The ERP table has no ship-via column; it comes from the approved snapshot on the intake document.
  const { data: snap } = await supabase
    .from("intake_documents")
    .select("ship_via:validated_json->fields->ship_via->>value")
    .eq("id", o.intake_document_id)
    .maybeSingle();
  const shipVia = (snap?.ship_via as string | null | undefined) ?? null;

  const lines = [...(o.erp_sales_order_lines ?? [])].sort((a, b) => a.line_number - b.line_number);
  const shipResolved = o.ship_to_raw !== null && o.ship_to_raw !== o.ship_to;

  return (
    <PageShell
      back={{ href: "/erp", label: "Sales orders" }}
      title={<span className="font-mono">{o.so_number}</span>}
      description={`Sales order for ${o.customers?.name ?? o.customer_id}, created ${formatCalgaryDateTime(o.created_at)} (Calgary time).`}
      actions={
        <div className="flex gap-3 text-sm">
          <Link href={`/review/${o.intake_document_id}`} className="text-primary hover:underline">
            Source document
          </Link>
          <a href={`/api/intake/${o.intake_document_id}/pdf`} target="_blank" rel="noreferrer" className="text-primary hover:underline">
            Original PDF
          </a>
        </div>
      }
    >
      <section className="rounded-lg border p-4">
        <dl className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <Detail label="Customer">
            <Link href={`/crm/${o.customer_id}`} className="text-primary hover:underline">
              {o.customers?.name ?? o.customer_id}
            </Link>{" "}
            <span className="text-muted-foreground">({o.customer_id})</span>
          </Detail>
          <Detail label="Customer PO">{o.customer_po_number}</Detail>
          <Detail label="PO date">{formatDate(o.po_date)}</Detail>
          <Detail label="Required date">
            {formatDate(o.required_date)}
            {o.required_date_raw && o.required_date_raw !== o.required_date && (
              <span className="block text-xs text-muted-foreground">Printed: “{o.required_date_raw}”</span>
            )}
          </Detail>
          <Detail label="Buyer">
            {o.buyer_name ?? "-"}
            {o.buyer_email && <span className="block text-xs text-muted-foreground">{o.buyer_email}</span>}
          </Detail>
          <Detail label="Terms">{o.payment_terms}</Detail>
          <Detail label="Ship via">{shipVia ?? "-"}</Detail>
          <Detail label="Currency">{o.currency}</Detail>
          <Detail label="Bill to" className="col-span-2">
            {o.bill_to}
          </Detail>
          <Detail label="Ship to" className="col-span-2">
            {o.ship_to}
            {shipResolved && <span className="block text-xs text-muted-foreground">Printed: “{o.ship_to_raw}”</span>}
          </Detail>
        </dl>
      </section>

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-10">#</TableHead>
            <TableHead>Our part</TableHead>
            <TableHead>Customer part</TableHead>
            <TableHead>Description</TableHead>
            <TableHead className="text-right">Qty</TableHead>
            <TableHead>UOM</TableHead>
            <TableHead className="text-right">Unit price</TableHead>
            <TableHead className="text-right">List price</TableHead>
            <TableHead className="text-right">Extended</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {lines.map((l) => (
            <TableRow key={l.line_number}>
              <TableCell className="text-muted-foreground">{l.line_number}</TableCell>
              <TableCell className="font-mono text-xs">{l.our_part_number}</TableCell>
              <TableCell className="font-mono text-xs text-muted-foreground">{l.customer_part_number ?? ""}</TableCell>
              <TableCell>{l.description}</TableCell>
              <TableCell className="text-right tabular-nums">{Number(l.qty)}</TableCell>
              <TableCell>{l.uom}</TableCell>
              <TableCell className="text-right tabular-nums">{formatCadValue(l.unit_price)}</TableCell>
              <TableCell className="text-right tabular-nums text-muted-foreground">{formatCadValue(l.list_price)}</TableCell>
              <TableCell className="text-right tabular-nums">{formatCadValue(l.extended)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      <dl className="ml-auto grid w-full max-w-xs grid-cols-[1fr_auto] gap-x-4 gap-y-1 rounded-lg border p-4 text-sm">
        <dt className="text-muted-foreground">Subtotal</dt>
        <dd className="text-right tabular-nums">{formatCadValue(o.subtotal)}</dd>
        <dt className="text-muted-foreground">{o.tax_label}</dt>
        <dd className="text-right tabular-nums">{formatCadValue(o.tax)}</dd>
        <dt className="border-t pt-1 font-semibold">Total</dt>
        <dd className="border-t pt-1 text-right font-semibold tabular-nums">{formatCadValue(o.total)}</dd>
      </dl>
    </PageShell>
  );
}
