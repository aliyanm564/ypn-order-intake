import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";

import { StatusBadge } from "@/components/intake/status-badge";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getCurrentUser } from "@/lib/auth/server";
import { formatCalgaryTime } from "@/lib/intake/format";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { Flag } from "@/lib/validation";

/**
 * PLACEHOLDER: Phase 5 replaces this page with the real review screen
 * (editable fields, live re-validation, acknowledge, Approve / Reject).
 * For now it only shows what processing produced.
 */
export default function ReviewPage({ params }: PageProps<"/review/[id]">) {
  return (
    <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
      <ReviewPlaceholder params={params} />
    </Suspense>
  );
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function ReviewPlaceholder({ params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const { id } = await params;
  if (!UUID.test(id)) notFound();

  const supabase = await createSupabaseServerClient();
  const { data: doc } = await supabase
    .from("intake_documents")
    .select("id, original_filename, status, received_at, error_message, flags, validated_json")
    .eq("id", id)
    .maybeSingle();
  if (!doc) notFound();

  const flags = (Array.isArray(doc.flags) ? doc.flags : []) as Flag[];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center gap-3">
        <Link href="/" className="text-sm text-muted-foreground hover:text-foreground">
          ← Inbox
        </Link>
      </div>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-3">
            {doc.original_filename ?? "Document"} <StatusBadge status={doc.status} />
          </CardTitle>
          <p className="text-sm text-muted-foreground">Received {formatCalgaryTime(doc.received_at)} (Calgary time)</p>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 text-sm">
          <p className="rounded-md bg-muted px-3 py-2 text-muted-foreground">
            The full review screen (edit, acknowledge, approve) comes in the next phase.
          </p>
          {doc.error_message && <p className="text-red-700">{doc.error_message}</p>}
          <section>
            <h2 className="mb-2 font-medium">Flags</h2>
            {flags.length === 0 ? (
              <p className="text-muted-foreground">No flags.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {flags.map((f, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <Badge
                      className={
                        f.severity === "blocking"
                          ? "border-transparent bg-red-600 text-white"
                          : "border-transparent bg-amber-100 text-amber-900"
                      }
                    >
                      {f.code}
                      {f.line ? ` · line ${f.line}` : ""}
                    </Badge>
                    <span>{f.message}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section>
            <h2 className="mb-2 font-medium">Validated data</h2>
            {doc.validated_json ? (
              <pre className="max-h-[32rem] overflow-auto rounded-md border bg-muted/40 p-3 text-xs">
                {JSON.stringify(doc.validated_json, null, 2)}
              </pre>
            ) : (
              <p className="text-muted-foreground">Not processed yet.</p>
            )}
          </section>
        </CardContent>
      </Card>
    </div>
  );
}
