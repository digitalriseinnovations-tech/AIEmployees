"use client";

import type { TimeZoneDisplayPreference } from "@/lib/appointments/timezones";
import { shouldOfferTimeZoneToggle } from "@/lib/appointments/timezones";

/**
 * "Business time / My local time" switch. Renders nothing when there is no
 * meaningful choice to offer (visitor timezone not yet detected, or the
 * same as the business's) -- the interface should never show a two-option
 * control with only one real option.
 */
export function TimeZoneToggle({
  businessTimeZone,
  visitorTimeZone,
  preference,
  onChange,
}: {
  businessTimeZone: string;
  visitorTimeZone: string | null;
  preference: TimeZoneDisplayPreference;
  onChange: (next: TimeZoneDisplayPreference) => void;
}) {
  if (!shouldOfferTimeZoneToggle(businessTimeZone, visitorTimeZone)) return null;

  return (
    <div className="inline-flex items-center gap-0.5 rounded-full border border-zinc-200 bg-zinc-50 p-0.5 text-xs">
      <button
        type="button"
        onClick={() => onChange("business")}
        className={`rounded-full px-2.5 py-1 font-medium transition-colors ${
          preference === "business" ? "bg-white text-zinc-900 shadow-sm" : "text-zinc-500 hover:text-zinc-700"
        }`}
      >
        Business time
      </button>
      <button
        type="button"
        onClick={() => onChange("visitor")}
        className={`rounded-full px-2.5 py-1 font-medium transition-colors ${
          preference === "visitor" ? "bg-white text-zinc-900 shadow-sm" : "text-zinc-500 hover:text-zinc-700"
        }`}
      >
        My local time
      </button>
    </div>
  );
}

/** The small caption shown under displayed times, naming exactly which zone is in effect. */
export function TimeZoneCaption({ effectiveTimeZone, businessTimeZone }: { effectiveTimeZone: string; businessTimeZone: string }) {
  const isBusiness = effectiveTimeZone === businessTimeZone;
  return (
    <p className="text-xs text-zinc-400">
      Times shown in {effectiveTimeZone.replace(/_/g, " ")} {isBusiness ? "(business time)" : "(your local time)"}
    </p>
  );
}
