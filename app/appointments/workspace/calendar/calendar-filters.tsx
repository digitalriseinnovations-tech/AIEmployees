"use client";

import { useRouter, useSearchParams, usePathname } from "next/navigation";

export function CalendarFilters({
  resources,
  services,
}: {
  resources: { id: string; name: string }[];
  services: { id: string; name: string }[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  function setParam(key: string, value: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (value) params.set(key, value);
    else params.delete(key);
    params.delete("appointment");
    router.push(`${pathname}?${params.toString()}`);
  }

  return (
    <div className="flex gap-2">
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
    </div>
  );
}
