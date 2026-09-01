import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { GET } from "@/app/auth/confirm/route";
import { createAdminClient } from "@/lib/supabase/admin";
import { getPublicEnv } from "@/lib/env";

/**
 * Regression coverage for the real production bug (T-012.2): a recovery
 * link opened /reset-password successfully (proving the session was valid
 * at that GET), but submitting the new password then failed with "Unable
 * to update your password" -- an isolated, Next.js-free diagnostic proved
 * the Supabase session tokens themselves were perfectly valid and reusable,
 * so the bug was specifically in whether app/auth/confirm/route.ts's
 * redirect actually carried the new session cookies to the browser. These
 * tests call the real route handler function directly and inspect the
 * real Set-Cookie headers on its response, against a real Supabase project.
 */
describe("app/auth/confirm/route.ts", () => {
  let userId: string;
  let email: string;

  beforeAll(async () => {
    const admin = createAdminClient();
    email = `auth-confirm-${crypto.randomUUID()}@example.test`;
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password: crypto.randomUUID(),
      email_confirm: true,
    });
    if (error || !data.user) throw new Error(`setup failed: ${error?.message}`);
    userId = data.user.id;
  });

  afterAll(async () => {
    await createAdminClient().auth.admin.deleteUser(userId);
  });

  it("a valid recovery token_hash redirects to the requested next path with real session cookies attached", async () => {
    const admin = createAdminClient();
    const { data: linkData, error: linkErr } = await admin.auth.admin.generateLink({ type: "recovery", email });
    expect(linkErr).toBeNull();
    const tokenHash = linkData!.properties!.hashed_token;

    const request = new NextRequest(
      `http://localhost:3000/auth/confirm?token_hash=${tokenHash}&type=recovery&next=/reset-password`,
    );
    const response = await GET(request);

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("http://localhost:3000/reset-password");

    const setCookieHeaders = response.headers.getSetCookie();
    expect(setCookieHeaders.length).toBeGreaterThan(0);
    expect(setCookieHeaders.some((c) => /sb-.*-auth-token/.test(c))).toBe(true);
  });

  it("missing token_hash/type redirects to a friendly sign-in error, not a technical response", async () => {
    const response = await GET(new NextRequest("http://localhost:3000/auth/confirm"));
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("http://localhost:3000/sign-in?error=confirmation_failed");
  });

  it("an invalid token_hash redirects to a friendly sign-in error, never a raw Supabase error", async () => {
    const response = await GET(
      new NextRequest("http://localhost:3000/auth/confirm?token_hash=not-a-real-token&type=recovery&next=/reset-password"),
    );
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("http://localhost:3000/sign-in?error=confirmation_failed");
  });

  it("an already-used token_hash redirects to a friendly sign-in error on the second attempt", async () => {
    const admin = createAdminClient();
    const { data: linkData } = await admin.auth.admin.generateLink({ type: "recovery", email });
    const tokenHash = linkData!.properties!.hashed_token;
    const url = `http://localhost:3000/auth/confirm?token_hash=${tokenHash}&type=recovery&next=/reset-password`;

    const first = await GET(new NextRequest(url));
    expect(first.headers.get("location")).toBe("http://localhost:3000/reset-password");

    const second = await GET(new NextRequest(url));
    expect(second.headers.get("location")).toBe("http://localhost:3000/sign-in?error=confirmation_failed");
  });

  it("REGRESSION: the exact cookies the route writes are a real, usable session that can call updateUser", async () => {
    const admin = createAdminClient();
    const { data: linkData } = await admin.auth.admin.generateLink({ type: "recovery", email });
    const tokenHash = linkData!.properties!.hashed_token;

    const response = await GET(
      new NextRequest(`http://localhost:3000/auth/confirm?token_hash=${tokenHash}&type=recovery&next=/reset-password`),
    );

    // Reconstruct the cookie jar exactly as a browser -> next request round
    // trip would carry it, then read it back with a fresh server client --
    // the same shape lib/supabase/server.ts's createClient() uses, but fed
    // from the captured Set-Cookie values instead of a live request.
    const cookieHeader = response.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; ");
    expect(cookieHeader).not.toBe("");
    const parsedCookies = new Map(
      cookieHeader.split("; ").map((pair) => {
        const idx = pair.indexOf("=");
        return [pair.slice(0, idx), decodeURIComponent(pair.slice(idx + 1))] as const;
      }),
    );

    const env = getPublicEnv();
    const supabase = createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
      cookies: {
        getAll() {
          return Array.from(parsedCookies.entries()).map(([name, value]) => ({ name, value }));
        },
        setAll() {},
      },
    });

    const { data: userData, error: userErr } = await supabase.auth.getUser();
    expect(userErr).toBeNull();
    expect(userData.user?.email).toBe(email);

    const { error: updateErr } = await supabase.auth.updateUser({ password: "RegressionTestPassw0rd!" });
    expect(updateErr).toBeNull();
  });
});
