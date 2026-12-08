/**
 * The approval receipt: the state of each system after Approve, from the
 * rows written. Pure; the server loads the rows.
 */

export type SystemStatus = { ok: boolean; label: string; error?: string | null; retryable?: boolean };

export type ApprovalReceipt = {
  documentId: string;
  soNumber: string;
  approvedAt: string | null;
  approvedByEmail: string | null;
  customer: { id: string; name: string | null; isNew: boolean };
  /** For links from the receipt to the outbox page. */
  outboxEmailId: string | null;
  systems: {
    erp: SystemStatus;
    crm: SystemStatus;
    orderLog: SystemStatus;
    folder: SystemStatus;
    email: SystemStatus;
    audit: SystemStatus;
  };
  /** True while the folder copy or the email still needs doing (Retry). */
  pending: boolean;
};

export type ReceiptRows = {
  documentId: string;
  approvedAt: string | null;
  erp: { so_number: string; customer_id: string } | null;
  customerName: string | null;
  crm: { activity_type: string }[];
  orderLog: { approved_by_email: string | null } | null;
  folder: { folder: string; file_name: string; copied_at: string | null } | null;
  /** Error from the latest pdf_filing_failed entry, if the copy hasn't succeeded. */
  folderError: string | null;
  outbox: { id?: string; status: string; actual_to: string; original_to: string; error: string | null } | null;
  audit: { actor_email: string | null } | null;
};

export function buildReceipt(r: ReceiptRows): ApprovalReceipt | null {
  if (!r.erp) return null;
  const isNew = r.crm.some((c) => c.activity_type === "customer_created");
  const hasPoReceived = r.crm.some((c) => c.activity_type === "po_received");
  const folderPath = r.folder ? `${r.folder.folder}/${r.folder.file_name}` : null;
  const folderOk = !!r.folder?.copied_at;
  const emailOk = r.outbox?.status === "sent";

  return {
    documentId: r.documentId,
    soNumber: r.erp.so_number,
    approvedAt: r.approvedAt,
    approvedByEmail: r.orderLog?.approved_by_email ?? r.audit?.actor_email ?? null,
    customer: { id: r.erp.customer_id, name: r.customerName, isNew },
    outboxEmailId: r.outbox?.id ?? null,
    systems: {
      erp: { ok: true, label: r.erp.so_number },
      crm: { ok: hasPoReceived, label: `activity added${isNew ? ` (+ new customer ${r.erp.customer_id})` : ""}` },
      orderLog: { ok: !!r.orderLog, label: r.orderLog ? "row added" : "missing" },
      folder: {
        ok: folderOk,
        label: folderPath ?? "missing",
        error: folderOk ? null : (r.folderError ?? "PDF not copied yet"),
        retryable: !folderOk && !!r.folder,
      },
      email: !r.outbox
        ? { ok: false, label: "missing", error: "No outbox row", retryable: false }
        : emailOk
          ? { ok: true, label: `sent to ${r.outbox.actual_to}` }
          : {
              ok: false,
              label: r.outbox.status === "pending" ? `not sent yet (to ${r.outbox.actual_to})` : `failed (to ${r.outbox.actual_to})`,
              error: r.outbox.error,
              retryable: true,
            },
      audit: { ok: !!r.audit, label: r.audit ? "order_approved recorded" : "missing" },
    },
    pending: !folderOk || !emailOk,
  };
}
