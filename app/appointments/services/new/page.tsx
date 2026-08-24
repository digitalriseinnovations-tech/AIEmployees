import { redirect } from "next/navigation";
import { resolveActiveBusinessOrRedirect, canEditConfiguration } from "@/lib/appointments/context";
import { ServiceForm } from "../service-form";
import { FormPageHeader, Card } from "../../_components/ui";

export default async function NewServicePage() {
  const business = await resolveActiveBusinessOrRedirect();
  if (!canEditConfiguration(business.role)) redirect("/appointments/services");

  return (
    <div className="mx-auto flex max-w-lg flex-col gap-6">
      <FormPageHeader title="Add a service" backHref="/appointments/services" backLabel="Back to services" />
      <Card>
        <ServiceForm />
      </Card>
    </div>
  );
}
