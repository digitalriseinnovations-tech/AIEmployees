import Link from "next/link";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchPublicClinicConfig } from "@/lib/appointments/public-booking-queries";
import { BookingFlow } from "./booking-flow";

const DAY_LABELS_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function formatHour(time: string): string {
  const [h, m] = time.split(":").map(Number);
  const period = h >= 12 ? "PM" : "AM";
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return m === 0 ? `${hour12} ${period}` : `${hour12}:${String(m).padStart(2, "0")} ${period}`;
}

export default async function PublicBookingPage({ params }: { params: Promise<{ slug: string }> }) {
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
    <div className="min-h-screen bg-white">
      <div className="mx-auto flex max-w-xl flex-col gap-8 px-5 py-10 sm:py-16">
        <header className="flex flex-col items-center gap-3 text-center">
          {clinic.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- external, per-clinic logo URL; not a local asset next/image can optimize
            <img src={clinic.logoUrl} alt={clinic.businessName} className="h-14 w-14 rounded-full object-cover" />
          ) : (
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-zinc-900 text-lg font-semibold text-white">
              {clinic.businessName.slice(0, 1).toUpperCase()}
            </div>
          )}
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">{clinic.businessName}</h1>
          {clinic.description && <p className="max-w-md text-sm text-zinc-500">{clinic.description}</p>}
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-sm text-zinc-500">
            {clinic.address && <span>{clinic.address}</span>}
            {clinic.phone && <span>{clinic.phone}</span>}
          </div>
          {clinic.businessHours.length > 0 && (
            <div className="mt-1 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs text-zinc-400">
              {clinic.businessHours.map((h) => (
                <span key={h.dayOfWeek}>
                  {DAY_LABELS_SHORT[h.dayOfWeek]} {formatHour(h.opens)}–{formatHour(h.closes)}
                </span>
              ))}
            </div>
          )}
        </header>

        <Link
          href={`/book/${slug}/assistant`}
          className="flex items-center justify-between rounded-2xl border border-zinc-200 bg-zinc-50 px-4 py-3.5 text-sm transition-colors hover:border-zinc-900"
        >
          <span className="font-medium text-zinc-900">Ask Appointment AI</span>
          <span className="text-zinc-500">Book by chatting &rarr;</span>
        </Link>

        <BookingFlow clinic={clinic} />
      </div>
    </div>
  );
}
