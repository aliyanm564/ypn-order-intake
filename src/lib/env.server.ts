import "server-only";

import { z } from "zod";

import { formatEnvError, getPublicEnv, type PublicEnv } from "@/lib/env";

/**
 * Server-only environment variables. Importing this file from a Client
 * Component fails the build, so secrets can never reach the browser.
 *
 * Validation is lazy (on first call), so `next build` works without real keys.
 */
const serverEnvSchema = z.object({
  ANTHROPIC_API_KEY: z.string().min(1),
  ANTHROPIC_MODEL: z.string().min(1).default("claude-sonnet-5-5"),
  ANTHROPIC_EFFORT: z.enum(["low", "medium", "high", "xhigh", "max"]).optional(),
  SUPABASE_SECRET_KEY: z.string().min(1),
  RESEND_API_KEY: z.string().min(1),
  RESEND_FROM_EMAIL: z
    .string()
    .min(1)
    .default("Prairieforge Orders <onboarding@resend.dev>"),
  DEMO_REDIRECT_ALL_EMAIL_TO: z.email(),
  DAILY_AI_CALL_LIMIT: z.coerce.number().int().positive().default(50),
});

export type ServerEnv = z.infer<typeof serverEnvSchema> & PublicEnv;

let cachedServerEnv: ServerEnv | undefined;

export function getServerEnv(): ServerEnv {
  if (!cachedServerEnv) {
    const parsed = serverEnvSchema.safeParse({
      ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
      ANTHROPIC_MODEL: process.env.ANTHROPIC_MODEL || undefined,
      ANTHROPIC_EFFORT: process.env.ANTHROPIC_EFFORT || undefined,
      SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY,
      RESEND_API_KEY: process.env.RESEND_API_KEY,
      RESEND_FROM_EMAIL: process.env.RESEND_FROM_EMAIL || undefined,
      DEMO_REDIRECT_ALL_EMAIL_TO: process.env.DEMO_REDIRECT_ALL_EMAIL_TO,
      DAILY_AI_CALL_LIMIT: process.env.DAILY_AI_CALL_LIMIT || undefined,
    });
    if (!parsed.success) {
      throw new Error(formatEnvError("server", parsed.error));
    }
    cachedServerEnv = { ...getPublicEnv(), ...parsed.data };
  }
  return cachedServerEnv;
}
