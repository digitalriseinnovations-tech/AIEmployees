import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { resolveActiveBusinessOrRedirect, canEditConfiguration } from "@/lib/appointments/context";
import { listLinkableMembersInternal } from "@/lib/appointments/actions/resources-internal";
import { ResourceForm } from "../../resource-form";
import { CapabilityCheckbox } from "./capability-checkbox";
import { FormPageHeader, Card, SectionHeader } from "../../../_components/ui";

export default async function EditResourcePage({ params }: { params: Promise<{ id: string }> }) {
  const business = await resolveActiveBusinessOrRedirect();
  if (!canEditConfiguration(business.role)) redirect("/appointments/resources");

  const { id } = await params;
  const supabase = await createClient();

  const { data: resource } = await supabase
    .from("resources")
    .select("id, name, resource_type, is_active, title, bio, photo_url, qualifications, languages, areas_of_focus, linked_user_id")
    .eq("id", id)
    .eq("business_id", business.businessId)
    .maybeSingle();
  if (!resource) notFound();

  const linkableMembers = await listLinkableMembersInternal(supabase, business.businessId);

  const { data: services } = await supabase
    .from("services")
    .select("id, name")
    .eq("business_id", business.businessId)
    .eq("is_active", true)
    .order("name");

  const { data: mappings } = await supabase
    .from("resource_services")
    .select("service_id")
    .eq("business_id", business.businessId)
    .eq("resource_id", id);
  const connectedServiceIds = new Set((mappings ?? []).map((m) => m.service_id));

  return (
    <div className="mx-auto flex max-w-lg flex-col gap-6">
      <FormPageHeader title="Edit practitioner" backHref="/appointments/resources" backLabel="Back to practitioners" />
      <Card>
        <ResourceForm existingResource={resource} linkableMembers={linkableMembers} />
      </Card>

      <Card>
        <SectionHeader title="Connected services" />
        <p className="-mt-2 text-xs text-zinc-500">
          A practitioner must be connected to at least one active service before they count as bookable.
        </p>
        <div className="mt-3 flex flex-col gap-2">
          {(!services || services.length === 0) && (
            <p className="text-sm text-zinc-500">No active services yet — add one first.</p>
          )}
          {services?.map((service) => (
            <CapabilityCheckbox
              key={service.id}
              resourceId={resource.id}
              serviceId={service.id}
              initiallyEnabled={connectedServiceIds.has(service.id)}
              label={service.name}
            />
          ))}
        </div>
      </Card>

      <Card className="flex items-center justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-zinc-900">Availability</p>
          <p className="mt-0.5 text-xs text-zinc-500">Weekly working hours are configured separately.</p>
        </div>
        <Link
          href={`/appointments/availability?resourceId=${resource.id}`}
          className="shrink-0 text-sm font-medium text-indigo-600 hover:text-indigo-700"
        >
          Manage availability &rarr;
        </Link>
      </Card>
    </div>
  );
}
