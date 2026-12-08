/** Plain-English labels for audit-trail actions and CRM activity types. Pure. */

/**
 * Every action code the app writes to activity_log. tests/systems.test.ts
 * scans the source and fails if a code used anywhere is missing here.
 */
export const ACTION_LABELS: Record<string, string> = {
  document_uploaded: "Uploaded a PDF",
  extraction_started: "AI started reading",
  extraction_completed: "AI finished reading",
  extraction_reused: "Reused an earlier AI reading (same file)",
  extraction_failed: "Processing failed",
  fields_edited: "Edited fields",
  flag_acknowledged: "Acknowledged a flag",
  flag_unacknowledged: "Removed an acknowledgement",
  flags_revalidated: "Flags re-checked",
  email_edited: "Edited the confirmation email",
  document_rejected: "Rejected the document",
  order_approved: "Approved the order",
  pdf_filed: "Filed the PDF in the customer folder",
  pdf_filing_failed: "Filing the PDF failed",
  confirmation_sent: "Sent the confirmation email",
  confirmation_failed: "Sending the confirmation email failed",
  demo_reset: "Reset the demo data",
};

/** "some_new_code" -> "Some new code" for anything not in the map. */
export function actionLabel(code: string): string {
  return ACTION_LABELS[code] ?? (code.charAt(0).toUpperCase() + code.slice(1)).replace(/[_.]+/g, " ");
}

/** Problems shown in red on the audit trail. */
export function isFailureAction(code: string): boolean {
  return code.endsWith("_failed");
}

export const CRM_ACTIVITY_LABELS: Record<string, string> = {
  po_received: "Purchase order received",
  customer_created: "Customer created",
  confirmation_sent: "Confirmation emailed",
  note: "Note",
};

export function crmActivityLabel(type: string): string {
  return CRM_ACTIVITY_LABELS[type] ?? type;
}
