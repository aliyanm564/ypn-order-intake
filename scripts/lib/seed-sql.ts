/**
 * Pure CSV -> SQL helpers for the seed migration. No file or network I/O,
 * so they can be unit tested directly.
 */
import { parse } from "csv-parse/sync";

export type CsvRow = Record<string, string>;

export type ColumnType = "text" | "numeric" | "integer";

export type ColumnSpec = {
  /** Column name in the database table. */
  column: string;
  /** Header name in the CSV (defaults to `column`). */
  csv?: string;
  type: ColumnType;
  /** Empty CSV cells become NULL when true, otherwise they are an error. */
  nullable?: boolean;
};

/** Parses CSV text with a real CSV parser (handles quotes and "" escapes). */
export function parseCsv(text: string): CsvRow[] {
  // Rows with the wrong number of columns throw (relax_column_count is off).
  return parse<CsvRow>(text, { columns: true, skip_empty_lines: true, bom: true });
}

/** Quotes a value as a standard SQL string literal ('' escapes quotes). */
export function sqlString(value: string): string {
  if (value.includes("\0")) throw new Error("NUL byte not allowed in SQL text");
  return `'${value.replace(/'/g, "''")}'`;
}

const NUMERIC_RE = /^-?\d+(\.\d+)?$/;
const INTEGER_RE = /^-?\d+$/;

export function sqlValue(raw: string | undefined, spec: ColumnSpec): string {
  const value = raw ?? "";
  if (value.trim() === "") {
    if (spec.nullable) return "NULL";
    throw new Error(`empty value for required column "${spec.column}"`);
  }
  switch (spec.type) {
    case "text":
      return sqlString(value);
    case "numeric":
      if (!NUMERIC_RE.test(value.trim())) {
        throw new Error(`invalid numeric for "${spec.column}": ${JSON.stringify(value)}`);
      }
      return value.trim();
    case "integer":
      if (!INTEGER_RE.test(value.trim())) {
        throw new Error(`invalid integer for "${spec.column}": ${JSON.stringify(value)}`);
      }
      return value.trim();
  }
}

export function buildInsert(table: string, specs: ColumnSpec[], rows: CsvRow[]): string {
  if (rows.length === 0) throw new Error(`no rows for ${table}`);
  for (const spec of specs) {
    const header = spec.csv ?? spec.column;
    if (!(header in rows[0])) throw new Error(`${table}: CSV is missing column "${header}"`);
  }
  const columns = specs.map((s) => s.column).join(", ");
  const values = rows
    .map((row, i) => {
      try {
        return `  (${specs.map((s) => sqlValue(row[s.csv ?? s.column], s)).join(", ")})`;
      } catch (err) {
        throw new Error(`${table} row ${i + 1}: ${(err as Error).message}`);
      }
    })
    .join(",\n");
  return `insert into public.${table} (${columns}) values\n${values};\n`;
}

export type SeedCsvs = {
  parts: string;
  customers: string;
  customer_part_xref: string;
  suppliers: string;
  our_purchase_orders: string;
};

export type SeedCounts = {
  parts: number;
  customers: number;
  customer_part_xref: number;
  suppliers: number;
  our_purchase_orders: number;
  our_purchase_order_lines: number;
};

const PARTS: ColumnSpec[] = [
  { column: "part_number", type: "text" },
  { column: "description", type: "text" },
  { column: "uom", type: "text" },
  { column: "list_price_cad", type: "numeric" },
];

const CUSTOMERS: ColumnSpec[] = [
  { column: "customer_id", type: "text" },
  { column: "name", type: "text" },
  { column: "province", type: "text", nullable: true },
  { column: "city", type: "text", nullable: true },
  { column: "address", type: "text", nullable: true },
  { column: "buyer_name", type: "text", nullable: true },
  { column: "buyer_email", type: "text", nullable: true },
  { column: "buyer_phone", type: "text", nullable: true },
  { column: "payment_terms", type: "text", nullable: true },
  { column: "tax_rate", type: "numeric" },
  { column: "tax_label", type: "text" },
  { column: "folder", type: "text" },
];

const XREF: ColumnSpec[] = [
  { column: "customer_id", type: "text" },
  { column: "customer_part_number", type: "text" },
  { column: "our_part_number", type: "text" },
];

const SUPPLIERS: ColumnSpec[] = [
  { column: "supplier_id", type: "text" },
  { column: "name", type: "text" },
  { column: "address", type: "text", nullable: true },
  { column: "email", type: "text", nullable: true },
  { column: "terms", type: "text", nullable: true },
];

const PO_HEADERS: ColumnSpec[] = [
  { column: "po_number", type: "text" },
  { column: "supplier_id", type: "text" },
];

const PO_LINES: ColumnSpec[] = [
  { column: "po_number", type: "text" },
  { column: "line", type: "integer" },
  { column: "description", type: "text" },
  { column: "qty", type: "numeric" },
  { column: "uom", type: "text" },
  { column: "unit_price_cad", type: "numeric" },
];

/** Splits the flat supplier-PO CSV into one header row per PO plus line rows. */
export function normalizePurchaseOrders(rows: CsvRow[]): { headers: CsvRow[]; lines: CsvRow[] } {
  const headers = new Map<string, CsvRow>();
  for (const row of rows) {
    const existing = headers.get(row.po_number);
    if (existing && existing.supplier_id !== row.supplier_id) {
      throw new Error(
        `our_purchase_orders: ${row.po_number} has more than one supplier_id (${existing.supplier_id}, ${row.supplier_id})`,
      );
    }
    if (!existing) headers.set(row.po_number, { po_number: row.po_number, supplier_id: row.supplier_id });
  }
  return { headers: [...headers.values()], lines: rows };
}

/** Builds the full seed migration SQL from the five CSV files' text. */
export function generateSeedSql(csvs: SeedCsvs): { sql: string; counts: SeedCounts } {
  const parts = parseCsv(csvs.parts);
  const customers = parseCsv(csvs.customers);
  const xref = parseCsv(csvs.customer_part_xref);
  const suppliers = parseCsv(csvs.suppliers);
  const pos = normalizePurchaseOrders(parseCsv(csvs.our_purchase_orders));

  const sql = [
    "-- Seed reference data.",
    "-- GENERATED by scripts/generate-seed.ts from docs/kit/seed_data/*.csv. Do not edit by hand;",
    "-- edit the CSVs (the source of truth) and re-run `npx tsx scripts/generate-seed.ts`.",
    "",
    buildInsert("parts", PARTS, parts),
    buildInsert("customers", CUSTOMERS, customers),
    buildInsert("customer_part_xref", XREF, xref),
    buildInsert("suppliers", SUPPLIERS, suppliers),
    buildInsert("our_purchase_orders", PO_HEADERS, pos.headers),
    buildInsert("our_purchase_order_lines", PO_LINES, pos.lines),
  ].join("\n");

  return {
    sql,
    counts: {
      parts: parts.length,
      customers: customers.length,
      customer_part_xref: xref.length,
      suppliers: suppliers.length,
      our_purchase_orders: pos.headers.length,
      our_purchase_order_lines: pos.lines.length,
    },
  };
}
