import Link from "next/link";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchPublicClinicConfig } from "@/lib/appointments/public-booking-queries";
import { AssistantChat } from "./assistant-chat";

export default async function AppointmentAssistantPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const clinic = await fetchPublicClinicConfig(createAdminClient(), slug);

  if (!clinic) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-white px-6">
        <div className="text-center">
          <p className="text-lg font-medium text-zinc-900">This booking page isn&apos;t available.</p>
          <p className="mt-2 text-sm text-zinc-500">Please check the link and try again.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-white">
      <header className="border-b border-zinc-100 px-5 py-4">
        <div className="mx-auto flex max-w-xl items-center justify-between">
          <div className="flex items-center gap-3">
            {clinic.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- external, per-clinic logo URL
              <img src={clinic.logoUrl} alt={clinic.businessName} className="h-9 w-9 rounded-full object-cover" />
            ) : (
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-zinc-900 text-sm font-semibold text-white">
                {clinic.businessName.slice(0, 1).toUpperCase()}
              </div>
            )}
            <div>
              <p className="text-sm font-semibold text-zinc-900">{clinic.businessName}</p>
              <p className="text-xs text-zinc-500">Appointment AI</p>
            </div>
          </div>
          <Link href={`/book/${slug}`} className="text-sm font-medium text-zinc-500 hover:text-zinc-800">
            Book normally instead
          </Link>
        </div>
      </header>

      <AssistantChat businessSlug={slug} businessName={clinic.businessName} timezone={clinic.timezone} />
    </div>
  );
}
