import { createAdminClient } from "@/lib/supabase/admin";
import { fetchPublicAppointmentByToken } from "@/lib/appointments/public-booking";
import { fetchPublicClinicConfig } from "@/lib/appointments/public-booking-queries";
import { ManageBookingForm } from "./manage-form";

export default async function ManageBookingPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; appointmentId: string }>;
  searchParams: Promise<{ token?: string }>;
}) {
  const { slug, appointmentId } = await params;
  const { token } = await searchParams;

  const admin = createAdminClient();
  const [clinic, appointment] = await Promise.all([
    fetchPublicClinicConfig(admin, slug),
    token ? fetchPublicAppointmentByToken(admin, appointmentId, token) : Promise.resolve(null),
  ]);

  // A wrong token, a wrong slug/appointment pairing, or a missing clinic
  // all render the exact same generic message -- never enough detail to
  // let someone distinguish "no such booking" from "wrong link".
  if (!clinic || !appointment || appointment.businessId !== clinic.businessId) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-white px-6">
        <div className="text-center">
          <p className="text-lg font-medium text-zinc-900">This link is invalid or has expired.</p>
          <p className="mt-2 text-sm text-zinc-500">Please use the link from your confirmation email.</p>
        </div>
      </div>
    );
  }

  const service = clinic.services.find((s) => s.id === appointment.serviceId);
  const resource = clinic.resources.find((r) => r.id === appointment.resourceId);

  return (
    <div className="min-h-screen bg-white">
      <div className="mx-auto flex max-w-xl flex-col gap-8 px-5 py-10 sm:py-16">
        <header className="text-center">
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">{clinic.businessName}</h1>
          <p className="mt-1 text-sm text-zinc-500">Manage your booking</p>
        </header>
        <ManageBookingForm
          clinic={clinic}
          appointment={appointment}
          serviceName={service?.name ?? "Appointment"}
          resourceName={resource?.name ?? "your practitioner"}
          token={token!}
        />
      </div>
    </div>
  );
}
