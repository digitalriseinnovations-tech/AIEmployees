"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const BASE_TABS = [
  { href: "/appointments/workspace", label: "Dashboard" },
  { href: "/appointments/workspace/calendar", label: "Calendar" },
  { href: "/appointments/workspace/appointments", label: "Appointments" },
];

export function WorkspaceNav({ showMySchedule }: { showMySchedule: boolean }) {
  const pathname = usePathname();
  const tabs = showMySchedule
    ? [...BASE_TABS, { href: "/appointments/workspace/my-schedule", label: "My Schedule" }]
    : BASE_TABS;

  return (
    <nav className="flex gap-1">
      {tabs.map((tab) => {
        const isActive = tab.href === "/appointments/workspace" ? pathname === tab.href : pathname.startsWith(tab.href);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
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
