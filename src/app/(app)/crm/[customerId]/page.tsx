import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { capped, Detail, EmptyState, LIST_CAP, Loading, PageShell } from "@/components/systems/page-shell";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requirePageUser } from "@/lib/auth/server";
import { formatCadValue, formatCalgaryDateTime, formatCalgaryTime, formatDate } from "@/lib/intake/format";
import { crmActivityLabel } from "@/lib/systems/labels";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";

export default function CustomerPage({ params }: PageProps<"/crm/[customerId]">) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto w-full max-w-6xl px-4 py-6">
          <Loading />
        </div>
      }
    >
      <Customer params={params} />
    </Suspense>
  );
}

const DOT: Record<string, string> = {
  po_received: "bg-primary",
  customer_created: "bg-blue-400",
  confirmation_sent: "bg-green-600",
  note: "bg-slate-400",
};

async function Customer({ params }: { params: Promise<{ customerId: string }> }) {
  await requirePageUser();
  const id = decodeURIComponent((await params).customerId);
  const supabase = await createSupabaseServerClient();
  const [{ data: c }, { data: activity }, { data: orders }] = await Promise.all([
    supabase.from("customers").select("*").eq("customer_id", id).maybeSingle(),
    supabase
      .from("crm_activity")
      .select("id, activity_type, summary, amount, occurred_at, intake_document_id, erp_sales_orders(so_number)")
      .eq("customer_id", id)
      .order("occurred_at", { ascending: false })
      .limit(LIST_CAP + 1),
    supabase
      .from("erp_sales_orders")
      .select("so_number, created_at, customer_po_number, total, required_date")
      .eq("customer_id", id)
      .order("created_at", { ascending: false })
      .limit(LIST_CAP + 1),
  ]);
  if (!c) notFound();
  const timeline = capped(activity);
  const so = capped(orders);

  return (
    <PageShell
      back={{ href: "/crm", label: "Customers" }}
      title={
        <span className="flex items-center gap-2">
          {c.name} <span className="font-mono text-sm font-normal text-muted-foreground">{c.customer_id}</span>
          {c.source === "intake" && <Badge className="border-transparent bg-blue-50 text-blue-800">New from PO</Badge>}
        </span>
      }
      description={c.source === "intake" ? `Created from a purchase order on ${formatCalgaryDateTime(c.created_at)}.` : "Customer record from the CRM."}
    >
      <section className="rounded-lg border p-4">
        <dl className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <Detail label="Buyer">{c.buyer_name}</Detail>
          <Detail label="Email">{c.buyer_email}</Detail>
          <Detail label="Phone">{c.buyer_phone}</Detail>
          <Detail label="Terms">{c.payment_terms}</Detail>
          <Detail label="Address" className="col-span-2">
            {c.address}
          </Detail>
          <Detail label="City / province">{[c.city, c.province].filter(Boolean).join(", ") || "-"}</Detail>
          <Detail label="Tax">{c.tax_label}</Detail>
          <Detail label="Folder" className="col-span-2">
            <Link href={`/folders#${c.customer_id}`} className="font-mono text-xs text-primary hover:underline">
              {c.folder}
            </Link>
          </Detail>
        </dl>
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <section>
          <h2 className="mb-3 text-sm font-semibold">Activity</h2>
          {timeline.rows.length === 0 ? (
            <EmptyState>No activity yet. Approving a PO from this customer adds an entry here.</EmptyState>
          ) : (
            <ol className="relative flex flex-col gap-4 border-l pl-5">
              {timeline.rows.map((a) => (
                <li key={a.id} className="relative text-sm">
                  <span className={cn("absolute top-1.5 -left-[25px] size-2.5 rounded-full ring-4 ring-background", DOT[a.activity_type] ?? DOT.note)} />
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span className="font-medium">{crmActivityLabel(a.activity_type)}</span>
                    <span className="text-xs text-muted-foreground">{formatCalgaryTime(a.occurred_at)}</span>
                  </div>
                  <p className="text-muted-foreground">{a.summary}</p>
                  {a.erp_sales_orders?.so_number && (
                    <Link href={`/erp/${a.erp_sales_orders.so_number}`} className="text-xs text-primary hover:underline">
                      {a.erp_sales_orders.so_number}
                    </Link>
                  )}
                </li>
              ))}
            </ol>
          )}
        </section>

        <section>
          <h2 className="mb-3 text-sm font-semibold">Sales orders</h2>
          {so.rows.length === 0 ? (
            <EmptyState>No sales orders for this customer yet.</EmptyState>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>SO</TableHead>
                  <TableHead>PO</TableHead>
                  <TableHead>Required</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {so.rows.map((o) => (
                  <TableRow key={o.so_number}>
                    <TableCell>
                      <Link href={`/erp/${o.so_number}`} className="font-mono text-primary hover:underline">
                        {o.so_number}
                      </Link>
                    </TableCell>
                    <TableCell>{o.customer_po_number}</TableCell>
                    <TableCell className="whitespace-nowrap">{formatDate(o.required_date)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatCadValue(o.total)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </section>
      </div>
    </PageShell>
  );
}
