/**
 * Types for validation and enrichment. Shared by the review screen (browser)
 * and the server, so this folder must stay free of I/O and server-only code.
 */
import type { ExtractedLine, PurchaseOrderExtraction } from "@/lib/extraction/schema";

export type { ExtractedLine, PurchaseOrderExtraction };

// ---------------------------------------------------------------------------
// Reference data
// ---------------------------------------------------------------------------

export type RefPart = {
  part_number: string;
  description: string;
  uom: string;
  list_price_cad: number;
};

export type RefCustomer = {
  customer_id: string;
  name: string;
  province: string | null;
  city: string | null;
  address: string | null;
  buyer_name: string | null;
  buyer_email: string | null;
  buyer_phone: string | null;
  payment_terms: string | null;
  tax_rate: number;
  tax_label: string;
  folder: string;
};

export type RefXref = {
  customer_id: string;
  customer_part_number: string;
  our_part_number: string;
};

/** Intake document statuses that count as "still waiting for review". */
export const PENDING_STATUSES = ["received", "extracting", "needs_review"] as const;

export type ExistingOrder = {
  intake_document_id: string;
  customer_id: string | null;
  /** Extracted customer name, used to match documents from not-yet-created customers. */
  customer_name: string | null;
  po_number: string;
  status: string;
};

export type RefData = {
  parts: RefPart[];
  customers: RefCustomer[];
  xref: RefXref[];
  existingOrders: ExistingOrder[];
};

// ---------------------------------------------------------------------------
// Flags
// ---------------------------------------------------------------------------

export type FlagCode =
  | "NEW_CUSTOMER"
  | "UNKNOWN_PART"
  | "PRICE_MISMATCH"
  | "MATH_ERROR"
  | "DATE_UNCLEAR"
  | "DUPLICATE_PO";

/** blocking: Approve stays disabled until fixed. ack: needs an explicit acknowledge click. */
export type FlagSeverity = "blocking" | "ack";

export type Flag = {
  code: FlagCode;
  severity: FlagSeverity;
  /** Printed line number, for line-level flags. */
  line?: number;
  /** Field path the flag is about, e.g. "required_date" or "lines[3].part_number_as_written". */
  field?: string;
  message: string;
  details: Record<string, unknown>;
};

// ---------------------------------------------------------------------------
// Validated order
// ---------------------------------------------------------------------------

/** Where a value came from: the PDF, the customer record, a calculation, or an operator edit. */
export type FieldSource = "pdf" | "crm" | "computed" | "operator";

export type Sourced<T> = { value: T; source: FieldSource };

export type ValidatedFields = {
  customer_name: Sourced<string | null>;
  buyer_name: Sourced<string | null>;
  buyer_email: Sourced<string | null>;
  buyer_phone: Sourced<string | null>;
  bill_to_address: Sourced<string | null>;
  /** Resolved ship-to ("same as billing" becomes the bill-to address). */
  ship_to_address: Sourced<string | null>;
  /** Ship-to text exactly as extracted/edited, before resolution. */
  ship_to_raw: Sourced<string | null>;
  po_number: Sourced<string | null>;
  po_date: Sourced<string | null>;
  required_date_raw: Sourced<string | null>;
  required_date: Sourced<string | null>;
  ship_via: Sourced<string | null>;
  terms: Sourced<string | null>;
  language: Sourced<"en" | "fr">;
  notes: Sourced<string | null>;
};

export type ProposedCustomer = {
  /** Assigned on approval (Phase 6). */
  customer_id: null;
  name: string | null;
  address: string | null;
  city: string | null;
  province: string | null;
  buyer_name: string | null;
  buyer_email: string | null;
  buyer_phone: string | null;
  payment_terms: string | null;
  tax_rate: number | null;
  tax_label: string | null;
  folder: string | null;
};

export type CustomerMatch =
  | {
      kind: "matched";
      customer_id: string;
      /** operator: picked on the review screen (customer_override). */
      matched_by: "email_domain" | "name" | "operator";
      record: RefCustomer;
    }
  | { kind: "new"; proposed: ProposedCustomer };

/** override: the operator chose the part (part_override) instead of the printed number. */
export type PartMappingSource = "direct" | "xref" | "override" | "unknown";

export type ValidatedLine = {
  line: number;
  /** pdf if the line is unchanged from the extraction, operator if edited or added. */
  source: "pdf" | "operator";
  part_number_as_written: string | null;
  /** The customer's own number when it was mapped through the cross-reference, else null. */
  customer_part_number: string | null;
  our_part_number: string | null;
  mapping: PartMappingSource;
  /** Closest known part number, for UNKNOWN_PART. */
  suggestion?: string | null;
  description: string | null;
  qty: number | null;
  uom: string | null;
  unit_price: number | null;
  list_price: number | null;
  extended: Sourced<number | null>;
};

export type ValidatedTotals = {
  subtotal: Sourced<number | null>;
  tax_rate: number | null;
  tax_label: string | null;
  /** Province the tax was based on (new customers only). */
  tax_province: string | null;
  tax: number | null;
  total: number | null;
};

export type ValidatedOrder = {
  documentId: string;
  /** True when the operator changed anything compared with the extraction. */
  edited: boolean;
  customer: CustomerMatch;
  fields: ValidatedFields;
  lines: ValidatedLine[];
  totals: ValidatedTotals;
  flags: Flag[];
};

// ---------------------------------------------------------------------------
// Review-screen overrides (stored with the edits in intake_documents.current_json)
// ---------------------------------------------------------------------------

/** A line as edited on the review screen: the extracted line plus an optional part swap. */
export type ReviewLine = ExtractedLine & {
  /** Our part number chosen by the operator (e.g. "Use PF-CVR-2200"). The printed number is kept as written. */
  part_override?: string | null;
};

/** Pick an existing customer by id, or force "new customer". */
export type CustomerOverride = { kind: "existing"; customer_id: string } | { kind: "new" };

/** Operator edits to the proposed new-customer record. Tax and folder are derived, not edited. */
export type NewCustomerEdits = Partial<
  Pick<ProposedCustomer, "name" | "address" | "city" | "province" | "buyer_name" | "buyer_email" | "buyer_phone" | "payment_terms">
>;

/** The extraction with operator edits applied, plus the review overrides. */
export type ReviewCurrent = Omit<PurchaseOrderExtraction, "lines"> & {
  lines: ReviewLine[];
  /** Province for tax, used only when none can be parsed from the ship-to / bill-to address. */
  tax_province?: string | null;
  customer_override?: CustomerOverride | null;
  new_customer?: NewCustomerEdits | null;
};

export type ValidateOrderInput = {
  /** The extraction exactly as returned by the AI. */
  extracted: PurchaseOrderExtraction;
  /** The extraction with operator edits and overrides applied (or `extracted` itself before any edits). */
  current: ReviewCurrent;
  refData: RefData;
  /** This intake document's id, so the duplicate check never matches the document itself. */
  documentId: string;
};
