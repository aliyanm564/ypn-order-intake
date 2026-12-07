/**
 * Supabase admin client for command-line scripts.
 * (src/lib/supabase/admin.ts can't be used here: it imports "server-only".)
 */
import { existsSync } from "node:fs";

import { createClient } from "@supabase/supabase-js";

import type { Database } from "../../src/lib/database.types";

export function loadEnvLocal(): void {
  if (existsSync(".env.local")) process.loadEnvFile(".env.local");
}

export function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing ${name} (set it in .env.local)`);
  return value;
}

export function createScriptAdminClient() {
  loadEnvLocal();
  return createClient<Database>(
    requireEnv("NEXT_PUBLIC_SUPABASE_URL"),
    requireEnv("SUPABASE_SECRET_KEY"),
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}

export const BUCKETS = ["intake", "customer-folders"] as const;
