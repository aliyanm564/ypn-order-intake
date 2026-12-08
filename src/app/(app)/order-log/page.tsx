import { Suspense } from "react";

import { OrderLogTable } from "@/components/systems/order-log-table";
import { CapNote, capped, EmptyState, LIST_CAP, Loading, PageShell } from "@/components/systems/page-shell";
import { requirePageUser } from "@/lib/auth/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata = { title: "Order log · Prairieforge Order Intake" };

export default function OrderLogPage() {
  return (
    <PageShell
      title="Order log"
      description="This stands in for the order-tracking spreadsheet the office keeps. Approve adds one row per order."
    >
      <Suspense fallback={<Loading />}>
        <OrderLog />
      </Suspense>
    </PageShell>
  );
}

async function OrderLog() {
  await requirePageUser();
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("order_log")
    .select("id, order_date, logged_at, customer_id, customer_name, customer_po_number, so_number, subtotal, required_date, required_date_raw, approved_by_email")
    .order("logged_at", { ascending: false })
    .limit(LIST_CAP + 1);
  const { rows, more } = capped(data);

  if (rows.length === 0) return <EmptyState>The order log is empty. Approve a purchase order in the Inbox and a row will appear here.</EmptyState>;
  return (
    <>
      <OrderLogTable rows={rows.map((r) => ({ ...r, subtotal: Number(r.subtotal) }))} />
      {more && <CapNote shown={LIST_CAP} />}
    </>
  );
}
