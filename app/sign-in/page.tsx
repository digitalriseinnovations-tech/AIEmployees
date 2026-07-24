import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/tenant-context";
import { isSafeRedirectPath } from "@/lib/auth/redirect";
import { SignInForm } from "./sign-in-form";

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ redirectTo?: string }>;
}) {
  const userResult = await requireUser();
  if (userResult.ok) {
    redirect("/");
  }

  const params = await searchParams;
  const redirectTo = isSafeRedirectPath(params.redirectTo)
    ? params.redirectTo
    : "";

  return <SignInForm redirectTo={redirectTo} />;
}
