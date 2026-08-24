import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { resolveActiveBusinessOrRedirect, canEditConfiguration } from "@/lib/appointments/context";
import { setResourceActiveAction } from "@/lib/appointments/actions/resources";
import { PageHeader, Card, Badge, EmptyState, LinkButton } from "../_components/ui";

export default async function ResourcesConfigPage() {
  const business = await resolveActiveBusinessOrRedirect();
  const supabase = await createClient();

  const { data: resources } = await supabase
    .from("resources")
    .select("id, name, resource_type, is_active")
    .eq("business_id", business.businessId)
    .order("created_at");

  const { data: mappings } = await supabase
    .from("resource_services")
    .select("resource_id")
    .eq("business_id", business.businessId);
  const resourceIdsWithCapability = new Set((mappings ?? []).map((m) => m.resource_id));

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
        <Card className="divide-y divide-zinc-100 p-0">
          {rows.map((resource) => (
            <div key={resource.id} className="flex items-center justify-between gap-4 px-5 py-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <p className="truncate font-medium text-zinc-900">{resource.name}</p>
                  {!resource.is_active && <Badge>Inactive</Badge>}
                  {!resourceIdsWithCapability.has(resource.id) && <Badge tone="amber">Not connected to a service</Badge>}
                </div>
                <p className="mt-0.5 text-sm capitalize text-zinc-500">{resource.resource_type}</p>
              </div>
              {canEdit && (
                <div className="flex shrink-0 items-center gap-4 text-sm">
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
            </div>
          ))}
        </Card>
      )}
    </div>
  );
}
