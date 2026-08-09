import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { resolveActiveBusinessOrRedirect } from "@/lib/appointments/context";
import { ManualBookingForm } from "./manual-booking-form";

export default async function NewAppointmentPage() {
  const business = await resolveActiveBusinessOrRedirect();
  const supabase = await createClient();

  const { data: services } = await supabase
    .from("services")
    .select("id, name, duration_minutes")
    .eq("business_id", business.businessId)
    .eq("is_active", true)
    .order("name");

  const { data: resources } = await supabase
    .from("resources")
    .select("id, name, title, specialty, photo_url")
    .eq("business_id", business.businessId)
    .eq("is_active", true)
    .order("name");

  const { data: mappings } = await supabase
    .from("resource_services")
    .select("resource_id, service_id")
    .eq("business_id", business.businessId);

  if (!services || services.length === 0 || !resources || resources.length === 0) {
    return (
      <div className="rounded-xl border border-zinc-200 bg-white p-8 text-center">
        <p className="text-sm text-zinc-600">
          Add at least one service and one connected practitioner before booking appointments.
        </p>
        <Link href="/appointments" className="mt-3 inline-block text-sm font-medium text-zinc-900 underline">
          Go to configuration
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-xl">
      <h1 className="text-lg font-semibold text-zinc-900">New appointment</h1>
      <p className="mt-1 text-sm text-zinc-500">Book on behalf of a patient calling or visiting in person.</p>
      <div className="mt-6">
        <ManualBookingForm
          businessId={business.businessId}
          services={services}
          resources={resources}
          mappings={mappings ?? []}
        />
      </div>
    </div>
  );
}
