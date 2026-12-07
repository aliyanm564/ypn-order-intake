import { requireUser } from "@/lib/auth/server";
import { isUploadRateLimited, uploadWindowStart } from "@/lib/intake/limits";
import { INTAKE_BUCKET, logActivity } from "@/lib/intake/server";
import { checkUploadRequest } from "@/lib/intake/upload-checks";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

/**
 * Step 1 of an upload: checks the file's type and size, applies the rate
 * limit, creates the intake_documents row and returns a signed upload URL.
 * The browser then uploads straight to Storage; the file never passes
 * through this function (Vercel caps request bodies at 4.5 MB).
 */
export async function POST(request: Request) {
  const user = await requireUser();
  if (user instanceof Response) return user;
  const actor = { id: user.id, email: user.email ?? null };

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const check = checkUploadRequest({ filename: body?.filename, size: body?.size, type: body?.type });
  if (!check.ok) return Response.json({ error: check.error }, { status: 400 });

  const admin = createSupabaseAdminClient();

  const { count, error: countError } = await admin
    .from("activity_log")
    .select("id", { count: "exact", head: true })
    .eq("action", "document_uploaded")
    .eq("actor_id", user.id)
    .gte("at", uploadWindowStart(new Date()).toISOString());
  if (countError) return Response.json({ error: "Could not check the upload limit." }, { status: 500 });
  if (isUploadRateLimited(count ?? 0)) {
    return Response.json({ error: "Upload limit reached (10 every 10 minutes). Wait a few minutes." }, { status: 429 });
  }

  const id = crypto.randomUUID();
  const pdfPath = `${id}.pdf`;

  const { error: insertError } = await admin.from("intake_documents").insert({
    id,
    source: "upload",
    status: "received",
    original_filename: check.filename,
    pdf_path: pdfPath,
  });
  if (insertError) return Response.json({ error: "Could not create the document." }, { status: 500 });

  try {
    await logActivity("document_uploaded", id, actor, { filename: check.filename, size: check.size });
  } catch (err) {
    console.error(`upload-url: ${(err as Error).message}`);
  }

  const { data: signed, error: signError } = await admin.storage.from(INTAKE_BUCKET).createSignedUploadUrl(pdfPath);
  if (signError || !signed) {
    await admin
      .from("intake_documents")
      .update({ status: "error", error_message: "Could not prepare the upload. Upload the file again." })
      .eq("id", id);
    return Response.json({ error: "Could not prepare the upload." }, { status: 500 });
  }

  return Response.json({ id, path: signed.path, token: signed.token });
}
