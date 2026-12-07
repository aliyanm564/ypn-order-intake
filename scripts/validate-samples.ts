/**
 * Full answer-key comparison using reference data loaded from the LIVE
 * database, plus a direct check that the seeded tables equal the CSVs.
 *
 *   npm run validate:samples
 *   npm run validate:samples -- --verbose
 *
 * Read-only: no writes. Runs under the "react-server" export condition so
 * the server-only loader can be imported from the command line.
 */
import { loadRefData } from "@/lib/validation/load-ref-data";

import { loadCsvRefData } from "./lib/csv-ref-data";
import { loadAnswers, printFullReport, runFullComparison } from "./lib/full-compare";

const stable = (rows: object[], key: (r: never) => string) =>
  JSON.stringify([...rows].sort((a, b) => key(a as never).localeCompare(key(b as never))));

async function main() {
  process.loadEnvFile(".env.local");
  const verbose = process.argv.includes("--verbose");

  const db = await loadRefData();
  const csv = loadCsvRefData();

  // 1. The seeded tables match the CSVs exactly.
  console.log("Reference data: database vs docs/kit/seed_data CSVs");
  let refFailures = 0;
  const tables = [
    ["parts", db.parts, csv.parts, (r: { part_number: string }) => r.part_number],
    ["customers", db.customers, csv.customers, (r: { customer_id: string }) => r.customer_id],
    ["customer_part_xref", db.xref, csv.xref, (r: { customer_id: string; customer_part_number: string }) => `${r.customer_id}|${r.customer_part_number}`],
  ] as const;
  for (const [name, fromDb, fromCsv, key] of tables) {
    const same = stable(fromDb as object[], key as never) === stable(fromCsv as object[], key as never);
    if (!same) refFailures++;
    console.log(`  ${same ? "PASS" : "FAIL"}  ${name}: ${fromDb.length} rows in database, ${fromCsv.length} in CSV${same ? ", identical" : ", DIFFERENT"}`);
  }
  console.log(`  INFO  ${db.existingOrders.length} document(s) count for the duplicate check`);

  // 2. Full comparison with database reference data.
  const failures = printFullReport(runFullComparison(loadAnswers(), db), verbose);
  process.exitCode = failures + refFailures > 0 ? 1 : 0;
}

main().catch((err) => {
  console.error(`FAILED: ${(err as Error).message}`);
  process.exitCode = 1;
});
