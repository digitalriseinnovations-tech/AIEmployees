import { type EmailOtpType } from "@supabase/supabase-js";
import { redirect } from "next/navigation";
import { type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSafeRedirectPath } from "@/lib/auth/redirect";

/**
 * The missing half of Supabase email confirmation: signUp()/resetPasswordForEmail()
 * only send an email containing a token -- something has to redeem that token for a
 * real session. Supabase's own hosted /auth/v1/verify endpoint can do this directly,
 * but its default "Confirm signup"/"Reset Password" email templates don't hand a
 * session back to an @supabase/ssr cookie-based app in a form Server Components can
 * read. This route is the standard Supabase-documented pattern for Next.js SSR apps:
 * the dashboard email templates must be pointed at this route (see
 * docs/operations/PILOT-DATA-SAFETY.md's auth section / the T-012.1 report for exact
 * steps), which then calls verifyOtp() server-side so the session cookie is set
 * before redirecting into the app.
 */
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const nextParam = searchParams.get("next");
  const next = isSafeRedirectPath(nextParam) ? nextParam : "/";

  if (tokenHash && type) {
    const supabase = await createClient();
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    if (!error) {
      redirect(next);
    }
  }

  redirect("/sign-in?error=confirmation_failed");
}
