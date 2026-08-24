import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { resolveActiveBusinessOrRedirect, canEditConfiguration } from "@/lib/appointments/context";
import { setServiceActiveAction } from "@/lib/appointments/actions/services";
import { PageHeader, Card, Badge, EmptyState, LinkButton } from "../_components/ui";

export default async function ServicesConfigPage() {
  const business = await resolveActiveBusinessOrRedirect();
  const supabase = await createClient();

  const { data: services } = await supabase
    .from("services")
    .select("id, name, duration_minutes, buffer_before_minutes, buffer_after_minutes, is_active")
    .eq("business_id", business.businessId)
    .order("created_at");

  const canEdit = canEditConfiguration(business.role);
  const rows = services ?? [];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Services"
        description="What patients can book at your clinic."
        actions={canEdit && <LinkButton href="/appointments/services/new">Add service</LinkButton>}
      />

      {rows.length === 0 ? (
        <EmptyState title="No services yet" description="Add your first bookable service to start accepting appointments." />
      ) : (
        <Card className="divide-y divide-zinc-100 p-0">
          {rows.map((service) => (
            <div key={service.id} className="flex items-center justify-between gap-4 px-5 py-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <p className="truncate font-medium text-zinc-900">{service.name}</p>
                  {!service.is_active && <Badge>Inactive</Badge>}
                </div>
                <p className="mt-0.5 text-sm text-zinc-500">
                  {service.duration_minutes} min &middot; buffer {service.buffer_before_minutes}/{service.buffer_after_minutes} min
                </p>
              </div>
              {canEdit && (
                <div className="flex shrink-0 items-center gap-4 text-sm">
                  <Link href={`/appointments/services/${service.id}/edit`} className="font-medium text-zinc-600 hover:text-zinc-900">
                    Edit
                  </Link>
                  <form
                    action={async () => {
                      "use server";
                      await setServiceActiveAction(service.id, !service.is_active);
                    }}
                  >
                    <button type="submit" className="font-medium text-zinc-500 hover:text-zinc-900">
                      {service.is_active ? "Deactivate" : "Reactivate"}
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
