import { purchaseOrderExtractionSchema, type PurchaseOrderExtraction } from "@/lib/extraction/schema";

/**
 * Same file uploaded again: reuse an earlier extraction instead of paying
 * for a new AI call. Pure decision; the caller loads the candidates.
 */

export type ReuseCandidate = { id: string; file_sha256: string | null; extracted_json: unknown };

export type ExtractionDecision =
  | { kind: "reuse"; sourceDocumentId: string; extracted: PurchaseOrderExtraction }
  | { kind: "extract" };

export function decideExtraction(documentId: string, sha256: string, candidates: ReuseCandidate[]): ExtractionDecision {
  for (const c of candidates) {
    if (c.id === documentId || c.file_sha256 !== sha256 || c.extracted_json == null) continue;
    const parsed = purchaseOrderExtractionSchema.safeParse(c.extracted_json);
    if (parsed.success) return { kind: "reuse", sourceDocumentId: c.id, extracted: parsed.data };
  }
  return { kind: "extract" };
}
