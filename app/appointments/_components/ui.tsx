"use client";

import { type ReactNode, type InputHTMLAttributes, type TextareaHTMLAttributes, type SelectHTMLAttributes, useId, useState } from "react";
import Link from "next/link";
import { getPractitionerInitials } from "@/lib/appointments/practitioner-display";
import { SparkleIcon, EyeIcon, EyeOffIcon } from "./icons";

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

function Spinner({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg className={`${className} animate-spin`} viewBox="0 0 20 20" fill="none">
      <circle className="opacity-25" cx="10" cy="10" r="8" stroke="currentColor" strokeWidth="2.5" />
      <path className="opacity-90" d="M18 10a8 8 0 0 0-8-8" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

/**
 * The same buttonVariants LinkButton already uses, as a real <button> --
 * every form submit in the product (auth, onboarding, settings,
 * practitioner edit) should use this instead of a hand-rolled
 * `rounded bg-black px-4 py-2 ...` string, so a loading/disabled button
 * looks and behaves identically everywhere (T-014 Sprint A).
 */
export function Button({
  children,
  variant = "primary",
  loading = false,
  loadingText,
  className = "",
  type = "button",
  ...props
}: {
  children: ReactNode;
  variant?: keyof typeof buttonVariants;
  loading?: boolean;
  loadingText?: string;
} & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type={type} className={`${buttonVariants[variant]} ${className}`} disabled={loading || props.disabled} {...props}>
      {loading && <Spinner />}
      {loading ? (loadingText ?? children) : children}
    </button>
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

/**
 * T-014 Sprint A -- the ONE product brand mark, extracted from app-shell.tsx's
 * previously-private version so auth/onboarding uses the exact same gradient
 * sparkle icon as the workspace sidebar, not a lookalike copy.
 */
const brandMarkSizes = {
  sm: { box: "h-8 w-8", icon: "h-4 w-4", radius: "rounded-lg" },
  lg: { box: "h-12 w-12", icon: "h-6 w-6", radius: "rounded-2xl" },
};

export function BrandMark({ size = "sm" }: { size?: keyof typeof brandMarkSizes }) {
  const s = brandMarkSizes[size];
  return (
    <span className={`flex ${s.box} shrink-0 items-center justify-center ${s.radius} bg-gradient-to-br from-indigo-600 to-violet-600 text-white`}>
      <SparkleIcon className={s.icon} />
    </span>
  );
}

/**
 * T-014 Sprint A -- the shared professional-form field language for every
 * basic form in the product (auth, onboarding, settings, practitioner
 * edit). One control style, one focus treatment, one error/helper text
 * pattern -- instead of each form hand-rolling its own `rounded border
 * px-3 py-2` string. Labels are always connected via htmlFor/id (real
 * <label>, not just placement), and aria-describedby links the control to
 * its own helper/error text for screen readers (Phase 8 accessibility).
 */
const fieldControlClass =
  "w-full rounded-lg border border-zinc-200 bg-white px-3.5 py-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 transition-colors focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:cursor-not-allowed disabled:bg-zinc-50 disabled:text-zinc-400";
const fieldErrorClass = "border-red-300 focus:border-red-500 focus:ring-red-500/20";

type FieldChromeProps = {
  label: string;
  helperText?: string;
  error?: string;
  required?: boolean;
  containerClassName?: string;
};

function FieldLabel({ htmlFor, label, required }: { htmlFor: string; label: string; required?: boolean }) {
  return (
    <label htmlFor={htmlFor} className="text-sm font-medium text-zinc-700">
      {label}
      {required && (
        <span className="ml-0.5 text-red-500" aria-hidden="true">
          *
        </span>
      )}
    </label>
  );
}

function FieldMeta({ helperId, errorId, helperText, error }: { helperId?: string; errorId?: string; helperText?: string; error?: string }) {
  return (
    <>
      {helperText && !error && (
        <p id={helperId} className="text-xs text-zinc-500">
          {helperText}
        </p>
      )}
      {error && (
        <p id={errorId} role="alert" className="text-xs font-medium text-red-600">
          {error}
        </p>
      )}
    </>
  );
}

export function TextField({
  label,
  helperText,
  error,
  required,
  containerClassName = "",
  id,
  className = "",
  ...props
}: FieldChromeProps & InputHTMLAttributes<HTMLInputElement>) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const helperId = helperText ? `${fieldId}-helper` : undefined;
  const errorId = error ? `${fieldId}-error` : undefined;
  return (
    <div className={`flex flex-col gap-1.5 ${containerClassName}`}>
      <FieldLabel htmlFor={fieldId} label={label} required={required} />
      <input
        id={fieldId}
        aria-invalid={!!error}
        aria-describedby={[helperId, errorId].filter(Boolean).join(" ") || undefined}
        required={required}
        className={`${fieldControlClass} ${error ? fieldErrorClass : ""} ${className}`}
        {...props}
      />
      <FieldMeta helperId={helperId} errorId={errorId} helperText={helperText} error={error} />
    </div>
  );
}

/** Same field chrome as TextField, plus a show/hide toggle -- never changes what's actually submitted, purely a display toggle on the input's own `type`. */
export function PasswordField({
  label,
  helperText,
  error,
  required,
  containerClassName = "",
  id,
  className = "",
  ...props
}: FieldChromeProps & Omit<InputHTMLAttributes<HTMLInputElement>, "type">) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const helperId = helperText ? `${fieldId}-helper` : undefined;
  const errorId = error ? `${fieldId}-error` : undefined;
  const [visible, setVisible] = useState(false);
  return (
    <div className={`flex flex-col gap-1.5 ${containerClassName}`}>
      <FieldLabel htmlFor={fieldId} label={label} required={required} />
      <div className="relative">
        <input
          id={fieldId}
          type={visible ? "text" : "password"}
          aria-invalid={!!error}
          aria-describedby={[helperId, errorId].filter(Boolean).join(" ") || undefined}
          required={required}
          className={`${fieldControlClass} pr-11 ${error ? fieldErrorClass : ""} ${className}`}
          {...props}
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? "Hide password" : "Show password"}
          aria-pressed={visible}
          className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-zinc-400 transition-colors hover:text-zinc-700"
        >
          {visible ? <EyeOffIcon className="h-[18px] w-[18px]" /> : <EyeIcon className="h-[18px] w-[18px]" />}
        </button>
      </div>
      <FieldMeta helperId={helperId} errorId={errorId} helperText={helperText} error={error} />
    </div>
  );
}

export function TextareaField({
  label,
  helperText,
  error,
  required,
  containerClassName = "",
  id,
  className = "",
  ...props
}: FieldChromeProps & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const helperId = helperText ? `${fieldId}-helper` : undefined;
  const errorId = error ? `${fieldId}-error` : undefined;
  return (
    <div className={`flex flex-col gap-1.5 ${containerClassName}`}>
      <FieldLabel htmlFor={fieldId} label={label} required={required} />
      <textarea
        id={fieldId}
        aria-invalid={!!error}
        aria-describedby={[helperId, errorId].filter(Boolean).join(" ") || undefined}
        required={required}
        className={`${fieldControlClass} resize-y ${error ? fieldErrorClass : ""} ${className}`}
        {...props}
      />
      <FieldMeta helperId={helperId} errorId={errorId} helperText={helperText} error={error} />
    </div>
  );
}

export function SelectField({
  label,
  helperText,
  error,
  required,
  containerClassName = "",
  id,
  className = "",
  children,
  ...props
}: FieldChromeProps & SelectHTMLAttributes<HTMLSelectElement> & { children: ReactNode }) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const helperId = helperText ? `${fieldId}-helper` : undefined;
  const errorId = error ? `${fieldId}-error` : undefined;
  return (
    <div className={`flex flex-col gap-1.5 ${containerClassName}`}>
      <FieldLabel htmlFor={fieldId} label={label} required={required} />
      <select
        id={fieldId}
        aria-invalid={!!error}
        aria-describedby={[helperId, errorId].filter(Boolean).join(" ") || undefined}
        required={required}
        className={`${fieldControlClass} ${error ? fieldErrorClass : ""} ${className}`}
        {...props}
      >
        {children}
      </select>
      <FieldMeta helperId={helperId} errorId={errorId} helperText={helperText} error={error} />
    </div>
  );
}

/** A form-level error banner, distinct from a single field's own inline error (e.g. "incorrect email or password", a server_error fallback). */
export function FormError({ children }: { children: ReactNode }) {
  return (
    <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
      {children}
    </div>
  );
}

/** A form-level success banner (e.g. "Saved.", "Password updated."). */
export function FormSuccess({ children }: { children: ReactNode }) {
  return (
    <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-700">
      {children}
    </div>
  );
}

/** Groups related fields within a longer form (e.g. practitioner profile vs. team-linking) -- a plain heading + stacked children, no visual card-within-card. */
export function FormSection({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className="text-sm font-semibold text-zinc-900">{title}</p>
        {description && <p className="mt-0.5 text-sm text-zinc-500">{description}</p>}
      </div>
      {children}
    </div>
  );
}

/**
 * T-014 Sprint A -- the shared branded shell for every pre-workspace screen
 * (sign in, sign up, forgot/reset password, create clinic): the same brand
 * mark + product name the workspace sidebar uses, a short title/subtitle,
 * and one centered card. Never used inside the workspace itself -- that
 * has its own AppShell.
 */
export function AuthLayout({
  title,
  subtitle,
  children,
  footer,
  wide = false,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-zinc-50 px-4 py-10 sm:py-16">
      <div className="flex w-full max-w-sm flex-col items-center gap-2.5 text-center">
        <BrandMark size="lg" />
        <p className="text-[13px] font-semibold uppercase tracking-wide text-indigo-600">Appointment AI</p>
        <h1 className="text-xl font-semibold tracking-tight text-zinc-900 sm:text-2xl">{title}</h1>
        {subtitle && <p className="max-w-xs text-sm text-zinc-500">{subtitle}</p>}
      </div>
      <div className={`mt-7 w-full ${wide ? "max-w-md" : "max-w-sm"} rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm shadow-zinc-900/[0.03] sm:p-8`}>
        {children}
      </div>
      {footer && <div className="mt-6 text-center text-sm text-zinc-500">{footer}</div>}
    </div>
  );
}
