import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/tenant-context";
import { SignUpForm } from "./sign-up-form";

export default async function SignUpPage() {
  const userResult = await requireUser();
  if (userResult.ok) {
    redirect("/");
  }

  return <SignUpForm />;
}
