import Link from "next/link";
import { Suspense } from "react";

import { CapNote, capped, EmptyState, LIST_CAP, Loading, PageShell } from "@/components/systems/page-shell";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requirePageUser } from "@/lib/auth/server";
import { formatCalgaryTime } from "@/lib/intake/format";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata = { title: "Customers (CRM) · Prairieforge Order Intake" };

export default function CrmPage() {
  return (
    <PageShell
      title="Customers (CRM)"
      description="This stands in for Prairieforge's CRM: the customer list and what happened with each customer. Approve adds activity and new customers here."
    >
      <Suspense fallback={<Loading />}>
        <Customers />
      </Suspense>
    </PageShell>
  );
}

async function Customers() {
  await requirePageUser();
  const supabase = await createSupabaseServerClient();
  const [{ data }, { data: activity }] = await Promise.all([
    supabase
      .from("customers")
      .select("customer_id, name, province, buyer_name, buyer_email, payment_terms, tax_label, source")
      .order("customer_id")
      .limit(LIST_CAP + 1),
    supabase.from("crm_activity").select("customer_id, occurred_at").order("occurred_at", { ascending: false }).limit(2000),
  ]);
  const { rows, more } = capped(data);

  const last = new Map<string, string>();
  for (const a of activity ?? []) if (!last.has(a.customer_id)) last.set(a.customer_id, a.occurred_at);

  if (rows.length === 0) return <EmptyState>No customers. Run the seed migration to load the demo customers.</EmptyState>;
  return (
    <>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>ID</TableHead>
            <TableHead>Name</TableHead>
            <TableHead>Prov.</TableHead>
            <TableHead>Buyer</TableHead>
            <TableHead>Terms</TableHead>
            <TableHead>Tax</TableHead>
            <TableHead>Last activity</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((c) => (
            <TableRow key={c.customer_id}>
              <TableCell className="font-mono text-xs">{c.customer_id}</TableCell>
              <TableCell>
                <Link href={`/crm/${c.customer_id}`} className="text-primary hover:underline">
                  {c.name}
                </Link>
                {c.source === "intake" && (
                  <Badge className="ml-2 border-transparent bg-blue-50 text-blue-800">New from PO</Badge>
                )}
              </TableCell>
              <TableCell>{c.province ?? "-"}</TableCell>
              <TableCell>
                {c.buyer_name ?? "-"}
                {c.buyer_email && <span className="block text-xs text-muted-foreground">{c.buyer_email}</span>}
              </TableCell>
              <TableCell>{c.payment_terms ?? "-"}</TableCell>
              <TableCell className="whitespace-nowrap">{c.tax_label}</TableCell>
              <TableCell className="whitespace-nowrap text-muted-foreground">
                {last.has(c.customer_id) ? formatCalgaryTime(last.get(c.customer_id)!) : "None yet"}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {more && <CapNote shown={LIST_CAP} />}
    </>
  );
}
