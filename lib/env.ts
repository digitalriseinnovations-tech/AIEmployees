import { z } from "zod";

/**
 * Environment validation, split by who actually needs each group.
 *
 * Only `getPublicEnv()` is called during normal application runtime
 * (by the Supabase browser/server/proxy clients). Every other
 * function is validated lazily, only when the code that needs it runs
 * (an admin script, the test suite, or CLI/migration tooling) — normal
 * `next dev` / `next build` / `next start` must never fail because a
 * test- or CLI-only variable is absent.
 */

function formatZodError(error: z.ZodError): string {
  return error.issues
    .map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`)
    .join("\n");
}

// ---------------------------------------------------------------------------
// Public — required for the application to run at all.
// ---------------------------------------------------------------------------

const publicEnvSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z
    .string({ message: "NEXT_PUBLIC_SUPABASE_URL is required" })
    .url({ message: "NEXT_PUBLIC_SUPABASE_URL must be a valid URL" }),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z
    .string({ message: "NEXT_PUBLIC_SUPABASE_ANON_KEY is required" })
    .min(20, {
      message:
        "NEXT_PUBLIC_SUPABASE_ANON_KEY is missing or too short to be a real key",
    }),
});

export type PublicEnv = z.infer<typeof publicEnvSchema>;

export function getPublicEnv(): PublicEnv {
  const parsed = publicEnvSchema.safeParse({
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  });
  if (!parsed.success) {
    throw new Error(
      `Invalid or missing public Supabase environment variables:\n${formatZodError(parsed.error)}`,
    );
  }
  return parsed.data;
}

// ---------------------------------------------------------------------------
// Server runtime — optional, read during normal request handling (not at
// startup), must default safely when absent.
// ---------------------------------------------------------------------------

const serverRuntimeEnvSchema = z.object({
  DIAGNOSTICS_ENABLED: z
    .string()
    .optional()
    .transform((value) => value === "true"),
});

export type ServerRuntimeEnv = z.infer<typeof serverRuntimeEnvSchema>;

export function getServerRuntimeEnv(): ServerRuntimeEnv {
  const parsed = serverRuntimeEnvSchema.safeParse({
    DIAGNOSTICS_ENABLED: process.env.DIAGNOSTICS_ENABLED,
  });
  if (!parsed.success) {
    // Unreachable given the permissive schema above, but fail closed
    // (diagnostics disabled) rather than throwing if it ever happens.
    return { DIAGNOSTICS_ENABLED: false };
  }
  return parsed.data;
}

// ---------------------------------------------------------------------------
// Resend (transactional email) — optional, read lazily by
// lib/notifications/email.ts only when it actually attempts to send. Never
// validated at startup: the public booking flow must keep working (holds,
// confirms, reschedules, cancellations all still succeed) even with no key
// configured -- only the email send step itself degrades, honestly, to a
// notification_jobs row left at status='failed' with a clear reason, never
// a fabricated 'sent'. Per docs/20-Decisions.md, Resend is the ratified
// initial provider.
// ---------------------------------------------------------------------------

const resendEnvSchema = z.object({
  RESEND_API_KEY: z.string().min(1, { message: "RESEND_API_KEY is required to send email" }),
  RESEND_FROM_EMAIL: z.string().min(1).default("onboarding@resend.dev"),
});

export type ResendEnv = z.infer<typeof resendEnvSchema>;

/**
 * Returns null (not a throw) when unset -- "not configured" is an
 * expected, non-fatal runtime state here. The from-address env var name
 * is read as either EMAIL_FROM or RESEND_FROM_EMAIL (in that order) --
 * EMAIL_FROM is what's actually configured in this project's .env.local
 * (a real "Display Name <address>" sender identity); RESEND_FROM_EMAIL
 * remains supported for anyone who set that name instead.
 */
export function getResendEnv(): ResendEnv | null {
  const parsed = resendEnvSchema.safeParse({
    RESEND_API_KEY: process.env.RESEND_API_KEY,
    RESEND_FROM_EMAIL: process.env.EMAIL_FROM ?? process.env.RESEND_FROM_EMAIL,
  });
  return parsed.success ? parsed.data : null;
}

// ---------------------------------------------------------------------------
// Cron — required only by app/api/cron/reminders/route.ts, which the
// reminder engine's external scheduler (Vercel Cron, GitHub Actions cron,
// or any periodic HTTP caller) hits directly. This route runs real,
// unauthenticated (no user session) side effects -- creating and sending
// real emails -- so it must never be callable by anyone who doesn't know
// this secret; unlike RESEND_API_KEY, there is no safe "not configured"
// degradation here, so getCronEnv() throws rather than returning null.
// ---------------------------------------------------------------------------

const cronEnvSchema = z.object({
  CRON_SECRET: z.string().min(20, { message: "CRON_SECRET must be a real, high-entropy secret" }),
});

export type CronEnv = z.infer<typeof cronEnvSchema>;

export function getCronEnv(): CronEnv {
  const parsed = cronEnvSchema.safeParse({ CRON_SECRET: process.env.CRON_SECRET });
  if (!parsed.success) {
    throw new Error(`Missing or invalid CRON_SECRET (required to run the reminder cron route):\n${formatZodError(parsed.error)}`);
  }
  return parsed.data;
}

// ---------------------------------------------------------------------------
// Anthropic (Appointment AI's model provider, T-011) — required only by the
// AI conversation route. Unlike Resend, there is no safe "not configured"
// degradation for this one: a conversation route with no model provider
// cannot produce any reply at all, so getAnthropicEnv() throws (same
// posture as getCronEnv()) rather than returning null. The structured
// booking flow (lib/appointments/actions/public-booking.ts) has no
// dependency on this at all and keeps working with zero AI configuration.
// ---------------------------------------------------------------------------

const anthropicEnvSchema = z.object({
  ANTHROPIC_API_KEY: z.string().min(20, { message: "ANTHROPIC_API_KEY must be a real, high-entropy key" }),
});

export type AnthropicEnv = z.infer<typeof anthropicEnvSchema>;

export function getAnthropicEnv(): AnthropicEnv {
  const parsed = anthropicEnvSchema.safeParse({ ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY });
  if (!parsed.success) {
    throw new Error(`Missing or invalid ANTHROPIC_API_KEY (required to run Appointment AI's conversation route):\n${formatZodError(parsed.error)}`);
  }
  return parsed.data;
}

// ---------------------------------------------------------------------------
// Supabase admin — required only by code that instantiates the service-role
// client (tests, fixtures, scripts). Never validated by application routes.
// ---------------------------------------------------------------------------

const supabaseAdminEnvSchema = z.object({
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(20, {
    message:
      "SUPABASE_SERVICE_ROLE_KEY is required for admin/test/script operations",
  }),
});

export type SupabaseAdminEnv = z.infer<typeof supabaseAdminEnvSchema>;

export function getSupabaseAdminEnv(): SupabaseAdminEnv {
  const parsed = supabaseAdminEnvSchema.safeParse({
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
  });
  if (!parsed.success) {
    throw new Error(
      `Missing Supabase admin environment variables (required only for admin/test/script operations):\n${formatZodError(parsed.error)}`,
    );
  }
  return parsed.data;
}

// ---------------------------------------------------------------------------
// Supabase CLI — required only by scripts that shell out to or configure the
// Supabase CLI (linking, migrations). Not read by application runtime code.
// ---------------------------------------------------------------------------

const supabaseCliEnvSchema = z.object({
  SUPABASE_DB_URL: z.string().min(1, { message: "SUPABASE_DB_URL is required" }),
  SUPABASE_PROJECT_REF: z
    .string()
    .min(1, { message: "SUPABASE_PROJECT_REF is required" }),
  SUPABASE_ACCESS_TOKEN: z
    .string()
    .min(1, { message: "SUPABASE_ACCESS_TOKEN is required" }),
});

export type SupabaseCliEnv = z.infer<typeof supabaseCliEnvSchema>;

export function getSupabaseCliEnv(): SupabaseCliEnv {
  const parsed = supabaseCliEnvSchema.safeParse({
    SUPABASE_DB_URL: process.env.SUPABASE_DB_URL,
    SUPABASE_PROJECT_REF: process.env.SUPABASE_PROJECT_REF,
    SUPABASE_ACCESS_TOKEN: process.env.SUPABASE_ACCESS_TOKEN,
  });
  if (!parsed.success) {
    throw new Error(
      `Missing Supabase CLI environment variables (required only for migration/CLI tooling):\n${formatZodError(parsed.error)}`,
    );
  }
  return parsed.data;
}

// ---------------------------------------------------------------------------
// Test — required only by the Supabase-backed test suite (tests/setup/fixtures.ts).
// ---------------------------------------------------------------------------

const testEnvSchema = publicEnvSchema.merge(supabaseAdminEnvSchema);

export type TestEnv = z.infer<typeof testEnvSchema>;

export function getTestEnv(): TestEnv {
  const parsed = testEnvSchema.safeParse({
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
  });
  if (!parsed.success) {
    throw new Error(
      `Missing test environment variables (required only when running the Supabase-backed test suite):\n${formatZodError(parsed.error)}`,
    );
  }
  return parsed.data;
}
