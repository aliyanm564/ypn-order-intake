/**
 * Full answer-key comparison: saved extraction fixtures -> validateOrder (CSV
 * reference data) -> every field in customer_po_answers.json, including
 * customer_id, part mapping, list prices, tax rate, CRM enrichment and the
 * exact flag set. Offline: never calls the API or the database.
 */
import { describe, expect, it } from "vitest";

import { answerFlagKey } from "@/lib/eval/compare-extraction";

import { loadCsvRefData } from "../scripts/lib/csv-ref-data";
import { fixturePath, loadAnswers, runFullComparison } from "../scripts/lib/full-compare";
import { existsSync } from "node:fs";

const answers = loadAnswers().filter((a) => existsSync(fixturePath(a.file)));
const run = runFullComparison(answers, { ...loadCsvRefData(), existingOrders: [] });

describe.skipIf(answers.length === 0)("full answer-key comparison (CSV reference data)", () => {
  it.each(run.comparisons.map((c) => [c.file, c] as const))("%s has no failing fields", (_file, comparison) => {
    expect(comparison.results.filter((r) => r.status === "FAIL")).toEqual([]);
  });

  it("produces exactly the expected flags (code + line) for every PO", () => {
    for (const c of run.comparisons) {
      expect(c.results.find((r) => r.field === "expected_flags")?.status, c.file).toBe("PASS");
    }
  });

  it("has only the one known answer-key issue (PO 4 line 3 our_part_number)", () => {
    const issues = run.comparisons.flatMap((c) =>
      c.results.filter((r) => r.status === "KEY_ISSUE").map((r) => `${c.file} ${r.field}`),
    );
    expect(issues).toEqual(answers.some((a) => a.file.startsWith("PO_04")) ? ["PO_04_GSLI_BC-2026-0917.pdf lines[3].our_part_number"] : []);
  });

  it("parses answer-key flags into code + line", () => {
    expect(answerFlagKey("PRICE_MISMATCH: line 1 PF-GRT-0450 PO $298.00 vs list $318.00")).toBe("PRICE_MISMATCH:line=1");
    expect(answerFlagKey("DATE_UNCLEAR: required date 'ASAP - before Dec 15' parsed as 2026-12-15")).toBe("DATE_UNCLEAR");
    expect(answerFlagKey("NEW_CUSTOMER: Kestrel Agri Solutions Corp. not found in CRM")).toBe("NEW_CUSTOMER");
  });
});
