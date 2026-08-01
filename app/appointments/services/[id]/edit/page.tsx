import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { resolveActiveBusinessOrRedirect, canEditConfiguration } from "@/lib/appointments/context";
import { ServiceForm } from "../../service-form";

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
    <main className="mx-auto flex max-w-lg flex-col gap-6 p-8">
      <Link href="/appointments/services" className="text-sm underline">
        &larr; Back to services
      </Link>
      <h1 className="text-xl font-semibold">Edit service</h1>
      <ServiceForm existingService={service} />
    </main>
  );
}
