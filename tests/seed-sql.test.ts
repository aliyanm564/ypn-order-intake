import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  buildInsert,
  generateSeedSql,
  normalizePurchaseOrders,
  parseCsv,
  sqlString,
  sqlValue,
} from "../scripts/lib/seed-sql";

const kit = (name: string) =>
  readFileSync(path.join("docs", "kit", "seed_data", `${name}.csv`), "utf8");

describe("parseCsv", () => {
  it('parses quoted fields with "" inch marks and embedded commas', () => {
    const rows = parseCsv(
      'part_number,description,uom,list_price_cad\nPF-X,"Bracket, 4"" x 4"" x 3/8""",EA,18.5\n',
    );
    expect(rows).toEqual([
      {
        part_number: "PF-X",
        description: 'Bracket, 4" x 4" x 3/8"',
        uom: "EA",
        list_price_cad: "18.5",
      },
    ]);
  });

  it("rejects a row with the wrong number of columns", () => {
    expect(() => parseCsv("a,b\n1,2,3\n")).toThrow();
  });
});

describe("sqlString / sqlValue", () => {
  it("keeps inch marks (double quotes) as-is", () => {
    expect(sqlString('Base plate, 12" x 12"')).toBe(`'Base plate, 12" x 12"'`);
  });

  it("doubles apostrophes", () => {
    expect(sqlString("Bar grating panel, 3' x 10'")).toBe("'Bar grating panel, 3'' x 10'''");
    expect(sqlString("O'Brien's; drop table parts; --")).toBe(
      "'O''Brien''s; drop table parts; --'",
    );
  });

  it("emits validated numbers unquoted and rejects junk", () => {
    expect(sqlValue("142.75", { column: "p", type: "numeric" })).toBe("142.75");
    expect(sqlValue("3", { column: "q", type: "integer" })).toBe("3");
    expect(() => sqlValue("1; drop table x", { column: "p", type: "numeric" })).toThrow(
      /invalid numeric/,
    );
    expect(() => sqlValue("1.5", { column: "q", type: "integer" })).toThrow(/invalid integer/);
  });

  it("maps empty cells to NULL only for nullable columns", () => {
    expect(sqlValue("", { column: "city", type: "text", nullable: true })).toBe("NULL");
    expect(() => sqlValue("", { column: "name", type: "text" })).toThrow(/empty value/);
  });
});

describe("buildInsert", () => {
  it("builds a multi-row insert with an inch mark and an apostrophe", () => {
    const rows = parseCsv(
      [
        "part_number,description,uom,list_price_cad",
        'PF-BRK-2040,"Steel mounting bracket, 4"" x 4"" x 3/8"", galvanized",EA,18.5',
        "PF-GRT-0450,\"Bar grating panel, 3' x 10', galvanized\",EA,318.0",
      ].join("\n"),
    );
    const sql = buildInsert(
      "parts",
      [
        { column: "part_number", type: "text" },
        { column: "description", type: "text" },
        { column: "uom", type: "text" },
        { column: "list_price_cad", type: "numeric" },
      ],
      rows,
    );
    expect(sql).toBe(
      [
        "insert into public.parts (part_number, description, uom, list_price_cad) values",
        `  ('PF-BRK-2040', 'Steel mounting bracket, 4" x 4" x 3/8", galvanized', 'EA', 18.5),`,
        "  ('PF-GRT-0450', 'Bar grating panel, 3'' x 10'', galvanized', 'EA', 318.0);",
        "",
      ].join("\n"),
    );
  });

  it("fails when a CSV column is missing", () => {
    expect(() =>
      buildInsert("t", [{ column: "missing", type: "text" }], [{ other: "x" }]),
    ).toThrow(/missing column "missing"/);
  });
});

describe("normalizePurchaseOrders", () => {
  it("creates one header per PO and keeps every line", () => {
    const { headers, lines } = normalizePurchaseOrders([
      { po_number: "A", supplier_id: "S-1", line: "1" },
      { po_number: "A", supplier_id: "S-1", line: "2" },
      { po_number: "B", supplier_id: "S-2", line: "1" },
    ]);
    expect(headers).toEqual([
      { po_number: "A", supplier_id: "S-1" },
      { po_number: "B", supplier_id: "S-2" },
    ]);
    expect(lines).toHaveLength(3);
  });

  it("rejects a PO with two different suppliers", () => {
    expect(() =>
      normalizePurchaseOrders([
        { po_number: "A", supplier_id: "S-1" },
        { po_number: "A", supplier_id: "S-2" },
      ]),
    ).toThrow(/more than one supplier_id/);
  });
});

describe("generateSeedSql with the real kit CSVs", () => {
  const { sql, counts } = generateSeedSql({
    parts: kit("parts"),
    customers: kit("customers"),
    customer_part_xref: kit("customer_part_xref"),
    suppliers: kit("suppliers"),
    our_purchase_orders: kit("our_purchase_orders"),
  });

  it("produces the expected row counts", () => {
    expect(counts).toEqual({
      parts: 15,
      customers: 4,
      customer_part_xref: 4,
      suppliers: 2,
      our_purchase_orders: 2,
      our_purchase_order_lines: 4,
    });
  });

  it("escapes kit descriptions correctly", () => {
    expect(sql).toContain(`'Steel mounting bracket, 4" x 4" x 3/8", galvanized'`);
    expect(sql).toContain("'Bar grating panel, 3'' x 10'', galvanized'");
    expect(sql).toContain(`'A36 plate 1" x 48" x 96"'`);
  });

  it("matches the committed seed migration", () => {
    const dir = path.join("supabase", "migrations");
    const file = readdirSync(dir).find((f) => f.endsWith("_seed_reference_data.sql"));
    expect(file).toBeDefined();
    expect(readFileSync(path.join(dir, file!), "utf8")).toBe(sql);
  });
});
