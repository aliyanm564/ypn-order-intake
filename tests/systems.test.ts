/** Phase 7 helpers (no network): labels, diff rendering, folder tree, CSV, sorting, formatting. */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { formatCad, formatCadValue, formatCalgaryDateTime, formatDate } from "@/lib/intake/format";
import { toCsv, csvCell } from "@/lib/systems/csv";
import { diffRows, fieldLabel } from "@/lib/systems/diff-render";
import { buildFolderTree } from "@/lib/systems/folders";
import { ACTION_LABELS, actionLabel, crmActivityLabel, isFailureAction } from "@/lib/systems/labels";
import { ORDER_LOG_CSV_COLUMNS, type OrderLogRow, sortOrderLog } from "@/lib/systems/order-log";

// ---------------------------------------------------------------------------
// Action labels: every code written anywhere in the app has one
// ---------------------------------------------------------------------------

function filesUnder(dir: string, exts: string[]): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return filesUnder(full, exts);
    return exts.some((e) => name.endsWith(e)) ? [full] : [];
  });
}

/** Action codes passed to the activity log in src/ (TS) and in SQL functions. */
function actionCodesInSource(): Set<string> {
  const codes = new Set<string>();
  const tsPatterns = [/\b(?:logActivity|safeLog|log)\(\s*"([a-z_]+)"/g, /\baction:\s*"([a-z_]+)"/g];
  for (const file of filesUnder("src", [".ts", ".tsx"])) {
    const text = readFileSync(file, "utf8");
    for (const re of tsPatterns) for (const m of text.matchAll(re)) codes.add(m[1]);
  }
  const sqlPattern = /insert into public\.activity_log\s*\([^)]*\)\s*values\s*\([^']*'([a-z_]+)'/gi;
  for (const file of filesUnder("supabase/migrations", [".sql"])) {
    for (const m of readFileSync(file, "utf8").matchAll(sqlPattern)) codes.add(m[1]);
  }
  return codes;
}

describe("action labels", () => {
  const used = actionCodesInSource();

  it("finds the action codes in the source (sanity check of the scan)", () => {
    for (const code of ["document_uploaded", "extraction_completed", "fields_edited", "order_approved", "confirmation_sent", "demo_reset"]) {
      expect(used, code).toContain(code);
    }
  });

  it("has a plain-English label for every action code the app writes", () => {
    const missing = [...used].filter((c) => !(c in ACTION_LABELS)).sort();
    expect(missing, `add these to ACTION_LABELS in src/lib/systems/labels.ts`).toEqual([]);
  });

  it("maps codes to labels and humanises unknown ones", () => {
    expect(actionLabel("fields_edited")).toBe("Edited fields");
    expect(actionLabel("order_approved")).toBe("Approved the order");
    expect(actionLabel("something_new")).toBe("Something new");
    expect(isFailureAction("pdf_filing_failed")).toBe(true);
    expect(isFailureAction("pdf_filed")).toBe(false);
    expect(crmActivityLabel("confirmation_sent")).toBe("Confirmation emailed");
  });
});

// ---------------------------------------------------------------------------

describe("before/after rendering for fields_edited", () => {
  it("names fields in plain words", () => {
    expect(fieldLabel("lines[line=1].unit_price")).toBe("Line 1: PO price");
    expect(fieldLabel("lines[line=3].part_override")).toBe("Line 3: matched part");
    expect(fieldLabel("required_date")).toBe("Required date");
    expect(fieldLabel("new_customer.name")).toBe("New customer: name");
    expect(fieldLabel("mystery_field")).toBe("mystery_field");
  });

  it("builds rows from the diff, including removed lines and blanks", () => {
    const rows = diffRows({
      changes: [
        { field: "lines[line=1].unit_price", before: 298, after: 300 },
        { field: "notes", before: null, after: "Call first" },
        { field: "lines[line=3]", before: { line: 3, part_number_as_written: "PF-CVR-2400", description: "Panneau", qty: 6 }, after: null },
        { field: "customer_override", before: null, after: { kind: "existing", customer_id: "C-1001" } },
      ],
    });
    expect(rows).toEqual([
      { field: "Line 1: PO price", before: "298", after: "300" },
      { field: "Notes", before: "(blank)", after: "Call first" },
      { field: "Line 3", before: "6 x PF-CVR-2400 Panneau", after: "(removed)" },
      { field: "Customer", before: "(blank)", after: "C-1001" },
    ]);
  });

  it("returns nothing for details that aren't a diff", () => {
    expect(diffRows(null)).toEqual([]);
    expect(diffRows({ changes: "nope" })).toEqual([]);
    expect(diffRows({ changes: [{ nope: 1 }] })).toEqual([]);
  });
});

// ---------------------------------------------------------------------------

describe("folder tree", () => {
  const customers = [
    { customer_id: "C-1002", name: "Lakeshore Process Equipment Ltd.", folder: "/Customers/Lakeshore Process Equipment" },
    { customer_id: "C-1001", name: "Bowridge Energy Services Inc.", folder: "/Customers/Bowridge Energy Services" },
    { customer_id: "C-1005", name: "Kestrel Agri Solutions Corp.", folder: "/Customers/Kestrel Agri Solutions" },
  ];
  const files = [
    { id: "f1", customer_id: "C-1001", file_name: "BES-PO-24187.pdf", created_at: "2026-12-08T18:00:00Z", copied_at: "2026-12-08T18:00:02Z", so_number: "SO-2026-00001" },
    { id: "f2", customer_id: "C-1005", file_name: "KAS-00412.pdf", created_at: "2026-12-08T19:00:00Z", copied_at: null, so_number: "SO-2026-00002" },
  ];

  it("lists every customer's folder, sorted by name, including empty ones", () => {
    const tree = buildFolderTree(customers, files);
    expect(tree.map((f) => f.name)).toEqual(["Bowridge Energy Services", "Kestrel Agri Solutions", "Lakeshore Process Equipment"]);
    expect(tree.find((f) => f.customerId === "C-1002")?.files).toEqual([]);
  });

  it("puts files in their customer's folder and marks unfinished copies as pending", () => {
    const tree = buildFolderTree(customers, files);
    expect(tree[0].files).toMatchObject([{ id: "f1", pending: false, so_number: "SO-2026-00001" }]);
    expect(tree[1].files).toMatchObject([{ id: "f2", pending: true }]);
  });

  it("shows the newest file first", () => {
    const more = [...files, { ...files[0], id: "f3", file_name: "BES-PO-99999.pdf", created_at: "2026-12-09T10:00:00Z" }];
    expect(buildFolderTree(customers, more)[0].files.map((f) => f.id)).toEqual(["f3", "f1"]);
  });
});

// ---------------------------------------------------------------------------

describe("CSV export", () => {
  it("quotes commas, quotes and line breaks; keeps accents", () => {
    expect(csvCell("plain")).toBe("plain");
    expect(csvCell('Smith, "Big" Co')).toBe('"Smith, ""Big"" Co"');
    expect(csvCell("line1\nline2")).toBe('"line1\nline2"');
    expect(csvCell("Groupe Saint-Laurent Industriel inc.")).toBe("Groupe Saint-Laurent Industriel inc.");
    expect(csvCell("Métal Québécois ltée")).toBe("Métal Québécois ltée");
    expect(csvCell(null)).toBe("");
    expect(csvCell(12.5)).toBe("12.5");
  });

  const row = (over: Partial<OrderLogRow>): OrderLogRow => ({
    id: "1",
    order_date: "2026-12-08",
    logged_at: "2026-12-08T18:00:00Z",
    customer_id: "C-1001",
    customer_name: "Bowridge Energy Services Inc.",
    customer_po_number: "BES-PO-24187",
    so_number: "SO-2026-00001",
    subtotal: 4514.4,
    required_date: "2026-12-12",
    required_date_raw: "2026-12-12",
    approved_by_email: "op@example.com",
    ...over,
  });

  it("exports the order log with a BOM, a header row and CRLF line endings", () => {
    const csv = toCsv([row({}), row({ id: "2", customer_name: 'Québec "Acier", inc.', subtotal: 1000, required_date: null, required_date_raw: "ASAP" })], ORDER_LOG_CSV_COLUMNS);
    expect(csv.startsWith("﻿")).toBe(true);
    const lines = csv.slice(1).split("\r\n");
    expect(lines[0]).toBe("Date,Customer ID,Customer,PO number,SO number,Subtotal (CAD),Required date,Approved by");
    expect(lines[1]).toBe("2026-12-08,C-1001,Bowridge Energy Services Inc.,BES-PO-24187,SO-2026-00001,4514.40,2026-12-12,op@example.com");
    expect(lines[2]).toBe('2026-12-08,C-1001,"Québec ""Acier"", inc.",BES-PO-24187,SO-2026-00001,1000.00,ASAP,op@example.com');
    expect(lines[3]).toBe("");
  });

  it("sorts by any column, empty values last", () => {
    const rows = [
      row({ id: "a", subtotal: 300, customer_name: "Zeta", required_date: null }),
      row({ id: "b", subtotal: 100, customer_name: "Alpha", required_date: "2026-12-20" }),
      row({ id: "c", subtotal: 200, customer_name: "Mu", required_date: "2026-12-10" }),
    ];
    expect(sortOrderLog(rows, "subtotal", "asc").map((r) => r.id)).toEqual(["b", "c", "a"]);
    expect(sortOrderLog(rows, "customer_name", "desc").map((r) => r.id)).toEqual(["a", "c", "b"]);
    expect(sortOrderLog(rows, "required_date", "asc").map((r) => r.id)).toEqual(["c", "b", "a"]);
    expect(sortOrderLog(rows, "required_date", "desc").map((r) => r.id)).toEqual(["b", "c", "a"]);
  });
});

// ---------------------------------------------------------------------------

describe("money and date formatting", () => {
  it("formats CAD", () => {
    expect(formatCad(4514.4)).toBe("$4,514.40");
    expect(formatCad(null)).toBe("-");
    expect(formatCadValue("4740.12")).toBe("$4,740.12");
    expect(formatCadValue(0)).toBe("$0.00");
    expect(formatCadValue(null)).toBe("-");
    expect(formatCadValue("abc")).toBe("-");
  });

  it("formats calendar dates without a time-zone shift", () => {
    expect(formatDate("2026-12-12")).toBe("Dec 12, 2026");
    expect(formatDate("2027-01-01")).toBe("Jan 1, 2027");
    expect(formatDate(null)).toBe("-");
    expect(formatDate("soon")).toBe("-");
  });

  it("shows timestamps in Calgary time", () => {
    // 2026-12-08 06:30 UTC is still Dec 7 (11:30 p.m.) in Calgary.
    const text = formatCalgaryDateTime("2026-12-08T06:30:00Z").replace(/\s/g, " ");
    expect(text).toMatch(/^Dec 7, 2026,? 11:30 p\.m\.$/);
    // Summer: UTC-6.
    expect(formatCalgaryDateTime("2026-07-01T18:00:00Z").replace(/\s/g, " ")).toMatch(/^Jul 1, 2026,? 12:00 p\.m\.$/);
  });
});
