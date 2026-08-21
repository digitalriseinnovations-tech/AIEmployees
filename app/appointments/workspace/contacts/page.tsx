import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { resolveActiveBusinessOrRedirect } from "@/lib/appointments/context";

export default async function ContactsPage() {
  const business = await resolveActiveBusinessOrRedirect();
  const supabase = await createClient();

  const { data: contacts } = await supabase
    .from("contacts")
    .select("id, name, email, phone, created_at")
    .eq("business_id", business.businessId)
    .order("name");

  const rows = contacts ?? [];

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-lg font-semibold text-zinc-900">Contacts</h1>
        <p className="mt-1 text-sm text-zinc-500">
          {rows.length} {rows.length === 1 ? "person" : "people"} who have enquired or booked with {business.businessName}.
        </p>
      </div>

      {rows.length === 0 && (
        <div className="rounded-xl border border-dashed border-zinc-200 py-10 text-center text-sm text-zinc-400">
          No contacts yet. They&apos;ll show up here as soon as someone books or enquires.
        </div>
      )}

      <div className="flex flex-col gap-2">
        {rows.map((contact) => (
          <Link
            key={contact.id}
            href={`/appointments/workspace/patients/${contact.id}`}
            className="flex items-center justify-between gap-3 rounded-lg border border-zinc-200 bg-white px-4 py-3 text-sm shadow-sm transition-colors hover:border-zinc-300"
          >
            <div>
              <p className="font-medium text-zinc-900">{contact.name}</p>
              <p className="mt-0.5 text-xs text-zinc-500">{[contact.email, contact.phone].filter(Boolean).join(" · ") || "No contact details on file"}</p>
            </div>
            <span className="text-xs text-zinc-400">View profile &rarr;</span>
          </Link>
        ))}
      </div>
    </div>
  );
}
