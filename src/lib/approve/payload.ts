/**
 * Everything approve_order() needs, built from the server's final validated
 * order. Pure: the route supplies the SO number, actor and env values.
 */
import type { PurchaseOrderExtraction } from "@/lib/extraction/schema";
import { buildConfirmationEmail, type EmailDraft, formatCad } from "@/lib/review/email";
import { customerFolderPath as folderForName } from "@/lib/validation/text";
import { isProvinceCode, type Flag, type ValidatedOrder } from "@/lib/validation";

import { customerFolderPath, finalizeEmail, resolveRecipient } from "./helpers";

export type ApprovalActor = { id: string | null; email: string | null };

export type ApprovalDoc = {
  id: string;
  extracted: PurchaseOrderExtraction;
  acknowledgedKeys: string[];
};

export type ApprovalEnv = { DEMO_REDIRECT_ALL_EMAIL_TO?: string | null; RESEND_FROM_EMAIL?: string | null };

export type NewCustomerRecord = {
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

export type ApprovalPayload = {
  intake_document_id: string;
  so_number: string;
  actor: ApprovalActor;
  customer: { kind: "existing"; customer_id: string } | { kind: "new"; record: NewCustomerRecord };
  order: {
    customer_name: string;
    customer_po_number: string;
    po_date: string | null;
    buyer_name: string | null;
    buyer_email: string | null;
    payment_terms: string | null;
    bill_to: string | null;
    ship_to: string | null;
    ship_to_raw: string | null;
    required_date: string | null;
    required_date_raw: string | null;
    subtotal: number;
    tax_label: string;
    tax_rate: number;
    tax: number;
    total: number;
    currency: "CAD";
  };
  lines: {
    line_number: number;
    customer_part_number: string | null;
    our_part_number: string;
    description: string | null;
    qty: number;
    uom: string | null;
    unit_price: number;
    list_price: number | null;
    extended: number;
  }[];
  crm: { po_received_summary: string; customer_created_summary: string | null };
  folder: { folder: string; file_name: string; storage_path: string; display_path: string };
  email: {
    original_to: string;
    actual_to: string;
    from_address: string | null;
    subject: string;
    body: string;
    language: "en" | "fr";
  };
  snapshot: {
    validated: ValidatedOrder;
    acknowledged_flags: string[];
    customer_name_as_printed: string | null;
    email_edited: boolean;
  };
  flags: Flag[];
};

/** Thrown when the validated order is missing something approve_order() can't do without (canApprove should prevent it). */
export class PayloadError extends Error {}

function need<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined || (typeof value === "string" && value.trim() === "")) {
    throw new PayloadError(`Cannot approve: ${what} is missing.`);
  }
  return value;
}

export function buildApprovalPayload(
  validated: ValidatedOrder,
  emailDraft: EmailDraft | null,
  actor: ApprovalActor,
  doc: ApprovalDoc,
  soNumber: string,
  env: ApprovalEnv,
): ApprovalPayload {
  const f = validated.fields;
  const t = validated.totals;
  const po = need(f.po_number.value, "the PO number").trim();

  // Customer: canonical CRM name for a matched customer; the proposed record for a new one.
  let customer: ApprovalPayload["customer"];
  let customerName: string;
  let folder: string;
  if (validated.customer.kind === "matched") {
    customer = { kind: "existing", customer_id: validated.customer.customer_id };
    customerName = validated.customer.record.name;
    folder = validated.customer.record.folder;
  } else {
    const p = validated.customer.proposed;
    customerName = need(p.name, "the new customer's name").trim();
    folder = p.folder ?? folderForName(customerName);
    customer = {
      kind: "new",
      record: {
        name: customerName,
        province: isProvinceCode(p.province) ? p.province : null,
        city: p.city,
        address: p.address,
        buyer_name: p.buyer_name,
        buyer_email: p.buyer_email,
        buyer_phone: p.buyer_phone,
        payment_terms: p.payment_terms,
        // The record's own province decides its rate; fall back to the order's.
        tax_rate: need(p.tax_rate ?? t.tax_rate, "the new customer's tax rate"),
        tax_label: need(p.tax_label ?? t.tax_label, "the new customer's tax label"),
        folder,
      },
    };
  }

  const subtotal = need(t.subtotal.value, "the subtotal");
  const lines = validated.lines.map((l) => ({
    line_number: l.line,
    customer_part_number: l.customer_part_number,
    our_part_number: need(l.our_part_number, `the part number on line ${l.line}`),
    description: l.description,
    qty: need(l.qty, `the quantity on line ${l.line}`),
    uom: l.uom,
    unit_price: need(l.unit_price, `the price on line ${l.line}`),
    list_price: l.list_price,
    extended: need(l.extended.value, `the extended amount on line ${l.line}`),
  }));
  if (lines.length === 0) throw new PayloadError("Cannot approve: the order has no lines.");

  const generated = buildConfirmationEmail(validated);
  const finalEmail = finalizeEmail(emailDraft ?? { subject: generated.subject, body: generated.body }, soNumber);
  const originalTo = need(f.buyer_email.value, "the buyer email");
  const { actualTo } = resolveRecipient(originalTo, env);
  const path = customerFolderPath({ folder }, po);

  return {
    intake_document_id: doc.id,
    so_number: soNumber,
    actor,
    customer,
    order: {
      customer_name: customerName,
      customer_po_number: po,
      po_date: f.po_date.value,
      buyer_name: f.buyer_name.value,
      buyer_email: f.buyer_email.value,
      payment_terms: f.terms.value,
      bill_to: f.bill_to_address.value,
      // Resolved address ("Same as billing" becomes the bill-to), raw text kept alongside.
      ship_to: f.ship_to_address.value,
      ship_to_raw: f.ship_to_raw.value,
      required_date: f.required_date.value,
      required_date_raw: f.required_date_raw.value,
      subtotal,
      tax_label: need(t.tax_label, "the tax label"),
      tax_rate: need(t.tax_rate, "the tax rate"),
      tax: need(t.tax, "the tax amount"),
      total: need(t.total, "the total"),
      currency: "CAD",
    },
    lines,
    crm: {
      po_received_summary: `PO ${po} received, ${formatCad(subtotal, "en")}`,
      customer_created_summary: customer.kind === "new" ? `New customer ${customerName} created from PO ${po}` : null,
    },
    folder: { folder: path.folder, file_name: path.fileName, storage_path: path.storageKey, display_path: path.displayPath },
    email: {
      original_to: originalTo,
      actual_to: actualTo,
      from_address: env.RESEND_FROM_EMAIL ?? null,
      subject: finalEmail.subject,
      body: finalEmail.body,
      language: generated.language,
    },
    snapshot: {
      validated,
      acknowledged_flags: doc.acknowledgedKeys,
      customer_name_as_printed: doc.extracted.customer_name,
      email_edited: emailDraft !== null,
    },
    flags: validated.flags,
  };
}
