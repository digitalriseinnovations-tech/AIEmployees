import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { resolveActiveBusinessOrRedirect, canEditConfiguration } from "@/lib/appointments/context";
import { listLinkableMembersInternal } from "@/lib/appointments/actions/resources-internal";
import { ResourceForm } from "../resource-form";

export default async function NewResourcePage() {
  const business = await resolveActiveBusinessOrRedirect();
  if (!canEditConfiguration(business.role)) redirect("/appointments/resources");

  const supabase = await createClient();
  const linkableMembers = await listLinkableMembersInternal(supabase, business.businessId);

  return (
    <main className="mx-auto flex max-w-lg flex-col gap-6 p-8">
      <Link href="/appointments/resources" className="text-sm underline">
        &larr; Back to resources
      </Link>
      <h1 className="text-xl font-semibold">Add a resource</h1>
      <ResourceForm linkableMembers={linkableMembers} />
    </main>
  );
}
