import { z } from "zod";

/**
 * Public (browser-safe) environment variables.
 *
 * Only NEXT_PUBLIC_* values belong here. They are inlined into the client
 * bundle by Next.js, so each one must be referenced literally below.
 * Server-only secrets live in `@/lib/env.server`, which is guarded by
 * `import "server-only"`.
 *
 * Validation is lazy (on first call), so `next build` works without real keys.
 */
const publicEnvSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(1),
});

export type PublicEnv = z.infer<typeof publicEnvSchema>;

let cachedPublicEnv: PublicEnv | undefined;

export function getPublicEnv(): PublicEnv {
  if (!cachedPublicEnv) {
    const parsed = publicEnvSchema.safeParse({
      NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:
        process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    });
    if (!parsed.success) {
      throw new Error(formatEnvError("public", parsed.error));
    }
    cachedPublicEnv = parsed.data;
  }
  return cachedPublicEnv;
}

/** Lists which variables are missing/invalid. Never includes values. */
export function formatEnvError(kind: string, error: z.ZodError): string {
  const problems = error.issues
    .map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`)
    .join("\n");
  return `Invalid ${kind} environment variables (see .env.example):\n${problems}`;
}
