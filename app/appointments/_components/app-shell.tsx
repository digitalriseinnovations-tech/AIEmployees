"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { NavContent } from "./sidebar-nav";
import { MenuIcon, CloseIcon, BellIcon } from "./icons";
import { BrandMark } from "./ui";
import { signOutAction } from "@/lib/auth/actions";

const PAGE_TITLES: { prefix: string; title: string }[] = [
  { prefix: "/appointments/workspace/calendar", title: "Calendar" },
  { prefix: "/appointments/workspace/appointments", title: "Appointments" },
  { prefix: "/appointments/workspace/contacts", title: "Patients" },
  { prefix: "/appointments/workspace/my-schedule", title: "My Schedule" },
  { prefix: "/appointments/workspace/ai-conversations", title: "AI Conversations" },
  { prefix: "/appointments/workspace/activity", title: "Reminders" },
  { prefix: "/appointments/workspace/settings", title: "Settings" },
  { prefix: "/appointments/workspace/practitioners", title: "Practitioner analytics" },
  { prefix: "/appointments/workspace/patients", title: "Patient profile" },
  { prefix: "/appointments/workspace", title: "Overview" },
  { prefix: "/appointments/services", title: "Services" },
  { prefix: "/appointments/resources", title: "Practitioners" },
  { prefix: "/appointments/availability", title: "Availability" },
  { prefix: "/appointments/public-page", title: "Public Booking" },
  { prefix: "/appointments/workspace/integrations", title: "Integrations" },
  { prefix: "/appointments/workspace/knowledge", title: "Website knowledge" },
  { prefix: "/appointments", title: "Setup Checklist" },
];

function pageTitleFor(pathname: string): string {
  return PAGE_TITLES.find((p) => pathname.startsWith(p.prefix))?.title ?? "Appointment AI";
}

export function AppShell({
  businessName,
  userEmail,
  role,
  canManage,
  showMySchedule,
  escalatedCount,
  configurationIncomplete,
  moreLinks,
  children,
}: {
  businessName: string;
  userEmail: string;
  role: string;
  canManage: boolean;
  showMySchedule: boolean;
  escalatedCount: number;
  configurationIncomplete: boolean;
  moreLinks: { href: string; label: string }[];
  children: React.ReactNode;
}) {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const pathname = usePathname();

  return (
    <div className="appointment-shell flex min-h-full bg-zinc-50">
      {/* Desktop sidebar */}
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-zinc-200 bg-white md:flex">
        <BrandHeader businessName={businessName} />
        <NavContent canManage={canManage} showMySchedule={showMySchedule} escalatedCount={escalatedCount} moreLinks={moreLinks} />
      </aside>

      {/* Mobile drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-40 md:hidden">
          <button
            type="button"
            aria-label="Close menu"
            className="absolute inset-0 bg-zinc-900/40"
            onClick={() => setMobileNavOpen(false)}
          />
          <div className="relative flex h-full w-72 max-w-[85vw] flex-col bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-zinc-100 px-4 py-4">
              <SidebarBrandMark businessName={businessName} />
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Close menu"
                className="rounded-md p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
              >
                <CloseIcon className="h-5 w-5" />
              </button>
            </div>
            <NavContent canManage={canManage} showMySchedule={showMySchedule} escalatedCount={escalatedCount} moreLinks={moreLinks} />
          </div>
        </div>
      )}

      <div className="flex min-h-screen min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-zinc-200 bg-white/90 px-4 py-3 backdrop-blur sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open menu"
              className="rounded-md p-1.5 text-zinc-500 hover:bg-zinc-100 md:hidden"
            >
              <MenuIcon className="h-5 w-5" />
            </button>
            <h2 className="truncate text-sm font-semibold text-zinc-900">{pageTitleFor(pathname)}</h2>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {configurationIncomplete && (
              <Link
                href="/appointments"
                className="hidden rounded-full bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800 ring-1 ring-inset ring-amber-200 hover:bg-amber-100 sm:inline-block"
              >
                Setup incomplete
              </Link>
            )}
            {escalatedCount > 0 && (
              <Link
                href="/appointments/workspace/ai-conversations?status=escalated"
                aria-label={`${escalatedCount} conversations need attention`}
                className="relative rounded-md p-1.5 text-zinc-500 hover:bg-zinc-100"
              >
                <BellIcon className="h-5 w-5" />
                <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-semibold text-white">
                  {escalatedCount}
                </span>
              </Link>
            )}
            <div className="relative">
              <button
                type="button"
                onClick={() => setUserMenuOpen((v) => !v)}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-indigo-600 text-xs font-semibold text-white"
                aria-label="Account menu"
              >
                {userEmail.slice(0, 1).toUpperCase()}
              </button>
              {userMenuOpen && (
                <>
                  <button type="button" aria-hidden className="fixed inset-0 z-40 cursor-default" onClick={() => setUserMenuOpen(false)} />
                  <div className="absolute right-0 z-50 mt-2 w-56 rounded-xl border border-zinc-200 bg-white p-1.5 shadow-lg">
                    <div className="px-2.5 py-2">
                      <p className="truncate text-sm font-medium text-zinc-900">{userEmail}</p>
                      <p className="text-xs capitalize text-zinc-400">{role}</p>
                    </div>
                    <div className="my-1 border-t border-zinc-100" />
                    <form action={signOutAction}>
                      <button type="submit" className="w-full rounded-lg px-2.5 py-1.5 text-left text-sm text-zinc-600 hover:bg-zinc-50">
                        Sign out
                      </button>
                    </form>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 lg:py-8">{children}</main>
      </div>
    </div>
  );
}

function BrandHeader({ businessName }: { businessName: string }) {
  return (
    <div className="border-b border-zinc-100 px-4 py-4">
      <SidebarBrandMark businessName={businessName} />
    </div>
  );
}

/** The sidebar's own composite mark (icon + wordmark + business name) -- the icon itself is the same shared BrandMark auth/onboarding uses (T-014 Sprint A), not a lookalike copy. */
function SidebarBrandMark({ businessName }: { businessName: string }) {
  return (
    <Link href="/appointments/workspace" className="flex items-center gap-2.5">
      <BrandMark size="sm" />
      <span className="min-w-0">
        <span className="block text-[13px] font-semibold leading-tight text-zinc-900">Appointment AI</span>
        <span className="block truncate text-[11px] font-medium leading-tight text-indigo-500">for {businessName}</span>
      </span>
    </Link>
  );
}
