import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/tenant-context";
import { ResetPasswordForm } from "./reset-password-form";

/**
 * Only reachable with the short-lived recovery session app/auth/confirm/route.ts
 * establishes after a valid reset-password email link -- no session (expired
 * link, direct navigation, already used) sends the user to request a fresh one
 * rather than showing a form that can only fail.
 */
export default async function ResetPasswordPage() {
  const userResult = await requireUser();
  if (!userResult.ok) {
    redirect("/forgot-password");
  }

  return <ResetPasswordForm />;
}
