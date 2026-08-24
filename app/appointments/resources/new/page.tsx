import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { resolveActiveBusinessOrRedirect, canEditConfiguration } from "@/lib/appointments/context";
import { listLinkableMembersInternal } from "@/lib/appointments/actions/resources-internal";
import { ResourceForm } from "../resource-form";
import { FormPageHeader, Card } from "../../_components/ui";

export default async function NewResourcePage() {
  const business = await resolveActiveBusinessOrRedirect();
  if (!canEditConfiguration(business.role)) redirect("/appointments/resources");

  const supabase = await createClient();
  const linkableMembers = await listLinkableMembersInternal(supabase, business.businessId);

  return (
    <div className="mx-auto flex max-w-lg flex-col gap-6">
      <FormPageHeader title="Add a practitioner" backHref="/appointments/resources" backLabel="Back to practitioners" />
      <Card>
        <ResourceForm linkableMembers={linkableMembers} />
      </Card>
    </div>
  );
}
