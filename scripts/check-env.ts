/**
 * Checks that every key in .env.local actually works.
 *
 *   npm run check:env                 # Anthropic + Supabase (publishable + secret)
 *   npm run check:env -- --send-email # also sends one Resend test email
 *
 * Prints PASS/FAIL per service with the real error message on failure.
 * Never prints key values: any secret that shows up in an error is redacted.
 */
import { existsSync } from "node:fs";

import Anthropic from "@anthropic-ai/sdk";
import { createClient } from "@supabase/supabase-js";
import { Resend } from "resend";

const ENV_FILE = ".env.local";
const SECRET_NAMES = [
  "ANTHROPIC_API_KEY",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "SUPABASE_SECRET_KEY",
  "RESEND_API_KEY",
] as const;

if (existsSync(ENV_FILE)) {
  process.loadEnvFile(ENV_FILE);
} else {
  console.warn(`WARN  ${ENV_FILE} not found; using the current environment only.`);
}

const sendEmail = process.argv.includes("--send-email");

function redact(text: string): string {
  let out = text;
  for (const name of SECRET_NAMES) {
    const value = process.env[name];
    if (value && value.length >= 4) out = out.split(value).join(`[${name}]`);
  }
  return out;
}

function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === "object" && err !== null) return JSON.stringify(err);
  return String(err);
}

function requireVars(...names: string[]): void {
  const missing = names.filter((n) => !process.env[n]?.trim());
  if (missing.length > 0) throw new Error(`missing ${missing.join(", ")}`);
}

type Check = { name: string; run: () => Promise<string | void> };

const checks: Check[] = [
  {
    name: "Anthropic API (ANTHROPIC_API_KEY + ANTHROPIC_MODEL)",
    async run() {
      requireVars("ANTHROPIC_API_KEY", "ANTHROPIC_MODEL");
      const model = process.env.ANTHROPIC_MODEL!;
      const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
      const res = await client.messages.create({
        model,
        max_tokens: 64,
        output_config: { effort: "low" },
        messages: [{ role: "user", content: "Reply with the single word: ok" }],
      });
      return `model ${res.model}, stop_reason ${res.stop_reason}`;
    },
  },
  {
    name: "Supabase publishable key (NEXT_PUBLIC_SUPABASE_URL + NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY)",
    async run() {
      requireVars("NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
      const url = new URL("/auth/v1/settings", process.env.NEXT_PUBLIC_SUPABASE_URL);
      const res = await fetch(url, {
        headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY! },
      });
      if (!res.ok) {
        const body = await res.text();
        throw new Error(`HTTP ${res.status}: ${body.slice(0, 300)}`);
      }
      return `auth settings reachable (HTTP ${res.status})`;
    },
  },
  {
    name: "Supabase secret key (SUPABASE_SECRET_KEY)",
    async run() {
      requireVars("NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SECRET_KEY");
      const supabase = createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.SUPABASE_SECRET_KEY!,
        { auth: { persistSession: false, autoRefreshToken: false } },
      );
      const { data, error } = await supabase.auth.admin.listUsers({ perPage: 1 });
      if (error) throw error;
      return `auth.admin.listUsers ok (${data.users.length} user(s) on first page)`;
    },
  },
];

if (sendEmail) {
  checks.push({
    name: "Resend email (RESEND_API_KEY -> DEMO_REDIRECT_ALL_EMAIL_TO)",
    async run() {
      requireVars("RESEND_API_KEY", "RESEND_FROM_EMAIL", "DEMO_REDIRECT_ALL_EMAIL_TO");
      const resend = new Resend(process.env.RESEND_API_KEY);
      const { data, error } = await resend.emails.send({
        from: process.env.RESEND_FROM_EMAIL!,
        to: process.env.DEMO_REDIRECT_ALL_EMAIL_TO!,
        subject: "Prairieforge Order Intake: check:env test email",
        text: "If you can read this, Resend is configured correctly.",
      });
      if (error) throw new Error(`${error.name}: ${error.message}`);
      return `sent (id ${data?.id})`;
    },
  });
}

async function main() {
  let failures = 0;
  for (const check of checks) {
    try {
      const detail = await check.run();
      console.log(`PASS  ${check.name}${detail ? ` - ${redact(detail)}` : ""}`);
    } catch (err) {
      failures++;
      console.log(`FAIL  ${check.name}\n      ${redact(errorMessage(err))}`);
    }
  }
  if (!sendEmail) {
    console.log("SKIP  Resend email (run with --send-email to send one test email)");
  }
  console.log(failures === 0 ? "\nAll checks passed." : `\n${failures} check(s) failed.`);
  process.exitCode = failures === 0 ? 0 : 1;
}

void main();
