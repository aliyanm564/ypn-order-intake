import "server-only";

import { createSupabaseAdminClient } from "@/lib/supabase/admin";

import { type ExistingOrder, PENDING_STATUSES, type RefData } from "./types";

/**
 * Loads validation reference data from the database (admin client, server
 * only). existingOrders holds the documents that count for the duplicate
 * check: approved, or still waiting for review, with a PO number.
 */
export async function loadRefData(): Promise<RefData> {
  const db = createSupabaseAdminClient();

  const [parts, customers, xref, docs] = await Promise.all([
    db.from("parts").select("part_number, description, uom, list_price_cad").order("part_number"),
    db
      .from("customers")
      .select("customer_id, name, province, city, address, buyer_name, buyer_email, buyer_phone, payment_terms, tax_rate, tax_label, folder")
      .order("customer_id"),
    db.from("customer_part_xref").select("customer_id, customer_part_number, our_part_number").order("customer_id").order("customer_part_number"),
    db
      .from("intake_documents")
      .select("id, customer_id, po_number, status, customer_name:extracted_json->>customer_name")
      .in("status", ["approved", ...PENDING_STATUSES])
      .not("po_number", "is", null),
  ]);

  for (const [name, result] of Object.entries({ parts, customers, xref, intake_documents: docs })) {
    if (result.error) throw new Error(`Loading ${name}: ${result.error.message}`);
  }

  const existingOrders: ExistingOrder[] = (docs.data ?? []).map((d) => ({
    intake_document_id: d.id,
    customer_id: d.customer_id,
    customer_name: (d.customer_name as string | null) ?? null,
    po_number: d.po_number as string,
    status: d.status,
  }));

  return {
    parts: (parts.data ?? []).map((p) => ({ ...p, list_price_cad: Number(p.list_price_cad) })),
    customers: (customers.data ?? []).map((c) => ({ ...c, tax_rate: Number(c.tax_rate) })),
    xref: xref.data ?? [],
    existingOrders,
  };
}
