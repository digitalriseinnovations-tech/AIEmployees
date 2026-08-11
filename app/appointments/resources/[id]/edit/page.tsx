import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { resolveActiveBusinessOrRedirect, canEditConfiguration } from "@/lib/appointments/context";
import { listLinkableMembersInternal } from "@/lib/appointments/actions/resources-internal";
import { ResourceForm } from "../../resource-form";
import { CapabilityCheckbox } from "./capability-checkbox";

export default async function EditResourcePage({ params }: { params: Promise<{ id: string }> }) {
  const business = await resolveActiveBusinessOrRedirect();
  if (!canEditConfiguration(business.role)) redirect("/appointments/resources");

  const { id } = await params;
  const supabase = await createClient();

  const { data: resource } = await supabase
    .from("resources")
    .select("id, name, resource_type, title, specialty, bio, photo_url, linked_user_id")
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
    <main className="mx-auto flex max-w-lg flex-col gap-6 p-8">
      <Link href="/appointments/resources" className="text-sm underline">
        &larr; Back to resources
      </Link>
      <h1 className="text-xl font-semibold">Edit resource</h1>
      <ResourceForm existingResource={resource} linkableMembers={linkableMembers} />

      <section className="rounded border p-4">
        <h2 className="text-sm font-semibold">Connected services</h2>
        <p className="mt-1 text-xs text-zinc-500">
          A resource must be connected to at least one active service before it counts as bookable.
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
      </section>
    </main>
  );
}
