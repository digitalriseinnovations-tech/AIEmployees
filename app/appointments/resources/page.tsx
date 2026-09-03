import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { resolveActiveBusinessOrRedirect, canEditConfiguration } from "@/lib/appointments/context";
import { setResourceActiveAction } from "@/lib/appointments/actions/resources";
import { PageHeader, Card, Badge, EmptyState, LinkButton, PractitionerAvatar } from "../_components/ui";

export default async function ResourcesConfigPage() {
  const business = await resolveActiveBusinessOrRedirect();
  const supabase = await createClient();

  const { data: resources } = await supabase
    .from("resources")
    .select("id, name, resource_type, is_active, title, photo_url")
    .eq("business_id", business.businessId)
    .order("created_at");

  const resourceIds = (resources ?? []).map((r) => r.id);

  const [{ data: mappings }, { data: services }, { data: rules }] = await Promise.all([
    supabase.from("resource_services").select("resource_id, service_id").eq("business_id", business.businessId),
    supabase.from("services").select("id, name").eq("business_id", business.businessId),
    resourceIds.length > 0
      ? supabase
          .from("availability_rules")
          .select("resource_id, day_of_week")
          .eq("business_id", business.businessId)
          .in("resource_id", resourceIds)
      : Promise.resolve({ data: [] as { resource_id: string; day_of_week: number }[] }),
  ]);

  const serviceNameById = new Map((services ?? []).map((s) => [s.id, s.name]));
  const serviceNamesByResource = new Map<string, string[]>();
  for (const m of mappings ?? []) {
    const name = serviceNameById.get(m.service_id);
    if (!name) continue;
    const list = serviceNamesByResource.get(m.resource_id) ?? [];
    list.push(name);
    serviceNamesByResource.set(m.resource_id, list);
  }

  // A truthful, cheap availability summary -- distinct configured days per
  // resource, not a fabricated "next available" (that requires the real
  // slot engine and lives on the public booking cards instead, T-013 Phase 5).
  const daysByResource = new Map<string, Set<number>>();
  for (const r of rules ?? []) {
    const days = daysByResource.get(r.resource_id) ?? new Set<number>();
    days.add(r.day_of_week);
    daysByResource.set(r.resource_id, days);
  }
  const dayCountByResource = new Map<string, number>();
  for (const [resourceId, days] of daysByResource) dayCountByResource.set(resourceId, days.size);

  const canEdit = canEditConfiguration(business.role);
  const rows = resources ?? [];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Practitioners"
        description="The people (or resources) patients can be booked with."
        actions={canEdit && <LinkButton href="/appointments/resources/new">Add practitioner</LinkButton>}
      />

      {rows.length === 0 ? (
        <EmptyState title="No practitioners yet" description="Add a practitioner so patients have someone to book with." />
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map((resource) => {
            const connectedServices = serviceNamesByResource.get(resource.id) ?? [];
            const daysConfigured = dayCountByResource.get(resource.id) ?? 0;
            return (
              <Card key={resource.id} className="flex flex-col gap-3">
                <div className="flex items-start gap-3">
                  <PractitionerAvatar name={resource.name} photoUrl={resource.photo_url} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-zinc-900">{resource.name}</p>
                    <p className="truncate text-sm text-zinc-500">{resource.title || " "}</p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {!resource.is_active && <Badge>Inactive</Badge>}
                  {connectedServices.length === 0 && <Badge tone="amber">Not connected to a service</Badge>}
                </div>

                <div className="flex flex-col gap-1 text-xs text-zinc-500">
                  <p className="truncate">{connectedServices.length > 0 ? connectedServices.join(" · ") : "No services yet"}</p>
                  <p>{daysConfigured > 0 ? `Availability set for ${daysConfigured} day${daysConfigured === 1 ? "" : "s"}/week` : "No availability configured"}</p>
                </div>

                {canEdit && (
                  <div className="mt-1 flex items-center gap-4 border-t border-zinc-100 pt-3 text-sm">
                    <Link href={`/appointments/resources/${resource.id}/edit`} className="font-medium text-zinc-600 hover:text-zinc-900">
                      Edit
                    </Link>
                    <form
                      action={async () => {
                        "use server";
                        await setResourceActiveAction(resource.id, !resource.is_active);
                      }}
                    >
                      <button type="submit" className="font-medium text-zinc-500 hover:text-zinc-900">
                        {resource.is_active ? "Deactivate" : "Reactivate"}
                      </button>
                    </form>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
