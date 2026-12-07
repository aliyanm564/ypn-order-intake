/**
 * Regression test: the saved extraction fixtures must still match the answer
 * key. Re-running extraction after a prompt or schema change overwrites the
 * fixtures, so a regression shows up here. Never calls the API; skipped when
 * no fixtures exist yet.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { answerKeySchema, compareExtraction } from "@/lib/eval/compare-extraction";
import { purchaseOrderExtractionSchema } from "@/lib/extraction/schema";

const answers = answerKeySchema.parse(
  JSON.parse(readFileSync(path.join("docs", "kit", "test_answers", "customer_po_answers.json"), "utf8")),
);
const fixturePath = (file: string) => path.join("tests", "fixtures", "extractions", `${path.parse(file).name}.json`);
const withFixtures = answers.filter((a) => existsSync(fixturePath(a.file)));

describe.skipIf(withFixtures.length === 0)("saved extraction fixtures vs answer key", () => {
  it.each(withFixtures.map((a) => [a.file, a] as const))("%s has no failing fields", (_file, answer) => {
    const fixture = JSON.parse(readFileSync(fixturePath(answer.file), "utf8"));
    const data = purchaseOrderExtractionSchema.parse(fixture.data);
    const failures = compareExtraction(answer, data).results.filter((r) => r.status === "FAIL");
    expect(failures).toEqual([]);
  });
});
