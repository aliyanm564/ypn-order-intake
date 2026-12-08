import "server-only";

import { Resend } from "resend";

import type { Json } from "@/lib/database.types";
import { getServerEnv } from "@/lib/env.server";
import { logActivity } from "@/lib/intake/server";
import { emailDraftSchema, keepMatchingAcks, storedCurrent, storedExtraction } from "@/lib/review/save";
import { loadReviewRow } from "@/lib/review/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { approvalBlockers, validateOrder } from "@/lib/validation";
import { loadRefData } from "@/lib/validation/load-ref-data";

import { demoSentBody, resolveRecipient } from "./helpers";
import { type ApprovalActor, type ApprovalEnv, buildApprovalPayload, PayloadError } from "./payload";
import { type ApprovalReceipt, buildReceipt } from "./receipt";

export const CUSTOMER_FOLDERS_BUCKET = "customer-folders";
const INTAKE_BUCKET = "intake";

export type ApproveOptions = {
  /** Overrides for env values (the DB test script redirects to delivered@resend.dev). */
  env?: Partial<ApprovalEnv>;
  /** false: leave the outbox row pending instead of calling Resend. Default true. */
  sendEmail?: boolean;
};

export type ApproveResult =
  | { kind: "approved"; receipt: ApprovalReceipt; alreadyApproved: boolean }
  | { kind: "blocked"; blockers: string[] }
  | { kind: "duplicate"; message: string }
  | { kind: "conflict"; message: string }
  | { kind: "not_found" };

function envFor(options: ApproveOptions): ApprovalEnv & { RESEND_API_KEY: string } {
  const env = getServerEnv();
  return {
    DEMO_REDIRECT_ALL_EMAIL_TO: options.env?.DEMO_REDIRECT_ALL_EMAIL_TO ?? env.DEMO_REDIRECT_ALL_EMAIL_TO,
    RESEND_FROM_EMAIL: options.env?.RESEND_FROM_EMAIL ?? env.RESEND_FROM_EMAIL,
    RESEND_API_KEY: env.RESEND_API_KEY,
  };
}

/** Logging must never undo an approval that already committed. */
async function safeLog(action: string, documentId: string, actor: ApprovalActor, details: Record<string, unknown>) {
  try {
    await logActivity(action, documentId, actor, details);
  } catch (err) {
    console.error(`activity log (${action}) failed for ${documentId}:`, (err as Error).message);
  }
}

// ---------------------------------------------------------------------------
// Approve
// ---------------------------------------------------------------------------

/**
 * Re-validates on the server, reserves an SO number, and runs approve_order()
 * (one transaction across every mock system). Then files the PDF and sends
 * the email (completeApproval). Safe to call twice: an approved document
 * returns its stored receipt.
 */
export async function approveDocument(id: string, actor: ApprovalActor, options: ApproveOptions = {}): Promise<ApproveResult> {
  const row = await loadReviewRow(id);
  if (!row) return { kind: "not_found" };

  if (row.status === "approved") {
    const receipt = await loadReceipt(id);
    if (receipt) return { kind: "approved", receipt, alreadyApproved: true };
  }
  if (row.status !== "needs_review") {
    return { kind: "conflict", message: `This document is ${row.status.replace("_", " ")} and can't be approved.` };
  }

  const extracted = storedExtraction(row);
  if (!extracted) return { kind: "conflict", message: "This document has no extraction to approve." };

  // Never trust the browser: validate again with fresh reference data.
  const refData = await loadRefData({ excludeDocumentId: id });
  const validated = validateOrder({ extracted, current: storedCurrent(row, extracted), refData, documentId: id });
  const acks = keepMatchingAcks(validated.flags, Array.isArray(row.acknowledged_flags) ? (row.acknowledged_flags as string[]) : []);
  const blockers = approvalBlockers(validated, acks);
  if (blockers.length > 0) return { kind: "blocked", blockers };

  const env = envFor(options);
  const db = createSupabaseAdminClient();

  const { data: soNumber, error: soError } = await db.rpc("next_so_number");
  if (soError || !soNumber) throw new Error(`Could not reserve an SO number: ${soError?.message ?? "empty result"}`);

  const draft = emailDraftSchema.safeParse(row.email_draft);
  let payload;
  try {
    payload = buildApprovalPayload(validated, draft.success ? draft.data : null, actor, { id, extracted, acknowledgedKeys: acks }, soNumber, env);
  } catch (err) {
    if (err instanceof PayloadError) return { kind: "blocked", blockers: [err.message] };
    throw err;
  }

  const { data, error } = await db.rpc("approve_order", { payload: payload as unknown as Json });
  if (error) {
    const message = error.message ?? "";
    if (message.startsWith("DUPLICATE_PO:")) {
      return {
        kind: "duplicate",
        message: `PO ${payload.order.customer_po_number} from ${payload.order.customer_name} is already in the ERP. Reject this document.`,
      };
    }
    if (message.startsWith("NOT_REVIEWABLE:")) return { kind: "conflict", message: message.replace(/^NOT_REVIEWABLE:\s*/, "") };
    throw new Error(`approve_order failed: ${message}`);
  }
  const result = data as { already_approved?: boolean } | null;

  const receipt = await completeApproval(id, actor, options);
  if (!receipt) throw new Error("Approved, but the receipt could not be loaded.");
  return { kind: "approved", receipt, alreadyApproved: result?.already_approved === true };
}

// ---------------------------------------------------------------------------
// After commit: file the PDF, send the email (also the Retry path)
// ---------------------------------------------------------------------------

/**
 * Runs the post-commit steps that aren't done yet: copy the PDF into the
 * customer folder, send the confirmation email. A finished step is never
 * repeated. Returns the receipt (null if the document isn't approved).
 */
export async function completeApproval(id: string, actor: ApprovalActor, options: ApproveOptions = {}): Promise<ApprovalReceipt | null> {
  const db = createSupabaseAdminClient();
  const { data: doc } = await db.from("intake_documents").select("id, status, pdf_path").eq("id", id).maybeSingle();
  if (!doc || doc.status !== "approved") return null;

  await fileFolderCopies(id, doc.pdf_path, actor);
  if (options.sendEmail !== false) await sendPendingEmails(id, actor, options);
  return loadReceipt(id);
}

async function fileFolderCopies(id: string, pdfPath: string | null, actor: ApprovalActor) {
  const db = createSupabaseAdminClient();
  const { data: files } = await db
    .from("customer_folder_files")
    .select("id, storage_bucket, storage_path, folder, file_name")
    .eq("intake_document_id", id)
    .is("copied_at", null);

  for (const file of files ?? []) {
    const display = `${file.folder}/${file.file_name}`;
    let error: string | null = null;
    if (!pdfPath) error = "The original PDF is missing.";
    else {
      const { error: copyError } = await db.storage
        .from(INTAKE_BUCKET)
        .copy(pdfPath, file.storage_path, { destinationBucket: file.storage_bucket });
      // A copy that landed earlier (but wasn't recorded) counts as done.
      if (copyError && !/already exists/i.test(copyError.message)) error = copyError.message;
    }

    if (error) {
      await safeLog("pdf_filing_failed", id, actor, { path: display, storage_path: file.storage_path, error });
      continue;
    }
    await db.from("customer_folder_files").update({ copied_at: new Date().toISOString() }).eq("id", file.id).is("copied_at", null);
    await safeLog("pdf_filed", id, actor, { path: display, storage_bucket: file.storage_bucket, storage_path: file.storage_path });
  }
}

async function sendPendingEmails(id: string, actor: ApprovalActor, options: ApproveOptions) {
  const db = createSupabaseAdminClient();
  const env = envFor(options);
  const { data: rows } = await db
    .from("outbox_emails")
    .select("id, sales_order_id, original_to, actual_to, from_address, subject, body, attempts, status")
    .eq("intake_document_id", id)
    .neq("status", "sent");

  for (const row of rows ?? []) {
    // Claim the attempt, so two concurrent retries can't both send (the idempotency key backs this up).
    const { data: claimed } = await db
      .from("outbox_emails")
      .update({ attempts: row.attempts + 1 })
      .eq("id", row.id)
      .eq("attempts", row.attempts)
      .neq("status", "sent")
      .select("id")
      .maybeSingle();
    if (!claimed) continue;

    // Demo rule: always the redirect address, never the customer's.
    let to: string;
    let sendError: string | null = null;
    let providerId: string | null = null;
    try {
      to = resolveRecipient(row.original_to, env).actualTo;
      const resend = new Resend(env.RESEND_API_KEY);
      const { data, error } = await resend.emails.send(
        {
          from: row.from_address || env.RESEND_FROM_EMAIL || "Prairieforge Orders <onboarding@resend.dev>",
          to,
          subject: row.subject,
          text: demoSentBody(row.body, row.original_to),
        },
        { idempotencyKey: row.id },
      );
      if (error) sendError = error.message;
      else providerId = data?.id ?? null;
    } catch (err) {
      to = row.actual_to;
      sendError = (err as Error).message;
    }

    if (sendError) {
      await db.from("outbox_emails").update({ status: "failed", error: sendError.slice(0, 1000) }).eq("id", row.id);
      await safeLog("confirmation_failed", id, actor, { outbox_email_id: row.id, to, error: sendError.slice(0, 500) });
      continue;
    }

    await db
      .from("outbox_emails")
      .update({ status: "sent", provider_id: providerId, sent_at: new Date().toISOString(), error: null, actual_to: to })
      .eq("id", row.id);

    const { data: erp } = await db.from("erp_sales_orders").select("id, customer_id, so_number").eq("intake_document_id", id).maybeSingle();
    if (erp) {
      const { error: crmError } = await db.from("crm_activity").insert({
        customer_id: erp.customer_id,
        intake_document_id: id,
        sales_order_id: erp.id,
        activity_type: "confirmation_sent",
        summary: `Confirmation for ${erp.so_number} emailed to ${to} (demo redirect; originally ${row.original_to})`,
        created_by: actor.id,
      });
      if (crmError) console.error(`crm confirmation_sent insert failed for ${id}: ${crmError.message}`);
    }
    await safeLog("confirmation_sent", id, actor, { outbox_email_id: row.id, to, original_to: row.original_to, provider_id: providerId });
  }
}

// ---------------------------------------------------------------------------
// Receipt
// ---------------------------------------------------------------------------

export async function loadReceipt(id: string): Promise<ApprovalReceipt | null> {
  const db = createSupabaseAdminClient();
  const [doc, erp, crm, orderLog, folder, folderFail, outbox, audit] = await Promise.all([
    db.from("intake_documents").select("approved_at").eq("id", id).maybeSingle(),
    db.from("erp_sales_orders").select("so_number, customer_id, customers(name)").eq("intake_document_id", id).maybeSingle(),
    db.from("crm_activity").select("activity_type").eq("intake_document_id", id),
    db.from("order_log").select("approved_by_email").eq("intake_document_id", id).maybeSingle(),
    db.from("customer_folder_files").select("folder, file_name, copied_at").eq("intake_document_id", id).order("created_at").limit(1).maybeSingle(),
    db.from("activity_log").select("details").eq("intake_document_id", id).eq("action", "pdf_filing_failed").order("id", { ascending: false }).limit(1).maybeSingle(),
    db.from("outbox_emails").select("id, status, actual_to, original_to, error").eq("intake_document_id", id).order("created_at").limit(1).maybeSingle(),
    db.from("activity_log").select("actor_email").eq("intake_document_id", id).eq("action", "order_approved").order("id").limit(1).maybeSingle(),
  ]);

  return buildReceipt({
    documentId: id,
    approvedAt: doc.data?.approved_at ?? null,
    erp: erp.data ? { so_number: erp.data.so_number, customer_id: erp.data.customer_id } : null,
    customerName: erp.data?.customers?.name ?? null,
    crm: crm.data ?? [],
    orderLog: orderLog.data ?? null,
    folder: folder.data ?? null,
    folderError: ((folderFail.data?.details as { error?: string } | undefined)?.error as string | undefined) ?? null,
    outbox: outbox.data ?? null,
    audit: audit.data ?? null,
  });
}
