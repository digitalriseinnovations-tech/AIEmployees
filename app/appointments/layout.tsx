import { createClient } from "@/lib/supabase/server";
import { resolveActiveBusinessOrRedirect, canEditConfiguration } from "@/lib/appointments/context";
import { computeAppointmentReadiness } from "@/lib/appointments/readiness";
import { fetchLinkedResource } from "@/lib/appointments/workspace/practitioner-queries";
import { countEscalatedAiConversations } from "@/lib/appointments/workspace/ai-conversations-queries";
import { AppShell } from "./_components/app-shell";

/**
 * T-011.5: the one shell every authenticated Appointment AI page renders
 * inside -- a sidebar application shell instead of the old horizontal tab
 * strip. Deliberately placed at /appointments/layout.tsx, not
 * /appointments/workspace/layout.tsx: Services, Practitioners, and
 * Availability are real, working pages that live OUTSIDE
 * /appointments/workspace (an older T-005/T-007 route split, unchanged
 * here) -- the only way to give them the same sidebar without moving any
 * route or touching their own data/business logic is to wrap the whole
 * /appointments tree in one shell. This replaces (not layers on top of)
 * the old app/appointments/workspace/layout.tsx, which is removed.
 */
export default async function AppointmentsLayout({ children }: { children: React.ReactNode }) {
  const business = await resolveActiveBusinessOrRedirect();
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const canManage = canEditConfiguration(business.role);

  const [readiness, linkedResource, escalatedCount] = await Promise.all([
    computeAppointmentReadiness(supabase, business.businessId),
    fetchLinkedResource(supabase, business.businessId, user?.id ?? ""),
    canManage ? countEscalatedAiConversations(supabase, business.businessId) : Promise.resolve(0),
  ]);

  return (
    <AppShell
      businessName={business.businessName}
      userEmail={user?.email ?? ""}
      role={business.role}
      canManage={canManage}
      showMySchedule={linkedResource !== null}
      escalatedCount={escalatedCount}
      configurationIncomplete={readiness.status !== "ready"}
      moreLinks={
        canManage
          ? [
              { href: "/appointments/public-page", label: "Website" },
              { href: "/appointments/workspace/integrations", label: "Integrations" },
              { href: "/appointments/workspace/knowledge", label: "Website knowledge" },
            ]
          : []
      }
    >
      {children}
    </AppShell>
  );
}
