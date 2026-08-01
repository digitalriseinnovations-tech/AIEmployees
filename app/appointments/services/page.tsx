import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { resolveActiveBusinessOrRedirect, canEditConfiguration } from "@/lib/appointments/context";
import { setServiceActiveAction } from "@/lib/appointments/actions/services";

export default async function ServicesConfigPage() {
  const business = await resolveActiveBusinessOrRedirect();
  const supabase = await createClient();

  const { data: services } = await supabase
    .from("services")
    .select("id, name, duration_minutes, buffer_before_minutes, buffer_after_minutes, is_active")
    .eq("business_id", business.businessId)
    .order("created_at");

  const canEdit = canEditConfiguration(business.role);

  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-6 p-8">
      <Link href="/appointments" className="text-sm underline">
        &larr; Back to configuration
      </Link>
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">Services</h1>
        {canEdit && (
          <Link href="/appointments/services/new" className="rounded bg-black px-3 py-1.5 text-sm text-white">
            Add service
          </Link>
        )}
      </div>

      {(!services || services.length === 0) && (
        <p className="text-sm text-zinc-500">No services yet.</p>
      )}

      <ul className="flex flex-col gap-3">
        {services?.map((service) => (
          <li key={service.id} className="flex items-center justify-between rounded border p-4 text-sm">
            <div>
              <p className="font-medium">
                {service.name}{" "}
                {!service.is_active && <span className="text-xs text-zinc-500">(inactive)</span>}
              </p>
              <p className="text-zinc-500">
                {service.duration_minutes} min &middot; buffer {service.buffer_before_minutes}/
                {service.buffer_after_minutes} min
              </p>
            </div>
            {canEdit && (
              <div className="flex items-center gap-3">
                <Link href={`/appointments/services/${service.id}/edit`} className="underline">
                  Edit
                </Link>
                <form
                  action={async () => {
                    "use server";
                    await setServiceActiveAction(service.id, !service.is_active);
                  }}
                >
                  <button type="submit" className="underline">
                    {service.is_active ? "Deactivate" : "Reactivate"}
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
