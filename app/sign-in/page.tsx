import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/tenant-context";
import { isSafeRedirectPath } from "@/lib/auth/redirect";
import { SignInForm } from "./sign-in-form";

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ redirectTo?: string; error?: string; reset?: string }>;
}) {
  const userResult = await requireUser();
  if (userResult.ok) {
    redirect("/");
  }

  const params = await searchParams;
  const redirectTo = isSafeRedirectPath(params.redirectTo)
    ? params.redirectTo
    : "";

  const banner =
    params.error === "confirmation_failed"
      ? { tone: "error" as const, message: "That confirmation link is invalid or has expired. Please try again." }
      : params.reset === "success"
        ? { tone: "success" as const, message: "Password updated. Sign in with your new password." }
        : undefined;

  return <SignInForm redirectTo={redirectTo} banner={banner} />;
}
