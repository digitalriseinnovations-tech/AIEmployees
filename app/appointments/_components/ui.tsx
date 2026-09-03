import type { ReactNode } from "react";
import Link from "next/link";
import { getPractitionerInitials } from "@/lib/appointments/practitioner-display";

/**
 * Small, reusable design-system primitives for the authenticated Clinic
 * Workspace (T-011.5). Deliberately not a component library -- just the
 * handful of shapes every workspace page already needed and was
 * hand-duplicating (card, KPI tile, page header, empty state, section
 * header, badge, button). No new UI dependency added; plain Tailwind
 * classes only, matching this project's existing minimal-dependency
 * discipline and the zinc-based palette already established since T-008.
 */

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold tracking-tight text-zinc-900">{title}</h1>
        {description && <p className="mt-0.5 text-sm text-zinc-500">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  );
}

/** For a secondary/form page reached by drilling in (e.g. "Edit service") -- a small back-link plus title, distinct from PageHeader's primary-page framing. */
export function FormPageHeader({ title, backHref, backLabel }: { title: string; backHref: string; backLabel: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Link href={backHref} className="text-sm font-medium text-zinc-500 hover:text-zinc-800">
        &larr; {backLabel}
      </Link>
      <h1 className="text-xl font-semibold tracking-tight text-zinc-900">{title}</h1>
    </div>
  );
}

export function SectionHeader({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between">
      <p className="text-base font-semibold text-zinc-900">{title}</p>
      {action}
    </div>
  );
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm shadow-zinc-900/[0.02] ${className}`}>{children}</div>;
}

type KpiTone = "default" | "accent" | "info" | "positive" | "warm" | "danger" | "violet";

const kpiToneStyles: Record<KpiTone, { number: string; surface: string; chip: string }> = {
  default: { number: "text-zinc-900", surface: "border-zinc-200 bg-white", chip: "bg-zinc-100 text-zinc-500" },
  accent: { number: "text-indigo-700", surface: "border-indigo-100 bg-indigo-50/50", chip: "bg-indigo-100 text-indigo-600" },
  info: { number: "text-blue-700", surface: "border-zinc-200 bg-white", chip: "bg-blue-100 text-blue-600" },
  positive: { number: "text-emerald-700", surface: "border-zinc-200 bg-white", chip: "bg-emerald-100 text-emerald-600" },
  warm: { number: "text-amber-700", surface: "border-zinc-200 bg-white", chip: "bg-amber-100 text-amber-600" },
  danger: { number: "text-red-700", surface: "border-zinc-200 bg-white", chip: "bg-red-100 text-red-600" },
  violet: { number: "text-violet-700", surface: "border-zinc-200 bg-white", chip: "bg-violet-100 text-violet-600" },
};

/**
 * `icon` gives the card a small tinted chip (used on the "today" hero row);
 * `compact` drops the icon/padding for the denser historical Analytics grid,
 * which is deliberately plainer so it reads as secondary to today's
 * operations (T-011.5 visual polish: "Analytics should feel secondary").
 * Only "accent" gets a tinted card surface -- every other tone tints just
 * the icon chip and number, keeping the page mostly neutral (~90/10).
 */
export function KpiCard({
  label,
  value,
  sub,
  tone = "default",
  icon,
  compact = false,
}: {
  label: string;
  value: ReactNode;
  sub?: string;
  tone?: KpiTone;
  icon?: ReactNode;
  compact?: boolean;
}) {
  const styles = kpiToneStyles[tone];
  if (compact) {
    return (
      <div className="rounded-2xl border border-zinc-200 bg-white p-4">
        <p className={`text-xl font-semibold tabular-nums ${styles.number}`}>{value}</p>
        <p className="mt-0.5 text-sm text-zinc-500">{label}</p>
        {sub && <p className="mt-1 text-xs text-zinc-400">{sub}</p>}
      </div>
    );
  }
  return (
    <div className={`rounded-2xl border p-4 shadow-sm shadow-zinc-900/[0.02] ${styles.surface}`}>
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium text-zinc-500">{label}</p>
        {icon && <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${styles.chip}`}>{icon}</span>}
      </div>
      <p className={`mt-2 text-[28px] font-semibold leading-none tabular-nums ${styles.number}`}>{value}</p>
      {sub && <p className="mt-1.5 text-xs text-zinc-400">{sub}</p>}
    </div>
  );
}

const badgeTones: Record<string, string> = {
  zinc: "bg-zinc-100 text-zinc-600",
  blue: "bg-blue-50 text-blue-700 ring-1 ring-inset ring-blue-200",
  amber: "bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-200",
  emerald: "bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200",
  red: "bg-red-50 text-red-700 ring-1 ring-inset ring-red-200",
  violet: "bg-violet-50 text-violet-700 ring-1 ring-inset ring-violet-200",
  indigo: "bg-indigo-50 text-indigo-700 ring-1 ring-inset ring-indigo-200",
  orange: "bg-orange-50 text-orange-700 ring-1 ring-inset ring-orange-200",
};

export function Badge({ children, tone = "zinc" }: { children: ReactNode; tone?: keyof typeof badgeTones }) {
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${badgeTones[tone]}`}>{children}</span>;
}

export function EmptyState({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-zinc-200 bg-zinc-50/60 px-6 py-10 text-center">
      <p className="text-sm font-medium text-zinc-700">{title}</p>
      {description && <p className="max-w-sm text-sm text-zinc-500">{description}</p>}
      {action}
    </div>
  );
}

const buttonBase = "inline-flex items-center justify-center gap-1.5 rounded-lg text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40";
const buttonVariants = {
  primary: `${buttonBase} bg-indigo-600 px-3.5 py-2 text-white shadow-sm hover:bg-indigo-700`,
  secondary: `${buttonBase} border border-zinc-200 bg-white px-3.5 py-2 text-zinc-700 hover:bg-zinc-50`,
  ghost: `${buttonBase} px-2.5 py-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900`,
};

export function LinkButton({
  href,
  children,
  variant = "primary",
  className = "",
}: {
  href: string;
  children: ReactNode;
  variant?: keyof typeof buttonVariants;
  className?: string;
}) {
  return (
    <Link href={href} className={`${buttonVariants[variant]} ${className}`}>
      {children}
    </Link>
  );
}

const avatarSizes = {
  sm: "h-9 w-9 text-xs",
  md: "h-14 w-14 text-base",
  lg: "h-24 w-24 text-2xl",
};

/** Real photo when configured; otherwise a real initials avatar -- never a placeholder stock photo. */
export function PractitionerAvatar({
  name,
  photoUrl,
  size = "md",
}: {
  name: string;
  photoUrl: string | null;
  size?: keyof typeof avatarSizes;
}) {
  if (photoUrl) {
    // eslint-disable-next-line @next/next/no-img-element -- practitioner photos live in Supabase Storage, an external host next/image cannot optimize without additional per-deployment configuration; a plain <img> keeps this a small, safe change.
    return <img src={photoUrl} alt={name} className={`${avatarSizes[size]} shrink-0 rounded-full object-cover ring-1 ring-zinc-200`} />;
  }
  return (
    <span
      className={`flex ${avatarSizes[size]} shrink-0 items-center justify-center rounded-full bg-indigo-100 font-semibold text-indigo-700 ring-1 ring-zinc-200`}
    >
      {getPractitionerInitials(name)}
    </span>
  );
}
