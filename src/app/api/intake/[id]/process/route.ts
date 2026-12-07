import { requireUser } from "@/lib/auth/server";
import { processDocument } from "@/lib/intake/process";
import { createProcessDeps } from "@/lib/intake/server";

/** The AI call gets a 40s budget inside this limit (see EXTRACTION_BUDGET_MS). */
export const maxDuration = 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Step 2 of an upload, and the Retry button for documents in error:
 * reads the PDF, reuses or runs the AI extraction, validates, and saves the
 * result for review. Writes only intake_documents, activity_log and ai_calls.
 */
export async function POST(_request: Request, ctx: RouteContext<"/api/intake/[id]/process">) {
  const user = await requireUser();
  if (user instanceof Response) return user;

  const { id } = await ctx.params;
  if (!UUID.test(id)) return Response.json({ error: "Unknown document." }, { status: 404 });

  const result = await processDocument(createProcessDeps(), id, { id: user.id, email: user.email ?? null });

  switch (result.outcome) {
    case "needs_review":
      return Response.json({ status: "needs_review", reused: result.reused, flagCount: result.flagCount });
    case "error":
      return Response.json({ status: "error", error: result.error }, { status: 422 });
    case "not_processable":
      return Response.json(
        { error: "This document is already being processed, or doesn't need processing." },
        { status: 409 },
      );
  }
}
