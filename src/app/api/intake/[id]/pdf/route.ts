import { requireUser } from "@/lib/auth/server";
import { INTAKE_BUCKET } from "@/lib/intake/server";
import { UUID } from "@/lib/review/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const SIGNED_URL_SECONDS = 10 * 60;

/** Redirects to a short-lived signed URL for the document's PDF (private bucket). */
export async function GET(_request: Request, ctx: RouteContext<"/api/intake/[id]/pdf">) {
  const user = await requireUser();
  if (user instanceof Response) return user;
  const { id } = await ctx.params;
  if (!UUID.test(id)) return Response.json({ error: "Unknown document." }, { status: 404 });

  // Read through the user's own client, so RLS decides whether they may see it.
  const supabase = await createSupabaseServerClient();
  const { data: doc } = await supabase.from("intake_documents").select("pdf_path").eq("id", id).maybeSingle();
  if (!doc?.pdf_path) return Response.json({ error: "No PDF for this document." }, { status: 404 });

  const { data, error } = await createSupabaseAdminClient()
    .storage.from(INTAKE_BUCKET)
    .createSignedUrl(doc.pdf_path, SIGNED_URL_SECONDS);
  if (error || !data) return Response.json({ error: "Could not open the PDF." }, { status: 404 });

  return Response.redirect(data.signedUrl, 302);
}
