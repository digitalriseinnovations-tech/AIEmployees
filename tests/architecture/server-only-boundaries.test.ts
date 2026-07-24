import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const repoRoot = path.resolve(__dirname, "../..");

function readSource(relativePath: string): string {
  return readFileSync(path.join(repoRoot, relativePath), "utf8");
}

describe("T-003 auth/onboarding files never reference the admin/service-role client", () => {
  const filesToCheck = [
    "lib/auth/actions.ts",
    "lib/onboarding/actions.ts",
    "lib/audit/log.ts",
    "app/page.tsx",
    "app/sign-up/page.tsx",
    "app/sign-in/page.tsx",
    "app/onboarding/create-business/page.tsx",
  ];

  for (const relativePath of filesToCheck) {
    it(`${relativePath} never references createAdminClient or lib/supabase/admin`, () => {
      const source = readSource(relativePath);
      expect(source).not.toMatch(/createAdminClient/);
      expect(source).not.toMatch(/lib\/supabase\/admin/);
    });
  }
});

describe("server boundaries are declared where required", () => {
  it("lib/audit/log.ts declares the server-only boundary", () => {
    const source = readSource("lib/audit/log.ts");
    expect(source).toMatch(/^import\s+["']server-only["'];?/m);
  });

  it("lib/auth/actions.ts and lib/onboarding/actions.ts declare 'use server'", () => {
    for (const relativePath of [
      "lib/auth/actions.ts",
      "lib/onboarding/actions.ts",
    ]) {
      const source = readSource(relativePath);
      expect(source).toMatch(/^"use server";?/m);
    }
  });
});
