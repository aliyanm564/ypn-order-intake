import Link from "next/link";
import { Suspense } from "react";

import { ActivityList } from "@/components/systems/activity-list";
import { IntegrityBadge } from "@/components/systems/integrity-badge";
import { CapNote, capped, EmptyState, LIST_CAP, Loading, PageShell } from "@/components/systems/page-shell";
import { requirePageUser } from "@/lib/auth/server";
import { UUID } from "@/lib/review/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata = { title: "Audit trail · Prairieforge Order Intake" };

export default function ActivityPage({ searchParams }: PageProps<"/activity">) {
  return (
    <PageShell
      title="Audit trail"
      description="Everything people and the system did, in order. Entries can't be changed or deleted, and each one is chained to the one before it."
      actions={<IntegrityBadge />}
    >
      <Suspense fallback={<Loading />}>
        <Activity searchParams={searchParams} />
      </Suspense>
    </PageShell>
  );
}

async function Activity({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requirePageUser();
  const raw = (await searchParams).doc;
  const doc = typeof raw === "string" && UUID.test(raw) ? raw : null;
  const supabase = await createSupabaseServerClient();

  let query = supabase
    .from("activity_log")
    .select("id, at, actor_email, action, intake_document_id, details")
    .order("id", { ascending: false })
    .limit(LIST_CAP + 1);
  if (doc) query = query.eq("intake_document_id", doc);
  const { data } = await query;
  const { rows, more } = capped(data);

  const ids = [...new Set(rows.map((r) => r.intake_document_id).filter((x): x is string => !!x))];
  const { data: docs } = ids.length
    ? await supabase.from("intake_documents").select("id, original_filename, po_number").in("id", ids)
    : { data: [] };
  const docLabels = Object.fromEntries((docs ?? []).map((d) => [d.id, d.po_number ? `PO ${d.po_number}` : (d.original_filename ?? "document")]));

  return (
    <>
      {doc && (
        <div className="flex items-center gap-3 rounded-lg border bg-muted/40 px-3 py-2 text-sm">
          <span>
            Showing entries for <span className="font-medium">{docLabels[doc] ?? "one document"}</span>.
          </span>
          <Link href={`/review/${doc}`} className="text-primary hover:underline">
            Open document
          </Link>
          <Link href="/activity" className="ml-auto text-primary hover:underline">
            Show all
          </Link>
        </div>
      )}
      {rows.length === 0 ? (
        <EmptyState>
          {doc ? "No entries for this document." : "The audit trail is empty. Upload a purchase order in the Inbox and every step will be recorded here."}
        </EmptyState>
      ) : (
        <ActivityList rows={rows} docLabels={docLabels} filtered={doc !== null} />
      )}
      {more && <CapNote shown={LIST_CAP} />}
    </>
  );
}
