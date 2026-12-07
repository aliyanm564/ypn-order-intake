import "server-only";

import { createSupabaseAdminClient } from "@/lib/supabase/admin";

import { type ExistingOrder, PENDING_STATUSES, type RefData } from "./types";

/**
 * Loads validation reference data from the database (admin client, server
 * only). existingOrders holds the orders that count for the duplicate check:
 * intake documents that are approved or still waiting for review (with a PO
 * number), plus every ERP sales order (always approved). The document being
 * validated is left out via excludeDocumentId.
 */
export async function loadRefData(options: { excludeDocumentId?: string } = {}): Promise<RefData> {
  const db = createSupabaseAdminClient();

  const [parts, customers, xref, docs, erp] = await Promise.all([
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
    db.from("erp_sales_orders").select("intake_document_id, customer_id, customer_po_number, customers(name)"),
  ]);

  for (const [name, result] of Object.entries({ parts, customers, xref, intake_documents: docs, erp_sales_orders: erp })) {
    if (result.error) throw new Error(`Loading ${name}: ${result.error.message}`);
  }

  const exclude = options.excludeDocumentId;
  const existingOrders: ExistingOrder[] = (docs.data ?? [])
    .filter((d) => d.id !== exclude)
    .map((d) => ({
      intake_document_id: d.id,
      customer_id: d.customer_id,
      customer_name: (d.customer_name as string | null) ?? null,
      po_number: d.po_number as string,
      status: d.status,
    }));

  // ERP orders count as approved. Skip ones whose intake document is already listed.
  const listed = new Set(existingOrders.map((o) => o.intake_document_id));
  for (const o of erp.data ?? []) {
    if (o.intake_document_id === exclude || listed.has(o.intake_document_id)) continue;
    existingOrders.push({
      intake_document_id: o.intake_document_id,
      customer_id: o.customer_id,
      customer_name: o.customers?.name ?? null,
      po_number: o.customer_po_number,
      status: "approved",
    });
  }

  return {
    parts: (parts.data ?? []).map((p) => ({ ...p, list_price_cad: Number(p.list_price_cad) })),
    customers: (customers.data ?? []).map((c) => ({ ...c, tax_rate: Number(c.tax_rate) })),
    xref: xref.data ?? [],
    existingOrders,
  };
}
