import "server-only";

import { redirect } from "next/navigation";
import { requireUser, listAccessibleBusinesses } from "@/lib/auth/tenant-context";

/**
 * The one tenant-resolution path every Appointment AI configuration page
 * uses -- exactly the same "first accessible business, no selector"
 * mechanism app/page.tsx already established in T-003. No new
 * tenant-selection mechanism is introduced.
 */
export async function resolveActiveBusinessOrRedirect() {
  const userResult = await requireUser();
  if (!userResult.ok) redirect("/sign-in");

  const accessible = await listAccessibleBusinesses();
  if (!accessible.ok || accessible.value.length === 0) redirect("/onboarding/create-business");

  return accessible.value[0];
}

export function canEditConfiguration(role: string): boolean {
  return role === "owner" || role === "admin";
}
