/**
 * Validation reference data built from docs/kit/seed_data/*.csv (the source
 * of truth for the seed migration), using the Phase 1 CSV parser.
 */
import { readFileSync } from "node:fs";
import path from "node:path";

import type { RefCustomer, RefData, RefPart, RefXref } from "../../src/lib/validation/types";
import { parseCsv } from "./seed-sql";

const SEED_DIR = path.join("docs", "kit", "seed_data");
const read = (name: string) => parseCsv(readFileSync(path.join(SEED_DIR, `${name}.csv`), "utf8"));
const orNull = (v: string | undefined) => (v === undefined || v.trim() === "" ? null : v);

export function loadCsvRefData(): Omit<RefData, "existingOrders"> {
  const parts: RefPart[] = read("parts").map((r) => ({
    part_number: r.part_number,
    description: r.description,
    uom: r.uom,
    list_price_cad: Number(r.list_price_cad),
  }));
  const customers: RefCustomer[] = read("customers").map((r) => ({
    customer_id: r.customer_id,
    name: r.name,
    province: orNull(r.province),
    city: orNull(r.city),
    address: orNull(r.address),
    buyer_name: orNull(r.buyer_name),
    buyer_email: orNull(r.buyer_email),
    buyer_phone: orNull(r.buyer_phone),
    payment_terms: orNull(r.payment_terms),
    tax_rate: Number(r.tax_rate),
    tax_label: r.tax_label,
    folder: r.folder,
  }));
  const xref: RefXref[] = read("customer_part_xref").map((r) => ({
    customer_id: r.customer_id,
    customer_part_number: r.customer_part_number,
    our_part_number: r.our_part_number,
  }));
  return { parts, customers, xref };
}
