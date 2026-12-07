/**
 * Compares saved extraction fixtures with the answer key.
 *
 *   npm run compare:samples
 *   npm run compare:samples -- --only PO_03
 *   npm run compare:samples -- --verbose     # also list PASS / SKIPPED fields
 *   npm run compare:samples -- --full        # run validateOrder too and compare EVERY
 *                                            # answer-key field (CSV reference data)
 *
 * Default mode compares extraction only (later-phase fields SKIPPED).
 * Exits non-zero if any field fails or a fixture is missing. No API calls.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import {
  answerKeySchema,
  compareExtraction,
  type PoComparison,
  summarize,
} from "../src/lib/eval/compare-extraction";
import { purchaseOrderExtractionSchema } from "../src/lib/extraction/schema";
import { loadCsvRefData } from "./lib/csv-ref-data";
import { loadAnswers, printFullReport, runFullComparison } from "./lib/full-compare";

const ANSWER_KEY = path.join("docs", "kit", "test_answers", "customer_po_answers.json");
const FIXTURES = path.join("tests", "fixtures", "extractions");

function argValue(flag: string): string | undefined {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const verbose = process.argv.includes("--verbose");
const only = argValue("--only")?.split(",").map((s) => s.trim()).filter(Boolean);

if (process.argv.includes("--full")) {
  const refData = { ...loadCsvRefData(), existingOrders: [] };
  const failures = printFullReport(runFullComparison(loadAnswers(only), refData), verbose);
  process.exit(failures > 0 ? 1 : 0);
}

const answers = answerKeySchema
  .parse(JSON.parse(readFileSync(ANSWER_KEY, "utf8")))
  .filter((a) => !only || only.some((prefix) => a.file.startsWith(prefix)));

const show = (v: unknown) => JSON.stringify(v);
const comparisons: PoComparison[] = [];
let missing = 0;

for (const answer of answers) {
  const fixturePath = path.join(FIXTURES, `${path.parse(answer.file).name}.json`);
  console.log(`\n${answer.file}`);
  if (!existsSync(fixturePath)) {
    missing++;
    console.log(`  FAIL     no fixture at ${fixturePath} (run npm run extract:samples)`);
    continue;
  }
  const fixture = JSON.parse(readFileSync(fixturePath, "utf8"));
  const comparison = compareExtraction(answer, purchaseOrderExtractionSchema.parse(fixture.data));
  comparisons.push(comparison);

  for (const r of comparison.results) {
    if (r.status === "FAIL") {
      console.log(`  FAIL     ${r.field}: expected ${show(r.expected)}, got ${show(r.got)}${r.note ? ` (${r.note})` : ""}`);
    } else if (verbose || r.note?.startsWith("expected null")) {
      console.log(`  ${r.status.padEnd(8)} ${r.field}${r.note ? ` - ${r.note}` : ""}`);
    }
  }
  const c = summarize([comparison]);
  console.log(`  -> ${c.PASS} pass, ${c.FAIL} fail, ${c.SKIPPED} skipped`);
}

const total = summarize(comparisons);
console.log(
  `\nSummary: ${answers.length} POs, ${total.PASS} PASS, ${total.FAIL + missing} FAIL, ${total.SKIPPED} SKIPPED` +
    (missing ? ` (${missing} missing fixture(s))` : ""),
);
process.exitCode = total.FAIL + missing > 0 ? 1 : 0;
