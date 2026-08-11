import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { resolveActiveBusinessOrRedirect } from "@/lib/appointments/context";
import { computeAppointmentReadiness } from "@/lib/appointments/readiness";
import { requireUser } from "@/lib/auth/tenant-context";
import { fetchLinkedResource } from "@/lib/appointments/workspace/practitioner-queries";
import { WorkspaceNav } from "./workspace-nav";

export default async function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const business = await resolveActiveBusinessOrRedirect();
  const supabase = await createClient();
  const readiness = await computeAppointmentReadiness(supabase, business.businessId);
  const userResult = await requireUser();
  const linkedResource = userResult.ok ? await fetchLinkedResource(supabase, business.businessId, userResult.value.userId) : null;

  return (
    <div className="min-h-full bg-zinc-50">
      <header className="border-b border-zinc-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-y-2 px-4 py-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-6">
            <Link href="/" className="shrink-0 text-sm font-semibold tracking-tight text-zinc-900">
              {business.businessName}
            </Link>
            <div className="min-w-0 overflow-x-auto">
              <WorkspaceNav showMySchedule={linkedResource !== null} />
            </div>
          </div>
          <div className="flex items-center gap-3">
            {readiness.status !== "ready" && (
              <Link
                href="/appointments"
                className="rounded-md bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800 ring-1 ring-inset ring-amber-200 hover:bg-amber-100"
              >
                Configuration incomplete
              </Link>
            )}
            <Link
              href="/appointments/workspace/new"
              className="rounded-md bg-zinc-900 px-3.5 py-1.5 text-sm font-medium text-white shadow-sm transition-colors hover:bg-zinc-800"
            >
              New appointment
            </Link>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-6 py-8">{children}</main>
    </div>
  );
}
