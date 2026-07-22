import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { getPublicEnv } from "@/lib/env";
import type { Database } from "@/lib/supabase/database.types";

/**
 * Server Supabase client for Server Components, Server Actions, and Route
 * Handlers. Operates as the authenticated caller (RLS-scoped) — never the
 * service-role client. Uses the two NEXT_PUBLIC_ variables only; those are
 * "public" in the sense of being safe in a browser bundle, but this client
 * itself never runs in the browser.
 */
export async function createClient() {
  const cookieStore = await cookies();
  const env = getPublicEnv();

  return createServerClient<Database>(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options),
            );
          } catch {
            // Called from a Server Component render — session refresh is
            // handled by proxy.ts instead, so this is safe to ignore.
          }
        },
      },
    },
  );
}
