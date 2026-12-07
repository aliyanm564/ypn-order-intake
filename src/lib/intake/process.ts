import type { PurchaseOrderExtraction } from "@/lib/extraction/schema";
import { validateOrder } from "@/lib/validation";
import type { Flag, RefData, ValidatedOrder } from "@/lib/validation";

import { businessDayStartUtc, isDailyCapReached } from "./limits";
import { decideExtraction, type ReuseCandidate } from "./reuse";
import { isPdfMagic } from "./upload-checks";

/**
 * Processing one uploaded document: read the PDF, reuse or run the AI
 * extraction, validate, and save. All I/O comes in through `deps`, so the
 * flow (and especially "every failure ends in error") is unit-tested
 * without a network. The real deps are in process-deps.ts (server only).
 *
 * It writes only to intake_documents, activity_log and (via extract) ai_calls.
 */

export type Actor = { id: string | null; email: string | null };

export type ClaimedDocument = { id: string; pdf_path: string | null; original_filename: string | null };

/** Columns of intake_documents this flow may set. */
export type DocumentPatch = {
  status?: "extracting" | "needs_review" | "error";
  file_sha256?: string;
  extracted_json?: PurchaseOrderExtraction;
  validated_json?: ValidatedOrder;
  flags?: Flag[];
  acknowledged_flags?: string[];
  customer_id?: string | null;
  po_number?: string | null;
  error_message?: string | null;
};

export type ProcessDeps = {
  /** Atomically moves the row from received/error to extracting. Null if it was in another status (or missing). */
  claim(documentId: string): Promise<ClaimedDocument | null>;
  downloadPdf(path: string): Promise<Uint8Array>;
  sha256(bytes: Uint8Array): string;
  findBySha(sha256: string, excludeDocumentId: string): Promise<ReuseCandidate[]>;
  countAiCallsSince(since: Date): Promise<number>;
  dailyLimit: number;
  now(): Date;
  extract(pdf: Uint8Array, documentId: string): Promise<{ data: PurchaseOrderExtraction; model: string }>;
  loadRefData(excludeDocumentId: string): Promise<RefData>;
  update(documentId: string, patch: DocumentPatch): Promise<void>;
  log(action: string, documentId: string, actor: Actor, details: Record<string, unknown>): Promise<void>;
};

export type ProcessResult =
  | { outcome: "needs_review"; reused: boolean; flagCount: number }
  | { outcome: "error"; error: string }
  | { outcome: "not_processable" };

/** A failure with a message meant for the operator. */
export class ProcessError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProcessError";
  }
}

export const NOT_A_PO_MESSAGE = "This doesn't look like a purchase order.";
export const DAILY_LIMIT_MESSAGE = "Daily AI limit reached. Try again tomorrow.";
export const UNREADABLE_FILE_MESSAGE = "Could not read the uploaded file. Upload it again.";
export const NOT_PDF_MESSAGE = "This file is not a valid PDF.";

const EXTRACTION_MESSAGES: Record<string, string> = {
  invalid_input: NOT_PDF_MESSAGE,
  max_tokens: "The document was too long for the AI to read in one go.",
  refusal: "The AI declined to read this document.",
  invalid_json: "The AI returned an unreadable answer. Retry.",
  schema_mismatch: "The AI returned an incomplete answer. Retry.",
  timeout: "The AI took too long to answer. Retry.",
  rate_limited: "The AI service is busy. Retry in a minute.",
  api_error: "The AI service returned an error. Retry.",
};

/** Turns any thrown value into a short, readable message (no stack traces, no secrets). */
export function readableError(err: unknown): string {
  if (err instanceof ProcessError) return err.message;
  // ExtractionError lives in a server-only module; recognise it by shape.
  if (err instanceof Error && err.name === "ExtractionError") {
    const kind = (err as Error & { kind?: string }).kind ?? "api_error";
    return EXTRACTION_MESSAGES[kind] ?? EXTRACTION_MESSAGES.api_error;
  }
  return "Something went wrong while processing this document. Retry.";
}

export async function processDocument(deps: ProcessDeps, documentId: string, actor: Actor): Promise<ProcessResult> {
  const doc = await deps.claim(documentId);
  if (!doc) return { outcome: "not_processable" };

  try {
    await deps.log("extraction_started", documentId, actor, { filename: doc.original_filename });

    if (!doc.pdf_path) throw new ProcessError(UNREADABLE_FILE_MESSAGE);
    let bytes: Uint8Array;
    try {
      bytes = await deps.downloadPdf(doc.pdf_path);
    } catch {
      throw new ProcessError(UNREADABLE_FILE_MESSAGE);
    }
    if (!isPdfMagic(bytes)) throw new ProcessError(NOT_PDF_MESSAGE);

    const sha = deps.sha256(bytes);
    await deps.update(documentId, { file_sha256: sha });

    const decision = decideExtraction(documentId, sha, await deps.findBySha(sha, documentId));
    let extracted: PurchaseOrderExtraction;
    let model: string | null = null;
    if (decision.kind === "reuse") {
      extracted = decision.extracted;
      await deps.log("extraction_reused", documentId, actor, { source_document_id: decision.sourceDocumentId });
    } else {
      const callsToday = await deps.countAiCallsSince(businessDayStartUtc(deps.now()));
      if (isDailyCapReached(callsToday, deps.dailyLimit)) throw new ProcessError(DAILY_LIMIT_MESSAGE);
      const result = await deps.extract(bytes, documentId);
      extracted = result.data;
      model = result.model;
    }

    if (extracted.document_type !== "purchase_order") {
      // Keep the extraction so the same file uploaded again doesn't cost another AI call.
      await deps.update(documentId, { extracted_json: extracted });
      throw new ProcessError(NOT_A_PO_MESSAGE);
    }

    const refData = await deps.loadRefData(documentId);
    const validated = validateOrder({ extracted, current: extracted, refData, documentId });

    await deps.update(documentId, {
      status: "needs_review",
      extracted_json: extracted,
      validated_json: validated,
      flags: validated.flags,
      acknowledged_flags: [],
      customer_id: validated.customer.kind === "matched" ? validated.customer.customer_id : null,
      po_number: extracted.po_number,
      error_message: null,
    });
    await deps.log("extraction_completed", documentId, actor, {
      reused: decision.kind === "reuse",
      model,
      flags: validated.flags.map((f) => (f.line ? `${f.code}:line=${f.line}` : f.code)),
    });
    return { outcome: "needs_review", reused: decision.kind === "reuse", flagCount: validated.flags.length };
  } catch (err) {
    const error = readableError(err);
    if (!(err instanceof ProcessError)) console.error(`processDocument ${documentId}:`, err instanceof Error ? err.message : err);
    // Each step is attempted on its own: a failed log must not stop the status change.
    try {
      await deps.update(documentId, { status: "error", error_message: error });
    } catch (updateErr) {
      console.error(`processDocument ${documentId}: could not set error status:`, (updateErr as Error).message);
    }
    try {
      await deps.log("extraction_failed", documentId, actor, { error });
    } catch (logErr) {
      console.error(`processDocument ${documentId}: could not log failure:`, (logErr as Error).message);
    }
    return { outcome: "error", error };
  }
}
