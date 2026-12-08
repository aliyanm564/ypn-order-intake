import { completeApproval } from "@/lib/approve/server";
import { requireUser } from "@/lib/auth/server";
import { UUID } from "@/lib/review/server";

export const maxDuration = 60;

/** Retry: re-runs the post-commit steps not done yet (PDF filing, email). Never repeats a finished one. */
export async function POST(_request: Request, ctx: RouteContext<"/api/intake/[id]/complete-approval">) {
  const user = await requireUser();
  if (user instanceof Response) return user;
  const { id } = await ctx.params;
  if (!UUID.test(id)) return Response.json({ error: "Unknown document." }, { status: 404 });

  const receipt = await completeApproval(id, { id: user.id, email: user.email ?? null });
  if (!receipt) return Response.json({ error: "Only approved documents can be completed." }, { status: 409 });
  return Response.json({ receipt });
}
