import { requireUser } from "@/lib/auth/server";
import { UUID } from "@/lib/review/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const SIGNED_URL_SECONDS = 10 * 60;

/** Opens a filed PDF: redirects to a short-lived signed URL in the customer-folders bucket. */
export async function GET(_request: Request, ctx: RouteContext<"/api/folders/[id]/file">) {
  const user = await requireUser();
  if (user instanceof Response) return user;
  const { id } = await ctx.params;
  if (!UUID.test(id)) return Response.json({ error: "Unknown file." }, { status: 404 });

  // Read with the user's own client, so RLS decides what they may see.
  const supabase = await createSupabaseServerClient();
  const { data: file } = await supabase
    .from("customer_folder_files")
    .select("storage_bucket, storage_path, copied_at")
    .eq("id", id)
    .maybeSingle();
  if (!file) return Response.json({ error: "Unknown file." }, { status: 404 });
  if (!file.copied_at) return Response.json({ error: "Filing is still pending for this PDF." }, { status: 409 });

  const { data, error } = await createSupabaseAdminClient()
    .storage.from(file.storage_bucket)
    .createSignedUrl(file.storage_path, SIGNED_URL_SECONDS);
  if (error || !data) return Response.json({ error: "Could not open the file." }, { status: 404 });
  return Response.redirect(data.signedUrl, 302);
}
