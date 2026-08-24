import { createClient } from "@/lib/supabase/server";
import { resolveActiveBusinessOrRedirect, canEditConfiguration } from "@/lib/appointments/context";
import { removeAvailabilityRuleAction } from "@/lib/appointments/actions/availability";
import { DAY_LABELS } from "@/lib/appointments/day-labels";
import { AvailabilityForm } from "./availability-form";
import { PageHeader, Card, EmptyState } from "../_components/ui";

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
    <div className="flex flex-col gap-6">
      <PageHeader title="Weekly availability" description="When each practitioner can be booked." />

      {(!resources || resources.length === 0) && (
        <EmptyState title="No practitioners yet" description="Add a practitioner first before configuring their availability." />
      )}

      {resources && resources.length > 0 && (
        <form method="GET" className="flex flex-wrap items-center gap-2 text-sm">
          <label htmlFor="resourceId" className="font-medium text-zinc-600">
            Practitioner
          </label>
          <select
            id="resourceId"
            name="resourceId"
            defaultValue={selectedResourceId ?? undefined}
            className="rounded-lg border border-zinc-200 px-3 py-1.5 text-zinc-700"
          >
            {resources.map((resource) => (
              <option key={resource.id} value={resource.id}>
                {resource.name}
                {!resource.is_active ? " (inactive)" : ""}
              </option>
            ))}
          </select>
          <button type="submit" className="rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-zinc-700 hover:bg-zinc-50">
            Switch
          </button>
        </form>
      )}

      {selectedResourceId && (
        <>
          {canEdit && <Card>
            <AvailabilityForm resourceId={selectedResourceId} />
          </Card>}

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {DAY_LABELS.map((label, dayOfWeek) => {
              const dayRules = (rules ?? []).filter((r) => r.day_of_week === dayOfWeek);
              return (
                <div key={label} className="rounded-xl border border-zinc-200 bg-white p-4 text-sm">
                  <p className="font-medium text-zinc-900">{label}</p>
                  {dayRules.length === 0 ? (
                    <p className="mt-1 text-zinc-400">Closed</p>
                  ) : (
                    <ul className="mt-1.5 flex flex-col gap-1">
                      {dayRules.map((rule) => (
                        <li key={rule.id} className="flex items-center justify-between text-zinc-700">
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
                              <button type="submit" className="text-xs font-medium text-zinc-400 hover:text-zinc-700">
                                Remove
                              </button>
                            </form>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
