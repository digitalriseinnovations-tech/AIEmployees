import { redirect } from "next/navigation";
import {
  requireUser,
  listAccessibleBusinesses,
} from "@/lib/auth/tenant-context";
import { CreateBusinessForm } from "./create-business-form";

export default async function CreateBusinessPage() {
  const userResult = await requireUser();
  if (!userResult.ok) {
    redirect("/sign-in");
  }

  // This task covers first-business onboarding only — a user who already
  // has an active business belongs in the workspace, not back here.
  const accessible = await listAccessibleBusinesses();
  if (accessible.ok && accessible.value.length > 0) {
    redirect("/");
  }

  return <CreateBusinessForm />;
}
