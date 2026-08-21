"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

// Some of these routes live outside /appointments/workspace (Services,
// Doctors, Availability, Website connection) -- they are older,
// already-working "configuration" pages, reused here rather than
// duplicated. Navigating to one of them leaves the workspace shell (they
// have their own simple "back to configuration" link); everything under
// /appointments/workspace stays inside this nav.
const BASE_TABS = [
  { href: "/appointments/workspace", label: "Overview" },
  { href: "/appointments/workspace/calendar", label: "Calendar" },
  { href: "/appointments/workspace/appointments", label: "Appointments" },
  { href: "/appointments/workspace/contacts", label: "Contacts" },
  { href: "/appointments/services", label: "Services" },
  { href: "/appointments/resources", label: "Doctors" },
  { href: "/appointments/availability", label: "Availability" },
  { href: "/appointments/workspace/activity", label: "Reminders" },
  { href: "/appointments/workspace/ai-conversations", label: "AI Conversations" },
  { href: "/appointments/workspace/knowledge", label: "Website knowledge" },
  { href: "/appointments/public-page", label: "Website" },
  { href: "/appointments/workspace/integrations", label: "Integrations" },
  { href: "/appointments/workspace/settings", label: "Settings" },
];

export function WorkspaceNav({ showMySchedule }: { showMySchedule: boolean }) {
  const pathname = usePathname();
  const tabs = showMySchedule
    ? [...BASE_TABS.slice(0, 4), { href: "/appointments/workspace/my-schedule", label: "My Schedule" }, ...BASE_TABS.slice(4)]
    : BASE_TABS;

  return (
    <nav className="flex gap-1">
      {tabs.map((tab) => {
        const isActive = tab.href === "/appointments/workspace" ? pathname === tab.href : pathname.startsWith(tab.href);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            className={`shrink-0 rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
              isActive ? "bg-zinc-900 text-white" : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
            }`}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
