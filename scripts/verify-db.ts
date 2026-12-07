/**
 * Verifies the live Supabase project against the Phase 1 requirements.
 *
 *   npm run db:verify           # asks for confirmation (the last check resets the demo)
 *   npm run db:verify -- --yes  # no prompt
 *
 * Uses .env.local (publishable + secret keys) and, for catalog checks, the
 * pinned Supabase CLI (`supabase db query --remote --read-only`), which needs you to
 * be logged in to the CLI and linked to the project.
 *
 * WARNING: the final check runs the full demo reset (storage + reset_demo()),
 * which wipes all workflow data. That also cleans up the test rows it inserts.
 */
import { execFileSync } from "node:child_process";
import path from "node:path";

import { createClient } from "@supabase/supabase-js";

import type { Database } from "../src/lib/database.types";
import { BUCKETS, createScriptAdminClient, requireEnv } from "./lib/admin-client";
import { confirmReset, resetDemo } from "./lib/demo-reset";

type PublicTable = keyof Database["public"]["Tables"];

const EXPECTED_SEED: Partial<Record<PublicTable, number>> = {
  parts: 15,
  customers: 4,
  customer_part_xref: 4,
  suppliers: 2,
  our_purchase_orders: 2,
  our_purchase_order_lines: 4,
};

const ALL_TABLES: PublicTable[] = [
  "parts",
  "customers",
  "customer_part_xref",
  "suppliers",
  "our_purchase_orders",
  "our_purchase_order_lines",
  "intake_documents",
  "erp_sales_orders",
  "erp_sales_order_lines",
  "crm_activity",
  "order_log",
  "customer_folder_files",
  "outbox_emails",
  "activity_log",
  "ai_calls",
];

const admin = createScriptAdminClient();
const anon = createClient<Database>(
  requireEnv("NEXT_PUBLIC_SUPABASE_URL"),
  requireEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"),
  { auth: { persistSession: false, autoRefreshToken: false } },
);

// The pinned Supabase CLI from devDependencies.
const SUPABASE_BIN = path.join("node_modules", ".bin", "supabase");

/** Runs a read-only SQL query on the linked project through the Supabase CLI. */
function catalogQuery<T>(sql: string): T[] {
  const out = execFileSync(
    SUPABASE_BIN,
    ["db", "query", "--remote", "--read-only", "--output-format", "json", sql],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );
  const start = out.indexOf("{");
  if (start < 0) throw new Error(`unexpected CLI output: ${out.slice(0, 200)}`);
  const parsed = JSON.parse(out.slice(start)) as { rows?: T[] };
  if (!Array.isArray(parsed.rows)) throw new Error("CLI output has no rows");
  return parsed.rows;
}

async function seedCounts(): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const table of Object.keys(EXPECTED_SEED) as PublicTable[]) {
    const { count, error } = await admin.from(table).select("*", { count: "exact", head: true });
    if (error) throw new Error(`${table}: ${error.message}`);
    counts[table] = count ?? -1;
  }
  return counts;
}

function assertSeedCounts(counts: Record<string, number>): string {
  const wrong = Object.entries(EXPECTED_SEED).filter(([t, n]) => counts[t] !== n);
  if (wrong.length) {
    throw new Error(wrong.map(([t, n]) => `${t}: expected ${n}, got ${counts[t]}`).join("; "));
  }
  return Object.entries(counts).map(([t, n]) => `${t}=${n}`).join(", ");
}

function edmontonYear(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Edmonton", year: "numeric" }).format(
    new Date(),
  );
}

type Check = { name: string; run: () => Promise<string> };

const checks: Check[] = [
  {
    name: "Seed row counts",
    run: async () => assertSeedCounts(await seedCounts()),
  },
  {
    name: "RLS enabled on every public table",
    run: async () => {
      const rows = catalogQuery<{ relname: string; relrowsecurity: boolean }>(
        "select c.relname, c.relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace " +
          "where n.nspname = 'public' and c.relkind in ('r', 'p') order by 1",
      );
      const off = rows.filter((r) => !r.relrowsecurity).map((r) => r.relname);
      if (off.length) throw new Error(`RLS is OFF on: ${off.join(", ")}`);
      const missing = ALL_TABLES.filter((t) => !rows.some((r) => r.relname === t));
      if (missing.length) throw new Error(`tables not found: ${missing.join(", ")}`);
      return `${rows.length} tables, all with RLS on`;
    },
  },
  {
    name: "Publishable key without login reads nothing",
    run: async () => {
      const leaks: string[] = [];
      let errors = 0;
      for (const table of ALL_TABLES) {
        const { data, error } = await anon.from(table).select("*").limit(1);
        if (error) errors++;
        else if (data.length > 0) leaks.push(table);
      }
      if (leaks.length) throw new Error(`anon could read rows from: ${leaks.join(", ")}`);
      return `parts, customers and ${ALL_TABLES.length - 2} other tables: ${errors} denied, ${ALL_TABLES.length - errors} empty`;
    },
  },
  {
    name: "Storage buckets exist and are private (PDF only, 10 MB)",
    run: async () => {
      const notes: string[] = [];
      for (const id of BUCKETS) {
        const { data, error } = await admin.storage.getBucket(id);
        if (error) throw new Error(`${id}: ${error.message}`);
        if (data.public) throw new Error(`${id} is PUBLIC`);
        const mimes = data.allowed_mime_types ?? [];
        if (data.file_size_limit !== 10 * 1024 * 1024 || mimes.join() !== "application/pdf") {
          throw new Error(
            `${id}: file_size_limit=${data.file_size_limit}, allowed_mime_types=${JSON.stringify(mimes)}`,
          );
        }
        notes.push(`${id} private`);
      }
      return notes.join(", ");
    },
  },
  {
    name: "next_so_number() format",
    run: async () => {
      const { data, error } = await admin.rpc("next_so_number");
      if (error) throw new Error(error.message);
      const year = edmontonYear();
      if (!new RegExp(`^SO-${year}-\\d{5,}$`).test(data)) {
        throw new Error(`got ${JSON.stringify(data)}, expected SO-${year}-#####`);
      }
      return data;
    },
  },
  {
    name: "activity_log hash chain (two inserts)",
    run: async () => {
      // id and hash are placeholders: the trigger must overwrite both.
      const rows: Database["public"]["Tables"]["activity_log"]["Insert"][] = [
        { id: 0, hash: "forged", action: "verify.test_one", details: { check: 1 } },
        {
          id: 0,
          hash: "forged",
          action: "verify.test_two",
          actor_email: "verify@prairieforge.example",
          details: { before: { qty: 1 }, after: { qty: 2 } },
        },
      ];
      const inserted = [];
      for (const row of rows) {
        const { data, error } = await admin.from("activity_log").insert(row).select().single();
        if (error) throw new Error(`insert: ${error.message}`);
        inserted.push(data);
      }
      const [a, b] = inserted;
      const hex = /^[0-9a-f]{64}$/;
      if (!hex.test(a.hash) || !hex.test(b.hash)) throw new Error("hash is not a sha256 hex digest");
      if (a.id === 0 || b.id <= a.id) throw new Error(`ids not assigned in order (${a.id}, ${b.id})`);
      if (b.prev_hash !== a.hash) throw new Error("second row's prev_hash is not the first row's hash");
      const { data: chain, error } = await admin.rpc("verify_activity_log_chain");
      if (error) throw new Error(`verify_activity_log_chain: ${error.message}`);
      const result = chain as { valid: boolean; rows_checked: number; reason?: string };
      if (!result.valid) throw new Error(`chain invalid: ${JSON.stringify(result)}`);
      return `ids ${a.id}->${b.id}, prev_hash links, forged values replaced, full chain valid (${result.rows_checked} rows)`;
    },
  },
  {
    name: "activity_log rejects UPDATE and DELETE",
    run: async () => {
      const { data: last, error: readErr } = await admin
        .from("activity_log")
        .select("id, action")
        .order("id", { ascending: false })
        .limit(1)
        .single();
      if (readErr) throw new Error(`read: ${readErr.message}`);

      const upd = await admin.from("activity_log").update({ action: "tampered" }).eq("id", last.id);
      if (!upd.error) throw new Error("UPDATE was allowed");
      const del = await admin.from("activity_log").delete().eq("id", last.id);
      if (!del.error) throw new Error("DELETE was allowed");

      const { data: after } = await admin
        .from("activity_log")
        .select("action")
        .eq("id", last.id)
        .single();
      if (after?.action !== last.action) throw new Error("row changed despite the errors");
      return `UPDATE: "${upd.error.message}"; DELETE: "${del.error.message}"`;
    },
  },
  {
    name: "Demo reset runs and keeps seed data",
    run: async () => {
      await resetDemo(admin);
      const counts = await seedCounts();
      assertSeedCounts(counts);
      const { count, error } = await admin
        .from("activity_log")
        .select("*", { count: "exact", head: true });
      if (error) throw new Error(error.message);
      if (count !== 0) throw new Error(`activity_log still has ${count} rows`);
      const [seq] = catalogQuery<{ last_value: number; is_called: boolean }>(
        "select last_value, is_called from public.so_number_seq",
      );
      if (Number(seq.last_value) !== 1 || seq.is_called) {
        throw new Error(`SO sequence not restarted: ${JSON.stringify(seq)}`);
      }
      return "workflow + audit cleared, seed counts intact, SO sequence restarted";
    },
  },
];

async function main() {
  if (
    !process.argv.includes("--yes") &&
    !(await confirmReset("db:verify inserts test rows and ends with a full demo reset."))
  ) {
    console.log("Aborted. Nothing was changed.");
    process.exitCode = 1;
    return;
  }

  let failures = 0;
  for (const check of checks) {
    try {
      console.log(`PASS  ${check.name} - ${await check.run()}`);
    } catch (err) {
      failures++;
      console.log(`FAIL  ${check.name}\n      ${(err as Error).message}`);
    }
  }
  console.log(failures === 0 ? "\nAll checks passed." : `\n${failures} check(s) failed.`);
  process.exitCode = failures === 0 ? 0 : 1;
}

void main();
