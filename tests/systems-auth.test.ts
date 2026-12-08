/**
 * The Phase 7 routes refuse signed-out requests (401) and do nothing else.
 * Supabase is mocked: getUser() returns no user. No network.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: null }, error: { message: "no session" } }) },
    from: () => {
      throw new Error("must not query the database when signed out");
    },
  }),
}));
const adminCalled = vi.fn();
vi.mock("@/lib/supabase/admin", () => ({
  createSupabaseAdminClient: () => {
    adminCalled();
    throw new Error("must not use the admin client when signed out");
  },
}));
const resetCalled = vi.fn();
vi.mock("@/lib/demo/reset", () => ({ resetDemo: resetCalled, BUCKETS: [] }));

const ID = "55555555-5555-4555-8555-555555555555";

describe("signed-out requests get 401", () => {
  it("POST /api/demo/reset", async () => {
    const { POST } = await import("@/app/api/demo/reset/route");
    const res = await POST(new Request("http://x/api/demo/reset", { method: "POST", body: JSON.stringify({ confirm: "RESET" }) }));
    expect(res.status).toBe(401);
    expect(resetCalled).not.toHaveBeenCalled();
  });

  it("GET /api/activity/verify", async () => {
    const { GET } = await import("@/app/api/activity/verify/route");
    expect((await GET()).status).toBe(401);
  });

  it("GET /api/folders/[id]/file", async () => {
    const { GET } = await import("@/app/api/folders/[id]/file/route");
    const res = await GET(new Request(`http://x/api/folders/${ID}/file`), { params: Promise.resolve({ id: ID }) });
    expect(res.status).toBe(401);
  });

  it("never touched the admin client", () => {
    expect(adminCalled).not.toHaveBeenCalled();
  });
});
