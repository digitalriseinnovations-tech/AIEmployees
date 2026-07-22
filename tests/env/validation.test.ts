import { describe, expect, it, afterEach } from "vitest";
import {
  getPublicEnv,
  getServerRuntimeEnv,
  getSupabaseAdminEnv,
  getSupabaseCliEnv,
  getTestEnv,
} from "@/lib/env";

const ORIGINAL_ENV = { ...process.env };

function resetEnv() {
  process.env = { ...ORIGINAL_ENV };
}

describe("getPublicEnv", () => {
  afterEach(resetEnv);

  it("throws a clear error when NEXT_PUBLIC_SUPABASE_URL is missing", () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "a".repeat(40);
    expect(() => getPublicEnv()).toThrow(/NEXT_PUBLIC_SUPABASE_URL/);
  });

  it("throws a clear error when NEXT_PUBLIC_SUPABASE_ANON_KEY is missing", () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    expect(() => getPublicEnv()).toThrow(/NEXT_PUBLIC_SUPABASE_ANON_KEY/);
  });

  it("throws when NEXT_PUBLIC_SUPABASE_URL is not a valid URL", () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "not-a-url";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "a".repeat(40);
    expect(() => getPublicEnv()).toThrow(/NEXT_PUBLIC_SUPABASE_URL/);
  });

  it("returns parsed values when both are present and valid", () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "a".repeat(40);
    expect(getPublicEnv()).toEqual({
      NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "a".repeat(40),
    });
  });
});

describe("getServerRuntimeEnv", () => {
  afterEach(resetEnv);

  it("defaults DIAGNOSTICS_ENABLED to false when absent, and does not throw", () => {
    delete process.env.DIAGNOSTICS_ENABLED;
    expect(() => getServerRuntimeEnv()).not.toThrow();
    expect(getServerRuntimeEnv()).toEqual({ DIAGNOSTICS_ENABLED: false });
  });

  it("resolves to true only for the literal string 'true'", () => {
    process.env.DIAGNOSTICS_ENABLED = "true";
    expect(getServerRuntimeEnv()).toEqual({ DIAGNOSTICS_ENABLED: true });

    process.env.DIAGNOSTICS_ENABLED = "yes";
    expect(getServerRuntimeEnv()).toEqual({ DIAGNOSTICS_ENABLED: false });
  });
});

describe("getSupabaseAdminEnv", () => {
  afterEach(resetEnv);

  it("throws when SUPABASE_SERVICE_ROLE_KEY is missing", () => {
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    expect(() => getSupabaseAdminEnv()).toThrow(/SUPABASE_SERVICE_ROLE_KEY/);
  });

  it("returns the value when present", () => {
    process.env.SUPABASE_SERVICE_ROLE_KEY = "s".repeat(40);
    expect(getSupabaseAdminEnv()).toEqual({
      SUPABASE_SERVICE_ROLE_KEY: "s".repeat(40),
    });
  });
});

describe("getSupabaseCliEnv", () => {
  afterEach(resetEnv);

  it("throws when any CLI variable is missing", () => {
    delete process.env.SUPABASE_DB_URL;
    process.env.SUPABASE_PROJECT_REF = "ref";
    process.env.SUPABASE_ACCESS_TOKEN = "token";
    expect(() => getSupabaseCliEnv()).toThrow(/SUPABASE_DB_URL/);
  });
});

describe("getTestEnv", () => {
  afterEach(resetEnv);

  it("throws when either public or admin variables are missing", () => {
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "a".repeat(40);
    expect(() => getTestEnv()).toThrow(/SUPABASE_SERVICE_ROLE_KEY/);
  });
});

describe("normal application startup must not require test/CLI/admin variables", () => {
  afterEach(resetEnv);

  it("getPublicEnv succeeds with only the two public variables set", () => {
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.SUPABASE_DB_URL;
    delete process.env.SUPABASE_PROJECT_REF;
    delete process.env.SUPABASE_ACCESS_TOKEN;
    delete process.env.DIAGNOSTICS_ENABLED;
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "a".repeat(40);

    expect(() => getPublicEnv()).not.toThrow();
  });
});
