"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter, useSearchParams, usePathname } from "next/navigation";

const STATUS_OPTIONS = [
  { value: "confirmed", label: "Confirmed" },
  { value: "completed", label: "Completed" },
  { value: "cancelled", label: "Cancelled" },
  { value: "no_show", label: "No-show" },
  { value: "held", label: "Held" },
  { value: "reschedule_requested", label: "Rescheduling" },
  { value: "cancellation_requested", label: "Cancelling" },
];

export function ListFilters({
  resources,
  services,
}: {
  resources: { id: string; name: string }[];
  services: { id: string; name: string }[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [, startTransition] = useTransition();
  const [search, setSearch] = useState(searchParams.get("search") ?? "");

  function setParam(key: string, value: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (value) params.set(key, value);
    else params.delete(key);
    params.delete("appointment");
    startTransition(() => router.push(`${pathname}?${params.toString()}`));
  }

  useEffect(() => {
    const handle = setTimeout(() => {
      if (search !== (searchParams.get("search") ?? "")) setParam("search", search);
    }, 350);
    return () => clearTimeout(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <input
        type="text"
        placeholder="Search patient, practitioner, service…"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        className="min-w-64 rounded-lg border border-zinc-200 px-3 py-1.5 text-sm"
      />
      <select
        value={searchParams.get("status") ?? ""}
        onChange={(e) => setParam("status", e.target.value)}
        className="rounded-lg border border-zinc-200 px-3 py-1.5 text-sm text-zinc-700"
      >
        <option value="">All statuses</option>
        {STATUS_OPTIONS.map((s) => (
          <option key={s.value} value={s.value}>
            {s.label}
          </option>
        ))}
      </select>
      <select
        value={searchParams.get("resourceId") ?? ""}
        onChange={(e) => setParam("resourceId", e.target.value)}
        className="rounded-lg border border-zinc-200 px-3 py-1.5 text-sm text-zinc-700"
      >
        <option value="">All practitioners</option>
        {resources.map((r) => (
          <option key={r.id} value={r.id}>
            {r.name}
          </option>
        ))}
      </select>
      <select
        value={searchParams.get("serviceId") ?? ""}
        onChange={(e) => setParam("serviceId", e.target.value)}
        className="rounded-lg border border-zinc-200 px-3 py-1.5 text-sm text-zinc-700"
      >
        <option value="">All services</option>
        {services.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>
      <input
        type="date"
        value={searchParams.get("from") ?? ""}
        onChange={(e) => setParam("from", e.target.value)}
        className="rounded-lg border border-zinc-200 px-3 py-1.5 text-sm text-zinc-700"
      />
      <span className="text-sm text-zinc-400">to</span>
      <input
        type="date"
        value={searchParams.get("to") ?? ""}
        onChange={(e) => setParam("to", e.target.value)}
        className="rounded-lg border border-zinc-200 px-3 py-1.5 text-sm text-zinc-700"
      />
    </div>
  );
}
