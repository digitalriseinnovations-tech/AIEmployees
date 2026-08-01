import Link from "next/link";
import { redirect } from "next/navigation";
import { resolveActiveBusinessOrRedirect, canEditConfiguration } from "@/lib/appointments/context";
import { ServiceForm } from "../service-form";

export default async function NewServicePage() {
  const business = await resolveActiveBusinessOrRedirect();
  if (!canEditConfiguration(business.role)) redirect("/appointments/services");

  return (
    <main className="mx-auto flex max-w-lg flex-col gap-6 p-8">
      <Link href="/appointments/services" className="text-sm underline">
        &larr; Back to services
      </Link>
      <h1 className="text-xl font-semibold">Add a service</h1>
      <ServiceForm />
    </main>
  );
}
