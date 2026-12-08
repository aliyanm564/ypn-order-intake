import { requireUser } from "@/lib/auth/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

/** Walks the audit trail's hash chain: { valid, rows_checked, first_bad_id?, reason? }. */
export async function GET() {
  const user = await requireUser();
  if (user instanceof Response) return user;

  const { data, error } = await createSupabaseAdminClient().rpc("verify_activity_log_chain");
  if (error) return Response.json({ error: "Could not check the audit trail." }, { status: 500 });
  return Response.json(data);
}
