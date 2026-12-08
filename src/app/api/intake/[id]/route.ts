import { loadReceipt } from "@/lib/approve/server";
import { requireUser } from "@/lib/auth/server";
import { getServerEnv } from "@/lib/env.server";
import { planRevalidate, planSave, storedCurrent, storedExtraction } from "@/lib/review/save";
import { loadReviewRow, logActivities, updateIfStatus, UUID } from "@/lib/review/server";
import { loadRefData } from "@/lib/validation/load-ref-data";

type Ctx = RouteContext<"/api/intake/[id]">;

/**
 * Everything the review screen needs. A needs_review document is first
 * re-validated with fresh reference data (duplicates may have changed since
 * upload) and saved if its flags changed. The reference data goes to the
 * browser too, so every edit can be re-validated there right away.
 */
export async function GET(_request: Request, ctx: Ctx) {
  const user = await requireUser();
  if (user instanceof Response) return user;
  const { id } = await ctx.params;
  if (!UUID.test(id)) return Response.json({ error: "Unknown document." }, { status: 404 });

  let row = await loadReviewRow(id);
  if (!row) return Response.json({ error: "Unknown document." }, { status: 404 });

  const refData = await loadRefData({ excludeDocumentId: id });
  let validated = row.validated_json;
  const plan = planRevalidate(row, refData);
  if (plan) {
    validated = plan.validated;
    if (plan.kind === "changed" && (await updateIfStatus(id, "needs_review", plan.patch))) {
      await logActivities(id, { id: null, email: null }, [plan.activity]);
      row = { ...row, ...plan.patch };
    }
  }

  const extracted = storedExtraction(row);
  const receipt = row.status === "approved" ? await loadReceipt(id) : null;
  return Response.json({
    receipt,
    document: {
      id: row.id,
      status: row.status,
      filename: row.original_filename,
      receivedAt: row.received_at,
      errorMessage: row.error_message,
      rejectReason: row.reject_reason,
      rejectedAt: row.rejected_at,
      approvedAt: row.approved_at,
      hasPdf: row.pdf_path !== null,
      extracted,
      current: extracted ? storedCurrent(row, extracted) : null,
      acknowledgedKeys: Array.isArray(row.acknowledged_flags) ? row.acknowledged_flags : [],
      emailDraft: row.email_draft ?? null,
    },
    validated,
    refData,
    demoRedirectTo: getServerEnv().DEMO_REDIRECT_ALL_EMAIL_TO,
  });
}

/** Save: { current, acknowledgedKeys, emailDraft }. The server re-validates; its result is the truth. */
export async function PATCH(request: Request, ctx: Ctx) {
  const user = await requireUser();
  if (user instanceof Response) return user;
  const { id } = await ctx.params;
  if (!UUID.test(id)) return Response.json({ error: "Unknown document." }, { status: 404 });

  const row = await loadReviewRow(id);
  if (!row) return Response.json({ error: "Unknown document." }, { status: 404 });

  const body = await request.json().catch(() => null);
  const plan = planSave(row, body, await loadRefData({ excludeDocumentId: id }));
  if (plan.kind === "conflict") {
    return Response.json({ error: `This document is ${plan.status.replace("_", " ")} and can't be edited.`, status: plan.status }, { status: 409 });
  }
  if (plan.kind === "invalid") return Response.json({ error: plan.error }, { status: 400 });

  if (!(await updateIfStatus(id, "needs_review", plan.patch))) {
    return Response.json({ error: "This document changed status and can't be edited." }, { status: 409 });
  }
  await logActivities(id, { id: user.id, email: user.email ?? null }, plan.activities);

  return Response.json({
    validated: plan.validated,
    acknowledgedKeys: plan.patch.acknowledged_flags,
    current: plan.patch.current_json,
  });
}
