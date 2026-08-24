import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { resolveActiveBusinessOrRedirect, canEditConfiguration } from "@/lib/appointments/context";
import { ServiceForm } from "../../service-form";
import { FormPageHeader, Card } from "../../../_components/ui";

export default async function EditServicePage({ params }: { params: Promise<{ id: string }> }) {
  const business = await resolveActiveBusinessOrRedirect();
  if (!canEditConfiguration(business.role)) redirect("/appointments/services");

  const { id } = await params;
  const supabase = await createClient();
  const { data: service } = await supabase
    .from("services")
    .select("id, name, duration_minutes, buffer_before_minutes, buffer_after_minutes")
    .eq("id", id)
    .eq("business_id", business.businessId)
    .maybeSingle();

  if (!service) notFound();

  return (
    <div className="mx-auto flex max-w-lg flex-col gap-6">
      <FormPageHeader title="Edit service" backHref="/appointments/services" backLabel="Back to services" />
      <Card>
        <ServiceForm existingService={service} />
      </Card>
    </div>
  );
}
