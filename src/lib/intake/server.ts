import "server-only";

import { createHash } from "node:crypto";

import { getServerEnv } from "@/lib/env.server";
import { extractPurchaseOrder } from "@/lib/extraction/extract";
import type { Database, Json } from "@/lib/database.types";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { loadRefData } from "@/lib/validation/load-ref-data";

import type { Actor, ProcessDeps } from "./process";
import { PROCESSABLE_STATUSES } from "./status";

/** Private bucket that holds uploaded PDFs until approval. */
export const INTAKE_BUCKET = "intake";

/**
 * Time budget for the AI call inside the process route (maxDuration 60s),
 * leaving room for the download, validation and database writes.
 */
export const EXTRACTION_BUDGET_MS = 40_000;

/** Appends to the hash-chained activity log. */
export async function logActivity(
  action: string,
  intakeDocumentId: string | null,
  actor: Actor,
  details: Record<string, unknown>,
): Promise<void> {
  const { error } = await createSupabaseAdminClient()
    .from("activity_log")
    .insert({
      action,
      intake_document_id: intakeDocumentId,
      actor_id: actor.id,
      actor_email: actor.email,
      details: details as NonNullable<Json>,
    });
  if (error) throw new Error(`activity_log insert failed: ${error.message}`);
}

/** Real dependencies for processDocument. Writes only intake_documents, activity_log and ai_calls. */
export function createProcessDeps(): ProcessDeps {
  const db = createSupabaseAdminClient();

  return {
    async claim(documentId) {
      const { data, error } = await db
        .from("intake_documents")
        .update({ status: "extracting", error_message: null })
        .eq("id", documentId)
        .in("status", [...PROCESSABLE_STATUSES])
        .select("id, pdf_path, original_filename")
        .maybeSingle();
      if (error) throw new Error(`claim failed: ${error.message}`);
      return data;
    },

    async downloadPdf(path) {
      const { data, error } = await db.storage.from(INTAKE_BUCKET).download(path);
      if (error || !data) throw new Error(`download failed: ${error?.message ?? "no data"}`);
      return new Uint8Array(await data.arrayBuffer());
    },

    sha256(bytes) {
      return createHash("sha256").update(bytes).digest("hex");
    },

    async findBySha(sha256, excludeDocumentId) {
      const { data, error } = await db
        .from("intake_documents")
        .select("id, file_sha256, extracted_json")
        .eq("file_sha256", sha256)
        .neq("id", excludeDocumentId)
        .not("extracted_json", "is", null)
        .order("received_at", { ascending: true })
        .limit(5);
      if (error) throw new Error(`reuse lookup failed: ${error.message}`);
      return data ?? [];
    },

    async countAiCallsSince(since) {
      const { count, error } = await db
        .from("ai_calls")
        .select("id", { count: "exact", head: true })
        .gte("at", since.toISOString());
      if (error) throw new Error(`ai_calls count failed: ${error.message}`);
      return count ?? 0;
    },

    dailyLimit: getServerEnv().DAILY_AI_CALL_LIMIT,

    now: () => new Date(),

    async extract(pdf, documentId) {
      const result = await extractPurchaseOrder(Buffer.from(pdf), {
        intakeDocumentId: documentId,
        timeoutMs: EXTRACTION_BUDGET_MS,
      });
      return { data: result.data, model: result.model };
    },

    loadRefData: (excludeDocumentId) => loadRefData({ excludeDocumentId }),

    async update(documentId, patch) {
      const { error } = await db
        .from("intake_documents")
        .update(patch as unknown as Database["public"]["Tables"]["intake_documents"]["Update"])
        .eq("id", documentId);
      if (error) throw new Error(`update failed: ${error.message}`);
    },

    log: logActivity,
  };
}
