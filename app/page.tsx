import Link from "next/link";
import { redirect } from "next/navigation";
import {
  requireUser,
  listAccessibleBusinesses,
} from "@/lib/auth/tenant-context";
import { createClient } from "@/lib/supabase/server";
import { signOutAction } from "@/lib/auth/actions";
import { computeAppointmentReadiness } from "@/lib/appointments/readiness";

export default async function WorkspacePage() {
  const userResult = await requireUser();
  if (!userResult.ok) {
    redirect("/sign-in");
  }

  const accessible = await listAccessibleBusinesses();
  if (!accessible.ok || accessible.value.length === 0) {
    redirect("/onboarding/create-business");
  }

  // Exactly one business in practice today (no team invitations exist yet,
  // so a user can only ever have the one they created) — the first result
  // is used directly, deterministically. A future task that adds ways to
  // belong to more than one business should introduce selection then, not
  // before it's a real scenario.
  const business = accessible.value[0];

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const readiness = await computeAppointmentReadiness(supabase, business.businessId);

  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-8 p-8">
      <header className="flex items-center justify-between border-b pb-4">
        <div>
          <p className="text-lg font-semibold">{business.businessName}</p>
          <p className="text-sm text-zinc-500">
            Signed in as {user?.email} &middot; Role: {business.role}
          </p>
        </div>
        <form action={signOutAction}>
          <button type="submit" className="text-sm underline">
            Sign out
          </button>
        </form>
      </header>

      <section className="rounded-lg border p-6">
        <h2 className="text-xl font-semibold">Appointment AI</h2>
        <p
          className={`mt-1 text-sm font-medium ${
            readiness.status === "ready" ? "text-emerald-600" : "text-amber-600"
          }`}
        >
          Status: {readiness.status === "ready" ? "Ready" : "Configuring"}
        </p>
        <p className="mt-4 text-sm text-zinc-600">No appointments yet.</p>
        <p className="text-sm text-zinc-600">
          {readiness.status === "ready"
            ? "Your clinic is configured and ready to accept bookings."
            : "Configure your clinic to begin accepting bookings."}
        </p>
        <Link href="/appointments" className="mt-4 inline-block text-sm underline">
          Configure Appointment AI &rarr;
        </Link>
      </section>
    </main>
  );
}
