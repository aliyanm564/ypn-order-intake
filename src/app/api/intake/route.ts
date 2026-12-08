import { requireUser } from "@/lib/auth/server";
import { toInboxRow } from "@/lib/intake/inbox";
import { logActivity } from "@/lib/intake/server";
import { staleErrorMessage } from "@/lib/intake/status";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const LIST_LIMIT = 200;

/** Inbox list, newest first. Also moves stuck rows (received / extracting too long) to error. */
export async function GET() {
  const user = await requireUser();
  if (user instanceof Response) return user;

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("intake_documents")
    .select("id, received_at, original_filename, po_number, status, error_message, flags, acknowledged_flags, validated_json, erp_sales_orders(so_number)")
    .order("received_at", { ascending: false })
    .limit(LIST_LIMIT);
  if (error) return Response.json({ error: "Could not load the inbox." }, { status: 500 });

  const rows = data ?? [];
  await sweepStale(rows);
  return Response.json({ rows: rows.map(toInboxRow) });
}

/**
 * A row stays "received" if the upload never finished, and "extracting" if
 * the process function was killed. Neither may sit there forever: after the
 * timeout it becomes "error" (with Retry). Mutates `rows` to match.
 */
async function sweepStale(rows: { id: string; status: string; received_at: string; error_message: string | null }[]) {
  const candidates = rows.filter((r) => r.status === "received" || r.status === "extracting");
  if (candidates.length === 0) return;

  const admin = createSupabaseAdminClient();
  const extractingIds = candidates.filter((r) => r.status === "extracting").map((r) => r.id);
  const startedAt = new Map<string, Date>();
  if (extractingIds.length > 0) {
    const { data } = await admin
      .from("activity_log")
      .select("intake_document_id, at")
      .eq("action", "extraction_started")
      .in("intake_document_id", extractingIds)
      .order("at", { ascending: false });
    for (const entry of data ?? []) {
      if (entry.intake_document_id && !startedAt.has(entry.intake_document_id)) {
        startedAt.set(entry.intake_document_id, new Date(entry.at));
      }
    }
  }

  const now = new Date();
  for (const row of candidates) {
    const since = row.status === "received" ? new Date(row.received_at) : (startedAt.get(row.id) ?? null);
    const message = staleErrorMessage(row.status, since, now);
    if (!message) continue;
    // Conditional on the status, so a row that just moved on is left alone.
    const { data: updated } = await admin
      .from("intake_documents")
      .update({ status: "error", error_message: message })
      .eq("id", row.id)
      .eq("status", row.status)
      .select("id")
      .maybeSingle();
    if (!updated) continue;
    row.status = "error";
    row.error_message = message;
    try {
      await logActivity("extraction_failed", row.id, { id: null, email: null }, { error: message, reason: "stale" });
    } catch (err) {
      console.error(`stale sweep log failed for ${row.id}:`, (err as Error).message);
    }
  }
}
