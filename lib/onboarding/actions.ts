"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireUser, listAccessibleBusinesses } from "@/lib/auth/tenant-context";

export type CreateBusinessActionResult = {
  ok: false;
  reason: "invalid_input" | "server_error";
};

/**
 * Creates the user's first business via the atomic
 * `create_business_with_owner` database function — never a bare table
 * insert. The RPC itself derives the owner only from the caller's
 * session (auth.uid()); this action never passes a user id, role, or
 * membership id/status anywhere.
 */
export async function createBusinessAction(
  _prevState: CreateBusinessActionResult | null,
  formData: FormData,
): Promise<CreateBusinessActionResult> {
  const userResult = await requireUser();
  if (!userResult.ok) {
    redirect("/sign-in");
  }

  // Guard: this task covers first-business onboarding only. A user who
  // already has an active business is sent back to the workspace rather
  // than allowed to create a second one here.
  const accessible = await listAccessibleBusinesses();
  if (accessible.ok && accessible.value.length > 0) {
    redirect("/");
  }

  const name = formData.get("name");
  const timezone = formData.get("timezone");

  if (typeof name !== "string" || name.trim().length === 0) {
    return { ok: false, reason: "invalid_input" };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("create_business_with_owner", {
    p_name: name,
    p_timezone:
      typeof timezone === "string" && timezone.length > 0 ? timezone : "UTC",
  });

  if (error) {
    return { ok: false, reason: "server_error" };
  }

  revalidatePath("/");
  redirect("/");
}
