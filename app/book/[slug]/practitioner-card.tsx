import { getPractitionerInitials } from "@/lib/appointments/practitioner-display";
import { localDateKey } from "@/lib/appointments/ai-conversation/date-resolution";
import type { PublicResource } from "@/lib/appointments/public-booking-queries";

const MAX_AREAS_SHOWN = 3;

// Scoped to this one step's cards only -- deliberately NOT the shared
// CARD/CARD_SELECTED constants booking-flow.tsx uses for the service and
// patient-type steps, per this refinement's own "contained to practitioner
// selection only" scope. Restrained accent border + tint + a small check
// badge, replacing the old thick black CARD_SELECTED border.
const CARD_BASE = "relative w-full rounded-2xl border bg-white p-4 text-left shadow-sm transition-all sm:p-5";
const CARD_UNSELECTED = `${CARD_BASE} border-zinc-200 hover:border-zinc-300 hover:shadow-md`;
const CARD_SELECTED_STYLE = `${CARD_BASE} border-indigo-300 bg-indigo-50/50 ring-1 ring-indigo-100`;

function CheckBadge() {
  return (
    <span className="absolute right-3 top-3 flex h-5 w-5 items-center justify-center rounded-full bg-indigo-600 text-white">
      <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-3 w-3">
        <path d="M4 10l4 4 8-8" />
      </svg>
    </span>
  );
}

const AVATAR_SIZES = {
  card: "h-16 w-16 sm:h-[76px] sm:w-[76px]",
  compact: "h-14 w-14",
};

function Avatar({ name, photoUrl, size = "card" }: { name: string; photoUrl: string | null; size?: keyof typeof AVATAR_SIZES }) {
  const sizeClass = AVATAR_SIZES[size];
  if (photoUrl) {
    // eslint-disable-next-line @next/next/no-img-element -- practitioner photos are hosted in Supabase Storage; a plain <img> avoids configuring an external image loader for this one small element.
    return <img src={photoUrl} alt={name} className={`${sizeClass} shrink-0 rounded-full object-cover ring-1 ring-zinc-100`} />;
  }
  return (
    <span className={`flex ${sizeClass} shrink-0 items-center justify-center rounded-full bg-zinc-900 text-base font-semibold text-white sm:text-lg`}>
      {getPractitionerInitials(name)}
    </span>
  );
}

/** Only ever called with a real slot timestamp from the availability engine -- never fabricated (T-013 Phase 5). */
function formatNextAvailable(iso: string, timeZone: string, now: Date): { dayLabel: string; time: string } {
  const slot = new Date(iso);
  const todayKey = localDateKey(now, timeZone);
  const tomorrowKey = localDateKey(new Date(now.getTime() + 24 * 60 * 60 * 1000), timeZone);
  const slotKey = localDateKey(slot, timeZone);
  const time = slot.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone });
  if (slotKey === todayKey) return { dayLabel: "Today", time };
  if (slotKey === tomorrowKey) return { dayLabel: "Tomorrow", time };
  const dayLabel = slot.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone });
  return { dayLabel, time };
}

function NextAvailableBlock({ nextAvailableAt, timeZone, now }: { nextAvailableAt: string | null | undefined; timeZone: string; now: Date }) {
  return (
    <div className="flex shrink-0 flex-col gap-0.5 border-t border-zinc-100 pt-3 sm:min-w-[7.5rem] sm:border-l sm:border-t-0 sm:pl-4 sm:pt-0 sm:text-right">
      <p className="text-[11px] font-medium uppercase tracking-wide text-zinc-400">Next available</p>
      {nextAvailableAt === undefined && <p className="text-sm text-zinc-400">Checking…</p>}
      {nextAvailableAt === null && <p className="text-sm text-zinc-400">No upcoming availability</p>}
      {nextAvailableAt && (
        <>
          <p className="text-sm font-semibold text-zinc-900">{formatNextAvailable(nextAvailableAt, timeZone, now).dayLabel}</p>
          <p className="text-base font-bold text-emerald-700">{formatNextAvailable(nextAvailableAt, timeZone, now).time}</p>
        </>
      )}
    </div>
  );
}

export function AnyAvailableCard({
  selected,
  onSelect,
  nextAvailableAt,
  timeZone,
  now,
}: {
  selected: boolean;
  onSelect: () => void;
  nextAvailableAt: string | null | undefined;
  timeZone: string;
  now: Date;
}) {
  return (
    <button type="button" onClick={onSelect} className={selected ? CARD_SELECTED_STYLE : CARD_UNSELECTED}>
      {selected && <CheckBadge />}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
        <div className="flex items-center gap-3.5 sm:flex-1">
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-xl">⚡</span>
          <div className="min-w-0">
            <p className="text-base font-semibold text-zinc-900">First available</p>
            <p className="mt-0.5 text-sm text-zinc-500">We&apos;ll match you with the earliest available practitioner for this service.</p>
          </div>
        </div>
        <NextAvailableBlock nextAvailableAt={nextAvailableAt} timeZone={timeZone} now={now} />
      </div>
    </button>
  );
}

export function PractitionerCard({
  resource,
  selected,
  onSelect,
  nextAvailableAt,
  timeZone,
  now,
}: {
  resource: PublicResource;
  selected: boolean;
  onSelect: () => void;
  nextAvailableAt: string | null | undefined;
  timeZone: string;
  now: Date;
}) {
  const areas = (resource.areasOfFocus ?? []).slice(0, MAX_AREAS_SHOWN);

  return (
    <button type="button" onClick={onSelect} className={selected ? CARD_SELECTED_STYLE : CARD_UNSELECTED}>
      {selected && <CheckBadge />}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
        <div className="flex items-start gap-3.5 sm:flex-1 sm:items-center">
          <Avatar name={resource.name} photoUrl={resource.photoUrl} />
          <div className="min-w-0 flex-1 pr-6 sm:pr-0">
            <p className="font-semibold text-zinc-900">{resource.name}</p>
            {resource.title && <p className="text-sm text-zinc-500">{resource.title}</p>}
            {resource.bio && <p className="mt-1.5 line-clamp-2 text-sm text-zinc-600">{resource.bio}</p>}
            {areas.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {areas.map((area) => (
                  <span key={area} className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs font-medium text-zinc-600">
                    {area}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
        <NextAvailableBlock nextAvailableAt={nextAvailableAt} timeZone={timeZone} now={now} />
      </div>
    </button>
  );
}

export { Avatar as PractitionerCardAvatar };
