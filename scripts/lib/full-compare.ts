/**
 * Full answer-key comparison: saved extraction fixtures -> validateOrder ->
 * every field of customer_po_answers.json. Shared by compare:samples --full
 * (CSV reference data) and validate:samples (live database reference data).
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import {
  type AnswerEntry,
  answerKeySchema,
  compareValidated,
  type FieldResult,
  type PoComparison,
  summarize,
} from "../../src/lib/eval/compare-extraction";
import { purchaseOrderExtractionSchema } from "../../src/lib/extraction/schema";
import { validateOrder } from "../../src/lib/validation/validate";
import type { RefData } from "../../src/lib/validation/types";

export const ANSWER_KEY = path.join("docs", "kit", "test_answers", "customer_po_answers.json");
export const FIXTURES = path.join("tests", "fixtures", "extractions");

export function loadAnswers(only?: string[]): AnswerEntry[] {
  return answerKeySchema
    .parse(JSON.parse(readFileSync(ANSWER_KEY, "utf8")))
    .filter((a) => !only || only.some((prefix) => a.file.startsWith(prefix)));
}

export function fixturePath(file: string): string {
  return path.join(FIXTURES, `${path.parse(file).name}.json`);
}

export type FullRun = { comparisons: PoComparison[]; missing: string[] };

export function runFullComparison(answers: AnswerEntry[], refData: RefData): FullRun {
  const comparisons: PoComparison[] = [];
  const missing: string[] = [];
  for (const answer of answers) {
    if (!existsSync(fixturePath(answer.file))) {
      missing.push(answer.file);
      continue;
    }
    const extracted = purchaseOrderExtractionSchema.parse(JSON.parse(readFileSync(fixturePath(answer.file), "utf8")).data);
    const order = validateOrder({ extracted, current: extracted, refData, documentId: `fixture:${answer.file}` });
    comparisons.push(compareValidated(answer, order));
  }
  return { comparisons, missing };
}

const show = (v: unknown) => JSON.stringify(v);

function printResult(r: FieldResult, verbose: boolean): void {
  if (r.status === "FAIL" || r.status === "KEY_ISSUE") {
    console.log(`  ${r.status.padEnd(9)} ${r.field}: expected ${show(r.expected)}, got ${show(r.got)}${r.note ? `\n            (${r.note})` : ""}`);
  } else if (verbose || r.field === "expected_flags" || r.note === "filled from CRM") {
    console.log(`  ${r.status.padEnd(9)} ${r.field}${r.note ? ` - ${r.note}` : ""}`);
  }
}

/** Prints the report and returns the number of failures (missing fixtures count). */
export function printFullReport(run: FullRun, verbose: boolean): number {
  for (const file of run.missing) console.log(`\n${file}\n  FAIL      no fixture at ${fixturePath(file)} (run npm run extract:samples)`);
  for (const c of run.comparisons) {
    console.log(`\n${c.file}`);
    c.results.forEach((r) => printResult(r, verbose));
    const s = summarize([c]);
    console.log(`  -> ${s.PASS} pass, ${s.FAIL} fail, ${s.KEY_ISSUE} key issue(s)`);
  }
  const total = summarize(run.comparisons);
  const failures = total.FAIL + run.missing.length;
  console.log(
    `\nSummary (full): ${run.comparisons.length + run.missing.length} POs, ${total.PASS} PASS, ${failures} FAIL, ` +
      `${total.KEY_ISSUE} KEY_ISSUE (answer-key issues, see notes)`,
  );
  return failures;
}
