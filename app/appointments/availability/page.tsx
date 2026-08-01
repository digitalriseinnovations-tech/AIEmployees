import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { resolveActiveBusinessOrRedirect, canEditConfiguration } from "@/lib/appointments/context";
import { removeAvailabilityRuleAction } from "@/lib/appointments/actions/availability";
import { DAY_LABELS } from "@/lib/appointments/day-labels";
import { AvailabilityForm } from "./availability-form";

export default async function AvailabilityConfigPage({
  searchParams,
}: {
  searchParams: Promise<{ resourceId?: string }>;
}) {
  const business = await resolveActiveBusinessOrRedirect();
  const canEdit = canEditConfiguration(business.role);
  const supabase = await createClient();

  const { data: resources } = await supabase
    .from("resources")
    .select("id, name, is_active")
    .eq("business_id", business.businessId)
    .order("created_at");

  const { resourceId: requestedResourceId } = await searchParams;
  const selectedResourceId = requestedResourceId ?? resources?.[0]?.id ?? null;

  const { data: rules } = selectedResourceId
    ? await supabase
        .from("availability_rules")
        .select("id, day_of_week, start_time, end_time")
        .eq("business_id", business.businessId)
        .eq("resource_id", selectedResourceId)
        .order("day_of_week")
        .order("start_time")
    : { data: [] };

  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-6 p-8">
      <Link href="/appointments" className="text-sm underline">
        &larr; Back to configuration
      </Link>
      <h1 className="text-xl font-semibold">Weekly availability</h1>

      {(!resources || resources.length === 0) && (
        <p className="text-sm text-zinc-500">Add a resource first before configuring availability.</p>
      )}

      {resources && resources.length > 0 && (
        <form method="GET" className="flex items-center gap-2 text-sm">
          <label htmlFor="resourceId">Resource</label>
          <select
            id="resourceId"
            name="resourceId"
            defaultValue={selectedResourceId ?? undefined}
            className="rounded border px-2 py-1.5"
          >
            {resources.map((resource) => (
              <option key={resource.id} value={resource.id}>
                {resource.name}
                {!resource.is_active ? " (inactive)" : ""}
              </option>
            ))}
          </select>
          <button type="submit" className="rounded border px-3 py-1.5">
            Switch
          </button>
        </form>
      )}

      {selectedResourceId && (
        <>
          {canEdit && <AvailabilityForm resourceId={selectedResourceId} />}

          <ul className="flex flex-col gap-2">
            {DAY_LABELS.map((label, dayOfWeek) => {
              const dayRules = (rules ?? []).filter((r) => r.day_of_week === dayOfWeek);
              return (
                <li key={label} className="rounded border p-3 text-sm">
                  <p className="font-medium">{label}</p>
                  {dayRules.length === 0 ? (
                    <p className="text-zinc-500">Closed</p>
                  ) : (
                    <ul className="mt-1 flex flex-col gap-1">
                      {dayRules.map((rule) => (
                        <li key={rule.id} className="flex items-center justify-between">
                          <span>
                            {rule.start_time.slice(0, 5)} – {rule.end_time.slice(0, 5)}
                          </span>
                          {canEdit && (
                            <form
                              action={async () => {
                                "use server";
                                await removeAvailabilityRuleAction(rule.id);
                              }}
                            >
                              <button type="submit" className="underline">
                                Remove
                              </button>
                            </form>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </main>
  );
}
