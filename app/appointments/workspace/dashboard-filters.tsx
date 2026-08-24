"use client";

import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { PERIOD_PRESET_LABELS, type PeriodPreset } from "@/lib/appointments/workspace/period";

const PRESETS = Object.keys(PERIOD_PRESET_LABELS) as Exclude<PeriodPreset, "custom">[];

export function DashboardFilters({
  resources,
  services,
}: {
  resources: { id: string; name: string }[];
  services: { id: string; name: string }[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const activePreset = (searchParams.get("period") as PeriodPreset | null) ?? "today";

  function setParam(key: string, value: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (value) params.set(key, value);
    else params.delete(key);
    router.push(`${pathname}?${params.toString()}`);
  }

  function setPreset(preset: PeriodPreset) {
    const params = new URLSearchParams(searchParams.toString());
    params.set("period", preset);
    if (preset !== "custom") {
      params.delete("from");
      params.delete("to");
    }
    router.push(`${pathname}?${params.toString()}`);
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <nav className="flex flex-wrap gap-1 rounded-lg bg-zinc-100 p-1">
        {PRESETS.map((preset) => (
          <button
            key={preset}
            type="button"
            onClick={() => setPreset(preset)}
            className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
              activePreset === preset ? "bg-white text-indigo-700 shadow-sm ring-1 ring-indigo-100" : "text-zinc-500 hover:text-zinc-800"
            }`}
          >
            {PERIOD_PRESET_LABELS[preset]}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setPreset("custom")}
          className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
            activePreset === "custom" ? "bg-white text-indigo-700 shadow-sm ring-1 ring-indigo-100" : "text-zinc-500 hover:text-zinc-800"
          }`}
        >
          Custom
        </button>
      </nav>
      {activePreset === "custom" && (
        <div className="flex items-center gap-2">
          <input
            type="date"
            value={searchParams.get("from") ?? ""}
            onChange={(e) => setParam("from", e.target.value)}
            className="rounded-lg border border-zinc-200 px-3 py-1.5 text-sm"
          />
          <span className="text-sm text-zinc-400">to</span>
          <input
            type="date"
            value={searchParams.get("to") ?? ""}
            onChange={(e) => setParam("to", e.target.value)}
            className="rounded-lg border border-zinc-200 px-3 py-1.5 text-sm"
          />
        </div>
      )}
      <div className="flex min-w-0 flex-wrap gap-2 sm:ml-auto sm:flex-nowrap">
        {/* max-w + truncate: a <select>'s rendered width otherwise follows its
            longest <option> text (e.g. a real service name like "Physiotherapy
            Consultation"), which can force this flex row wider than a mobile
            viewport regardless of the container's own flex-wrap -- found live
            during T-011 verification against more realistic clinic data than
            prior sprints' shorter demo names. */}
        <select
          value={searchParams.get("resourceId") ?? ""}
          onChange={(e) => setParam("resourceId", e.target.value)}
          className="max-w-[45vw] truncate rounded-lg border border-zinc-200 px-3 py-1.5 text-sm text-zinc-700 sm:max-w-none"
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
          className="max-w-[45vw] truncate rounded-lg border border-zinc-200 px-3 py-1.5 text-sm text-zinc-700 sm:max-w-none"
        >
          <option value="">All services</option>
          {services.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}
