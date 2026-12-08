import { requireUser } from "@/lib/auth/server";
import { planReject, REJECTABLE_STATUSES } from "@/lib/review/save";
import { loadReviewRow, logActivities, updateIfStatus, UUID } from "@/lib/review/server";

/** Reject with a reason. Allowed from needs_review or error. Writes only intake_documents and activity_log. */
export async function POST(request: Request, ctx: RouteContext<"/api/intake/[id]/reject">) {
  const user = await requireUser();
  if (user instanceof Response) return user;
  const { id } = await ctx.params;
  if (!UUID.test(id)) return Response.json({ error: "Unknown document." }, { status: 404 });

  const row = await loadReviewRow(id);
  if (!row) return Response.json({ error: "Unknown document." }, { status: 404 });

  const plan = planReject(row.status, await request.json().catch(() => null));
  if (plan.kind === "conflict") {
    return Response.json({ error: `A ${plan.status.replace("_", " ")} document can't be rejected.` }, { status: 409 });
  }
  if (plan.kind === "invalid") return Response.json({ error: plan.error }, { status: 400 });

  const rejectedAt = new Date().toISOString();
  const ok = await updateIfStatus(id, REJECTABLE_STATUSES, {
    status: "rejected",
    rejected_by: user.id,
    rejected_at: rejectedAt,
    reject_reason: plan.reason,
  });
  if (!ok) return Response.json({ error: "This document changed status; reload and try again." }, { status: 409 });

  await logActivities(id, { id: user.id, email: user.email ?? null }, [
    { action: "document_rejected", details: { reason: plan.reason, previous_status: row.status } },
  ]);
  return Response.json({ status: "rejected", rejectedAt, reason: plan.reason });
}
