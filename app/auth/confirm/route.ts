import { createServerClient } from "@supabase/ssr";
import { type EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { getPublicEnv } from "@/lib/env";
import { isSafeRedirectPath } from "@/lib/auth/redirect";

/**
 * The missing half of Supabase email confirmation: signUp()/resetPasswordForEmail()
 * only send an email containing a token -- something has to redeem that token for a
 * real session. This is the standard Supabase-documented pattern for Next.js SSR
 * apps: the dashboard email templates point at this route (see
 * docs/operations/SUPABASE-AUTH-EMAIL-TEMPLATES.md), which calls verifyOtp()
 * server-side so the session cookie is set before redirecting into the app.
 *
 * Root cause of the real password-reset bug found in production (see the
 * T-012.2 report): the first version of this route used the ambient
 * next/headers cookies() API to write the new session, then next/navigation's
 * redirect() (which works by throwing) to produce the response. An isolated,
 * Next.js-free diagnostic proved the Supabase session itself was perfectly
 * valid and reusable -- the recovery session cookies just weren't reliably
 * reaching the browser through that indirect throw-based redirect inside a
 * Route Handler. This version builds the actual redirect Response up front
 * and writes cookies directly onto it (the same explicit pattern
 * lib/supabase/proxy.ts already uses successfully), removing any dependency
 * on cookie mutations surviving a thrown redirect.
 */
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const nextParam = searchParams.get("next");
  const next = isSafeRedirectPath(nextParam) ? nextParam : "/";

  if (tokenHash && type) {
    const env = getPublicEnv();
    const redirectResponse = NextResponse.redirect(new URL(next, request.url));

    const supabase = createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) => redirectResponse.cookies.set(name, value, options));
        },
      },
    });

    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    if (!error) {
      return redirectResponse;
    }
  }

  // Missing token/type, an expired link, an already-used link, and any other
  // verifyOtp failure all land here -- one friendly redirect, never a raw
  // Supabase error or a technical response.
  return NextResponse.redirect(new URL("/sign-in?error=confirmation_failed", request.url));
}
