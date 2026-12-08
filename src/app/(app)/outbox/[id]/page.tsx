import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { RetryEmailButton } from "@/components/systems/retry-email-button";
import { Detail, EmailStatusBadge, Loading, PageShell } from "@/components/systems/page-shell";
import { requirePageUser } from "@/lib/auth/server";
import { formatCalgaryDateTime } from "@/lib/intake/format";
import { UUID } from "@/lib/review/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export default function EmailPage({ params }: PageProps<"/outbox/[id]">) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto w-full max-w-6xl px-4 py-6">
          <Loading />
        </div>
      }
    >
      <Email params={params} />
    </Suspense>
  );
}

async function Email({ params }: { params: Promise<{ id: string }> }) {
  await requirePageUser();
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const supabase = await createSupabaseServerClient();
  const { data: e } = await supabase.from("outbox_emails").select("*, erp_sales_orders(so_number)").eq("id", id).maybeSingle();
  if (!e) notFound();

  return (
    <PageShell
      back={{ href: "/outbox", label: "Sent emails" }}
      title={e.subject}
      description={`Created ${formatCalgaryDateTime(e.created_at)} (Calgary time).`}
      actions={e.status === "failed" && e.intake_document_id ? <RetryEmailButton documentId={e.intake_document_id} /> : undefined}
    >
      <section className="rounded-lg border p-4">
        <dl className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <Detail label="Status">
            <EmailStatusBadge status={e.status} />
          </Detail>
          <Detail label="Sent to">{e.actual_to}</Detail>
          <Detail label="Originally to">{e.original_to}</Detail>
          <Detail label="From">{e.from_address}</Detail>
          <Detail label="Sent at">{e.sent_at ? formatCalgaryDateTime(e.sent_at) : "-"}</Detail>
          <Detail label="Attempts">{e.attempts}</Detail>
          <Detail label="Provider ID">
            <span className="font-mono text-xs">{e.provider_id ?? "-"}</span>
          </Detail>
          <Detail label="Order">
            {e.erp_sales_orders?.so_number ? (
              <Link href={`/erp/${e.erp_sales_orders.so_number}`} className="font-mono text-primary hover:underline">
                {e.erp_sales_orders.so_number}
              </Link>
            ) : (
              "-"
            )}
          </Detail>
          {e.error && (
            <Detail label="Error" className="col-span-full">
              <span className="text-red-700">{e.error}</span>
            </Detail>
          )}
        </dl>
      </section>

      <section className="rounded-lg border">
        <div className="border-b px-4 py-2 text-xs text-muted-foreground">
          As the customer would receive it ({e.language === "fr" ? "French" : "English"}). The demo copy that was actually sent has one
          extra line at the top naming the original recipient.
        </div>
        <div className="px-4 py-3 text-sm">
          <p className="mb-3 font-medium">{e.subject}</p>
          <pre className="font-sans text-sm leading-relaxed whitespace-pre-wrap">{e.body}</pre>
        </div>
      </section>
    </PageShell>
  );
}
