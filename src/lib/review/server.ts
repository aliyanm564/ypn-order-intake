import "server-only";

import type { Database } from "@/lib/database.types";
import { logActivity } from "@/lib/intake/server";
import type { Actor } from "@/lib/intake/process";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

import type { Activity, ReviewDocument } from "./save";

type IntakeUpdate = Database["public"]["Tables"]["intake_documents"]["Update"];

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const REVIEW_COLUMNS =
  "id, status, original_filename, received_at, pdf_path, error_message, extracted_json, current_json, validated_json, flags, acknowledged_flags, email_draft, reject_reason, rejected_at, approved_at" as const;

export type ReviewRow = ReviewDocument & {
  original_filename: string | null;
  received_at: string;
  pdf_path: string | null;
  error_message: string | null;
  validated_json: unknown;
  reject_reason: string | null;
  rejected_at: string | null;
  approved_at: string | null;
};

export async function loadReviewRow(id: string): Promise<ReviewRow | null> {
  const { data, error } = await createSupabaseAdminClient()
    .from("intake_documents")
    .select(REVIEW_COLUMNS)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`Loading document: ${error.message}`);
  return data;
}

/**
 * Updates the row only if it is still in `expectedStatus` (so a save can't
 * overwrite a document that was just rejected or approved). False if not.
 */
export async function updateIfStatus(id: string, expectedStatus: string | readonly string[], patch: object): Promise<boolean> {
  const statuses = typeof expectedStatus === "string" ? [expectedStatus] : [...expectedStatus];
  const { data, error } = await createSupabaseAdminClient()
    .from("intake_documents")
    .update(patch as IntakeUpdate)
    .eq("id", id)
    .in("status", statuses)
    .select("id")
    .maybeSingle();
  if (error) throw new Error(`Saving document: ${error.message}`);
  return data !== null;
}

/** Writes activity entries in order. A logging failure is reported, not thrown. */
export async function logActivities(documentId: string, actor: Actor, activities: Activity[]): Promise<void> {
  for (const a of activities) {
    try {
      await logActivity(a.action, documentId, actor, a.details);
    } catch (err) {
      console.error(`activity log (${a.action}) failed for ${documentId}:`, (err as Error).message);
    }
  }
}
