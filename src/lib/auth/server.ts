import "server-only";

import type { User } from "@supabase/supabase-js";
import { redirect } from "next/navigation";

import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * The signed-in user, checked with Supabase Auth (getUser contacts the auth
 * server, so a forged or revoked cookie fails). Null when signed out.
 */
export async function getCurrentUser(): Promise<User | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  return data.user;
}

export function unauthorized(): Response {
  return Response.json({ error: "Not signed in." }, { status: 401 });
}

/**
 * For route handlers and server actions: the user, or a 401 response.
 *   const auth = await requireUser(); if (auth instanceof Response) return auth;
 */
export async function requireUser(): Promise<User | Response> {
  return (await getCurrentUser()) ?? unauthorized();
}

/** For server pages: the user, or a redirect to /login (the proxy normally gets there first). */
export async function requirePageUser(): Promise<User> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}
