/**
 * Generates the seed migration from docs/kit/seed_data/*.csv.
 *
 *   npx tsx scripts/generate-seed.ts
 *
 * Re-running overwrites the existing *_seed_reference_data.sql migration
 * (or creates one with a fresh timestamp). Note: a migration that has already
 * been pushed is not re-applied; add a new migration for later data changes.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { generateSeedSql } from "./lib/seed-sql";

const SEED_DIR = path.join("docs", "kit", "seed_data");
const MIGRATIONS_DIR = path.join("supabase", "migrations");
const SUFFIX = "_seed_reference_data.sql";

function read(name: string): string {
  return readFileSync(path.join(SEED_DIR, `${name}.csv`), "utf8");
}

function utcTimestamp(): string {
  return new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);
}

const { sql, counts } = generateSeedSql({
  parts: read("parts"),
  customers: read("customers"),
  customer_part_xref: read("customer_part_xref"),
  suppliers: read("suppliers"),
  our_purchase_orders: read("our_purchase_orders"),
});

const existing = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(SUFFIX));
if (existing.length > 1) {
  throw new Error(`More than one seed migration found: ${existing.join(", ")}`);
}
const fileName = existing[0] ?? `${utcTimestamp()}${SUFFIX}`;
const outPath = path.join(MIGRATIONS_DIR, fileName);
writeFileSync(outPath, sql);

console.log(`Wrote ${outPath}`);
for (const [table, n] of Object.entries(counts)) console.log(`  ${table}: ${n}`);
