import { approveDocument } from "@/lib/approve/server";
import { requireUser } from "@/lib/auth/server";
import { UUID } from "@/lib/review/server";

export const maxDuration = 60;

/**
 * Approve. The server re-validates, then one database transaction writes the
 * ERP order, CRM activity (and new customer), order log, folder record,
 * outbox email and audit entry. After it commits the PDF is filed and the
 * email sent; failures there show on the receipt with Retry.
 */
export async function POST(_request: Request, ctx: RouteContext<"/api/intake/[id]/approve">) {
  const user = await requireUser();
  if (user instanceof Response) return user;
  const { id } = await ctx.params;
  if (!UUID.test(id)) return Response.json({ error: "Unknown document." }, { status: 404 });

  const result = await approveDocument(id, { id: user.id, email: user.email ?? null });
  switch (result.kind) {
    case "approved":
      return Response.json({ receipt: result.receipt, alreadyApproved: result.alreadyApproved });
    case "blocked":
      return Response.json({ error: "This order can't be approved yet.", blockers: result.blockers }, { status: 409 });
    case "duplicate":
      return Response.json({ error: result.message, duplicate: true }, { status: 409 });
    case "conflict":
      return Response.json({ error: result.message }, { status: 409 });
    case "not_found":
      return Response.json({ error: "Unknown document." }, { status: 404 });
  }
}
