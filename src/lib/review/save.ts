/**
 * Review-screen server logic as pure functions: what a save, a reject, or a
 * page-open re-check should write. The routes load the row and reference
 * data, call these, and write the result. No I/O here, so the rules
 * (status guards, server-side re-validation, stale acks, activity entries)
 * are unit-tested without a database.
 *
 * Everything here writes only to intake_documents and activity_log.
 */
import { z } from "zod";

import { extractedLineSchema, purchaseOrderExtractionSchema, type PurchaseOrderExtraction } from "@/lib/extraction/schema";
import {
  ackKey,
  deepEqual,
  diffFields,
  type Flag,
  flagKey,
  NEW_CUSTOMER_EDIT_FIELDS,
  normalizeReviewCurrent,
  type RefData,
  type ReviewCurrent,
  type ValidatedOrder,
  validateOrder,
} from "@/lib/validation";

import type { EmailDraft } from "./email";

// ---------------------------------------------------------------------------
// Request body
// ---------------------------------------------------------------------------

const MAX_TEXT = 4000;
const text = z.string().max(MAX_TEXT).nullable();

const reviewLineSchema = extractedLineSchema.extend({
  part_number_as_written: text,
  description: text,
  uom: z.string().max(20).nullable(),
  qty: z.number().positive().max(1_000_000).nullable(),
  unit_price: z.number().nonnegative().max(10_000_000).nullable(),
  extended: z.number().nonnegative().nullable(),
  part_override: z.string().max(60).nullable().optional(),
});

const newCustomerSchema = z.strictObject(
  Object.fromEntries(NEW_CUSTOMER_EDIT_FIELDS.map((k) => [k, text.optional()])) as Record<
    (typeof NEW_CUSTOMER_EDIT_FIELDS)[number],
    z.ZodOptional<typeof text>
  >,
);

export const reviewCurrentSchema = purchaseOrderExtractionSchema.extend({
  customer_name: text,
  buyer_name: text,
  buyer_email: text,
  buyer_phone: text,
  bill_to_address: text,
  ship_to_address: text,
  po_number: z.string().max(100).nullable(),
  required_date_raw: text,
  ship_via: text,
  terms: text,
  notes: text,
  lines: z.array(reviewLineSchema).max(200),
  tax_province: z.string().max(2).nullable().optional(),
  customer_override: z
    .discriminatedUnion("kind", [
      z.strictObject({ kind: z.literal("existing"), customer_id: z.string().max(20) }),
      z.strictObject({ kind: z.literal("new") }),
    ])
    .nullable()
    .optional(),
  new_customer: newCustomerSchema.nullable().optional(),
});

export const emailDraftSchema = z.strictObject({
  subject: z.string().max(300),
  body: z.string().max(20_000),
});

export const saveBodySchema = z.strictObject({
  current: reviewCurrentSchema,
  acknowledgedKeys: z.array(z.string().max(500)).max(100),
  emailDraft: emailDraftSchema.nullable(),
});

export type SaveBody = z.infer<typeof saveBodySchema>;

// ---------------------------------------------------------------------------
// Shared bits
// ---------------------------------------------------------------------------

export type ReviewDocument = {
  id: string;
  status: string;
  extracted_json: unknown;
  current_json: unknown;
  acknowledged_flags: unknown;
  email_draft: unknown;
  flags: unknown;
};

export type Activity = { action: string; details: Record<string, unknown> };

/** Columns of intake_documents a save may set. */
export type ReviewPatch = {
  current_json: ReviewCurrent | null;
  validated_json: ValidatedOrder;
  flags: Flag[];
  acknowledged_flags: string[];
  email_draft?: EmailDraft | null;
  customer_id: string | null;
  po_number: string | null;
};

const asStringArray = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** The stored extraction, or null if it is missing / not a valid extraction. */
export function storedExtraction(doc: Pick<ReviewDocument, "extracted_json">): PurchaseOrderExtraction | null {
  const parsed = purchaseOrderExtractionSchema.safeParse(doc.extracted_json);
  return parsed.success ? parsed.data : null;
}

/** The stored current record (edits), falling back to the extraction. */
export function storedCurrent(doc: Pick<ReviewDocument, "current_json">, extracted: PurchaseOrderExtraction): ReviewCurrent {
  const parsed = reviewCurrentSchema.safeParse(doc.current_json);
  return parsed.success ? parsed.data : extracted;
}

/** Keeps only acknowledgements that match an ack-type flag of this validation. */
export function keepMatchingAcks(flags: Flag[], keys: Iterable<string>): string[] {
  const valid = new Set(flags.filter((f) => f.severity === "ack").map(ackKey));
  return [...new Set(keys)].filter((k) => valid.has(k)).sort();
}

function flagForKey(flags: Flag[], key: string): Flag | undefined {
  return flags.find((f) => ackKey(f) === key);
}

/** "PRICE_MISMATCH:line=1|{...}" -> "PRICE_MISMATCH:line=1", for logging a key whose flag is gone. */
const identityOf = (key: string) => key.split("|")[0];

/** Validation result + columns, for a given current record. */
function revalidate(documentId: string, extracted: PurchaseOrderExtraction, current: ReviewCurrent, refData: RefData) {
  const normalized = normalizeReviewCurrent(current);
  const validated = validateOrder({ extracted, current: normalized, refData, documentId });
  return {
    // No edits left: store null, so "unedited" stays obvious in the data.
    currentJson: deepEqual(normalized, extracted) ? null : normalized,
    validated,
    customerId: validated.customer.kind === "matched" ? validated.customer.customer_id : null,
    poNumber: normalized.po_number,
  };
}

// ---------------------------------------------------------------------------
// Save (PATCH /api/intake/[id])
// ---------------------------------------------------------------------------

export type SavePlan =
  | { kind: "conflict"; status: string }
  | { kind: "invalid"; error: string }
  | { kind: "ok"; patch: ReviewPatch; validated: ValidatedOrder; activities: Activity[] };

/**
 * The server never trusts the browser's validation: it re-runs validateOrder
 * with fresh reference data, keeps only acknowledgements that still match a
 * current flag, and logs what changed against the previously saved version.
 */
export function planSave(doc: ReviewDocument, body: unknown, refData: RefData): SavePlan {
  if (doc.status !== "needs_review") return { kind: "conflict", status: doc.status };

  const extracted = storedExtraction(doc);
  if (!extracted) return { kind: "invalid", error: "This document has no extraction to edit." };

  const parsed = saveBodySchema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { kind: "invalid", error: `Invalid ${issue?.path.join(".") || "request"}: ${issue?.message ?? "bad value"}` };
  }

  // What the AI decided about the document itself is not editable.
  const incoming: ReviewCurrent = {
    ...parsed.data.current,
    document_type: extracted.document_type,
    confidence_notes: extracted.confidence_notes,
  };

  const { currentJson, validated, customerId, poNumber } = revalidate(doc.id, extracted, incoming, refData);
  const acks = keepMatchingAcks(validated.flags, parsed.data.acknowledgedKeys);
  const emailDraft = parsed.data.emailDraft;

  // --- Activity entries, against the previously saved version ---------------
  const activities: Activity[] = [];
  const before = normalizeReviewCurrent(storedCurrent(doc, extracted));
  const after = currentJson ?? extracted;
  const changes = diffFields(before, after);
  if (changes.length > 0) activities.push({ action: "fields_edited", details: { changes } });

  const prevAcks = new Set(asStringArray(doc.acknowledged_flags));
  const nextAcks = new Set(acks);
  const currentAckKeys = new Set(validated.flags.map(ackKey));
  for (const key of acks) {
    if (prevAcks.has(key)) continue;
    const f = flagForKey(validated.flags, key);
    activities.push({ action: "flag_acknowledged", details: { flag: f ? flagKey(f) : identityOf(key), key, message: f?.message ?? null } });
  }
  for (const key of [...prevAcks].sort()) {
    if (nextAcks.has(key)) continue;
    // The operator unticked it, or it went stale because the values it was given for changed.
    activities.push({
      action: "flag_unacknowledged",
      details: { flag: identityOf(key), key, reason: currentAckKeys.has(key) ? "operator" : "stale" },
    });
  }

  const prevEmail = emailDraftSchema.safeParse(doc.email_draft);
  const prevDraft = prevEmail.success ? prevEmail.data : null;
  if (!deepEqual(prevDraft, emailDraft)) {
    activities.push({ action: "email_edited", details: { before: prevDraft, after: emailDraft } });
  }

  return {
    kind: "ok",
    validated,
    activities,
    patch: {
      current_json: currentJson,
      validated_json: validated,
      flags: validated.flags,
      acknowledged_flags: acks,
      email_draft: emailDraft,
      customer_id: customerId,
      po_number: poNumber,
    },
  };
}

// ---------------------------------------------------------------------------
// Re-check on page open
// ---------------------------------------------------------------------------

export type RevalidatePlan = { kind: "unchanged"; validated: ValidatedOrder } | { kind: "changed"; patch: Omit<ReviewPatch, "email_draft">; validated: ValidatedOrder; activity: Activity };

/**
 * Reference data can change after upload (another copy of the PO arrived,
 * one was rejected or approved). Re-validates a needs_review document with
 * fresh data; returns a patch only if the flags changed.
 */
export function planRevalidate(doc: ReviewDocument, refData: RefData): RevalidatePlan | null {
  if (doc.status !== "needs_review") return null;
  const extracted = storedExtraction(doc);
  if (!extracted) return null;

  const { currentJson, validated, customerId, poNumber } = revalidate(doc.id, extracted, storedCurrent(doc, extracted), refData);
  if (deepEqual(validated.flags, doc.flags)) return { kind: "unchanged", validated };

  const prevFlags = (Array.isArray(doc.flags) ? (doc.flags as Flag[]) : []).map(flagKey);
  const acks = keepMatchingAcks(validated.flags, asStringArray(doc.acknowledged_flags));
  return {
    kind: "changed",
    validated,
    patch: {
      current_json: currentJson,
      validated_json: validated,
      flags: validated.flags,
      acknowledged_flags: acks,
      customer_id: customerId,
      po_number: poNumber,
    },
    activity: {
      action: "flags_revalidated",
      details: {
        before: prevFlags,
        after: validated.flags.map(flagKey),
        dropped_acknowledgements: asStringArray(doc.acknowledged_flags).filter((k) => !acks.includes(k)),
      },
    },
  };
}

// ---------------------------------------------------------------------------
// Reject (POST /api/intake/[id]/reject)
// ---------------------------------------------------------------------------

export const REJECTABLE_STATUSES = ["needs_review", "error"] as const;
export const MAX_REJECT_REASON = 1000;

export type RejectPlan = { kind: "conflict"; status: string } | { kind: "invalid"; error: string } | { kind: "ok"; reason: string };

export function planReject(status: string, body: unknown): RejectPlan {
  if (!(REJECTABLE_STATUSES as readonly string[]).includes(status)) return { kind: "conflict", status };
  const raw = (body as { reason?: unknown } | null)?.reason;
  const reason = typeof raw === "string" ? raw.trim() : "";
  if (!reason) return { kind: "invalid", error: "A reason is required to reject." };
  if (reason.length > MAX_REJECT_REASON) return { kind: "invalid", error: `Keep the reason under ${MAX_REJECT_REASON} characters.` };
  return { kind: "ok", reason };
}
