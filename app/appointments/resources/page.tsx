import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { resolveActiveBusinessOrRedirect, canEditConfiguration } from "@/lib/appointments/context";
import { setResourceActiveAction } from "@/lib/appointments/actions/resources";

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

  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-6 p-8">
      <Link href="/appointments" className="text-sm underline">
        &larr; Back to configuration
      </Link>
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">Resources</h1>
        {canEdit && (
          <Link href="/appointments/resources/new" className="rounded bg-black px-3 py-1.5 text-sm text-white">
            Add resource
          </Link>
        )}
      </div>

      {(!resources || resources.length === 0) && (
        <p className="text-sm text-zinc-500">No resources yet.</p>
      )}

      <ul className="flex flex-col gap-3">
        {resources?.map((resource) => (
          <li key={resource.id} className="flex items-center justify-between rounded border p-4 text-sm">
            <div>
              <p className="font-medium">
                {resource.name}{" "}
                {!resource.is_active && <span className="text-xs text-zinc-500">(inactive)</span>}
              </p>
              <p className="text-zinc-500">
                {resource.resource_type}
                {!resourceIdsWithCapability.has(resource.id) && " · not connected to any service"}
              </p>
            </div>
            {canEdit && (
              <div className="flex items-center gap-3">
                <Link href={`/appointments/resources/${resource.id}/edit`} className="underline">
                  Edit
                </Link>
                <form
                  action={async () => {
                    "use server";
                    await setResourceActiveAction(resource.id, !resource.is_active);
                  }}
                >
                  <button type="submit" className="underline">
                    {resource.is_active ? "Deactivate" : "Reactivate"}
                  </button>
                </form>
              </div>
            )}
          </li>
        ))}
      </ul>
    </main>
  );
}
