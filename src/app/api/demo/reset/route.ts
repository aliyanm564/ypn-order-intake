import { requireUser } from "@/lib/auth/server";
import { resetDemo } from "@/lib/demo/reset";
import { logActivity } from "@/lib/intake/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const maxDuration = 60;

/**
 * In-app demo reset (Demo menu): empties both buckets and runs reset_demo()
 * (uploads, orders, emails, new customers, AI calls and the audit trail;
 * seed data stays). The fresh audit trail starts with who reset it.
 */
export async function POST(request: Request) {
  const user = await requireUser();
  if (user instanceof Response) return user;

  const body = (await request.json().catch(() => null)) as { confirm?: unknown } | null;
  if (body?.confirm !== "RESET") return Response.json({ error: 'Type RESET to confirm.' }, { status: 400 });

  try {
    const removed = await resetDemo(createSupabaseAdminClient());
    try {
      await logActivity("demo_reset", null, { id: user.id, email: user.email ?? null }, { files_removed: removed });
    } catch (err) {
      console.error(`demo_reset log failed: ${(err as Error).message}`);
    }
    return Response.json({ ok: true, removed });
  } catch (err) {
    console.error(`demo reset failed: ${(err as Error).message}`);
    return Response.json({ error: "The reset failed part-way. Try again." }, { status: 500 });
  }
}
