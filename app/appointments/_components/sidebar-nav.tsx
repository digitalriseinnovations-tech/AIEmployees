"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  OverviewIcon,
  CalendarIcon,
  AppointmentsIcon,
  PatientsIcon,
  AiConversationsIcon,
  PractitionersIcon,
  MyScheduleIcon,
  ServicesIcon,
  AvailabilityIcon,
  RemindersIcon,
  SettingsIcon,
  MoreIcon,
  LinkIcon,
  ChecklistIcon,
} from "./icons";

type NavItem = {
  href: string;
  label: string;
  icon: (props: { className?: string }) => React.ReactElement;
  badge?: number;
  /** Marks the AI Receptionist entry point so it reads as the product's distinct "intelligent" surface (T-011.5 visual polish), not a new capability. */
  accent?: "violet";
};
type NavGroup = { label: string | null; items: NavItem[] };

/**
 * The nav hierarchy T-011.5 asked for, mapped onto existing routes without
 * moving any of them (Services/Practitioners/Availability live outside
 * /appointments/workspace -- see app/appointments/layout.tsx's own comment
 * for why the shell wraps the whole /appointments tree instead of just
 * /workspace). "Contacts" -> "Patients" and "Doctors"/"Resources" ->
 * "Practitioners" per this task's own terminology guidance -- labels only,
 * the underlying generic `contacts`/`resources` tables are untouched.
 */
function buildGroups(params: { canManage: boolean; showMySchedule: boolean; escalatedCount: number }): NavGroup[] {
  const groups: NavGroup[] = [
    {
      label: "Workspace",
      items: [
        { href: "/appointments/workspace", label: "Overview", icon: OverviewIcon },
        { href: "/appointments/workspace/calendar", label: "Calendar", icon: CalendarIcon },
        { href: "/appointments/workspace/appointments", label: "Appointments", icon: AppointmentsIcon },
      ],
    },
  ];

  if (params.showMySchedule) {
    groups.push({
      label: "Team",
      items: [{ href: "/appointments/workspace/my-schedule", label: "My Schedule", icon: MyScheduleIcon }],
    });
  }

  if (params.canManage) {
    groups[0].items.push({ href: "/appointments/workspace/contacts", label: "Patients", icon: PatientsIcon });
    groups.push({
      label: "AI Receptionist",
      items: [
        { href: "/appointments/workspace/ai-conversations", label: "AI Conversations", icon: AiConversationsIcon, badge: params.escalatedCount, accent: "violet" },
      ],
    });
    const teamGroup = groups.find((g) => g.label === "Team");
    const practitionersItem = { href: "/appointments/resources", label: "Practitioners", icon: PractitionersIcon };
    if (teamGroup) teamGroup.items.unshift(practitionersItem);
    else groups.push({ label: "Team", items: [practitionersItem] });

    groups.push({
      label: "Clinic Setup",
      items: [
        { href: "/appointments/services", label: "Services", icon: ServicesIcon },
        { href: "/appointments/availability", label: "Availability", icon: AvailabilityIcon },
        { href: "/appointments/workspace/activity", label: "Reminders", icon: RemindersIcon },
        { href: "/appointments/public-page", label: "Public Booking", icon: LinkIcon },
        { href: "/appointments", label: "Setup Checklist", icon: ChecklistIcon },
      ],
    });
  }

  return groups;
}

const EXACT_MATCH_ONLY = new Set(["/appointments/workspace", "/appointments"]);

function isActive(pathname: string, href: string): boolean {
  return EXACT_MATCH_ONLY.has(href) ? pathname === href : pathname.startsWith(href);
}

function NavLink({ item, active }: { item: NavItem; active: boolean }) {
  const Icon = item.icon;
  const isViolet = item.accent === "violet";
  const activeBg = isViolet ? "bg-violet-600" : "bg-indigo-600";
  const inactiveClass = isViolet
    ? "text-zinc-600 hover:bg-violet-50 hover:text-violet-700"
    : "text-zinc-600 hover:bg-indigo-50 hover:text-indigo-700";
  const inactiveIconClass = isViolet ? "text-violet-400 group-hover:text-violet-600" : "text-zinc-400 group-hover:text-indigo-500";
  return (
    <Link
      href={item.href}
      className={`group flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
        active ? `${activeBg} text-white` : inactiveClass
      }`}
    >
      <Icon className={`h-[18px] w-[18px] shrink-0 ${active ? "text-white" : inactiveIconClass}`} />
      <span className="min-w-0 flex-1 truncate">{item.label}</span>
      {!!item.badge && (
        <span className={`shrink-0 rounded-full px-1.5 py-0.5 text-[11px] font-semibold ${active ? "bg-white/20 text-white" : "bg-amber-100 text-amber-800"}`}>
          {item.badge}
        </span>
      )}
    </Link>
  );
}

export function NavContent({
  canManage,
  showMySchedule,
  escalatedCount,
  moreLinks,
}: {
  canManage: boolean;
  showMySchedule: boolean;
  escalatedCount: number;
  moreLinks?: { href: string; label: string }[];
}) {
  const pathname = usePathname();
  const groups = buildGroups({ canManage, showMySchedule, escalatedCount });

  return (
    <nav className="flex flex-1 flex-col gap-5 overflow-y-auto px-3 py-4">
      {groups.map((group) => (
        <div key={group.label ?? "root"}>
          {group.label && (
            <p
              className={`mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider ${
                group.label === "AI Receptionist" ? "text-violet-400" : "text-zinc-400"
              }`}
            >
              {group.label}
            </p>
          )}
          <div className="flex flex-col gap-0.5">
            {group.items.map((item) => (
              <NavLink key={item.href} item={item} active={isActive(pathname, item.href)} />
            ))}
          </div>
        </div>
      ))}

      {canManage && moreLinks && moreLinks.length > 0 && (
        <div className="mt-auto">
          <p className="mb-1.5 flex items-center gap-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
            <MoreIcon className="h-3.5 w-3.5" /> More
          </p>
          <div className="flex flex-col gap-0.5">
            {moreLinks.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                  isActive(pathname, link.href) ? "bg-zinc-100 text-zinc-900" : "text-zinc-400 hover:bg-zinc-50 hover:text-zinc-700"
                }`}
              >
                {link.label}
              </Link>
            ))}
          </div>
        </div>
      )}

      {canManage && (
        <div className="border-t border-zinc-100 pt-3">
          <NavLink item={{ href: "/appointments/workspace/settings", label: "Settings", icon: SettingsIcon }} active={isActive(pathname, "/appointments/workspace/settings")} />
        </div>
      )}
    </nav>
  );
}
