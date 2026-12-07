/**
 * Shared demo-reset helpers: empty both storage buckets via the Storage API,
 * then call reset_demo(). Used by reset-demo.ts and verify-db.ts.
 */
import { createInterface } from "node:readline/promises";

import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "../../src/lib/database.types";
import { BUCKETS } from "./admin-client";

const PAGE = 1000;

/** Lists every object path in a bucket, walking folders recursively. */
async function listAllObjects(
  supabase: SupabaseClient<Database>,
  bucket: string,
  prefix = "",
): Promise<string[]> {
  const paths: string[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await supabase.storage
      .from(bucket)
      .list(prefix, { limit: PAGE, offset, sortBy: { column: "name", order: "asc" } });
    if (error) throw new Error(`list ${bucket}/${prefix}: ${error.message}`);
    for (const item of data) {
      const full = prefix ? `${prefix}/${item.name}` : item.name;
      // Folders come back with id === null.
      if (item.id === null) paths.push(...(await listAllObjects(supabase, bucket, full)));
      else paths.push(full);
    }
    if (data.length < PAGE) break;
  }
  return paths;
}

export async function emptyBucket(
  supabase: SupabaseClient<Database>,
  bucket: string,
): Promise<number> {
  const paths = await listAllObjects(supabase, bucket);
  for (let i = 0; i < paths.length; i += 100) {
    const { error } = await supabase.storage.from(bucket).remove(paths.slice(i, i + 100));
    if (error) throw new Error(`remove from ${bucket}: ${error.message}`);
  }
  return paths.length;
}

/** Empties both buckets, then runs reset_demo(). Returns objects removed per bucket. */
export async function resetDemo(
  supabase: SupabaseClient<Database>,
): Promise<Record<string, number>> {
  const removed: Record<string, number> = {};
  for (const bucket of BUCKETS) removed[bucket] = await emptyBucket(supabase, bucket);
  const { error } = await supabase.rpc("reset_demo");
  if (error) throw new Error(`reset_demo(): ${error.message}`);
  return removed;
}

/** Asks the user to type `reset`. Returns false when not run in a terminal. */
export async function confirmReset(intro: string): Promise<boolean> {
  if (!process.stdin.isTTY) {
    console.error("Not an interactive terminal. Re-run with --yes to skip the prompt.");
    return false;
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(
    `${intro}\nThis deletes ALL uploaded PDFs, filed copies, orders, emails, AI-call and audit records.\n` +
      "Seed data is kept. Type 'reset' to continue: ",
  );
  rl.close();
  return answer.trim().toLowerCase() === "reset";
}
