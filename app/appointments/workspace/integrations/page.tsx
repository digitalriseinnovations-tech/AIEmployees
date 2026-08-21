import { getResendEnv } from "@/lib/env";

type IntegrationStatus = "connected" | "not_connected" | "later_phase";

interface IntegrationRow {
  name: string;
  description: string;
  status: IntegrationStatus;
}

const STATUS_LABEL: Record<IntegrationStatus, string> = {
  connected: "Connected",
  not_connected: "Not connected",
  later_phase: "Later phase",
};

const STATUS_STYLE: Record<IntegrationStatus, string> = {
  connected: "bg-emerald-100 text-emerald-700",
  not_connected: "bg-zinc-100 text-zinc-500",
  later_phase: "bg-zinc-100 text-zinc-400",
};

/**
 * Truthful status only -- no row here ever claims "connected" unless the
 * corresponding server-only credential is actually present. This never
 * reads a secret's value, only whether it exists (process.env access is
 * server-only here; this page is a Server Component and nothing below is
 * sent to the browser).
 */
export default function IntegrationsPage() {
  const emailConfigured = getResendEnv() !== null;
  const aiConfigured = Boolean(process.env.ANTHROPIC_API_KEY);

  const rows: IntegrationRow[] = [
    {
      name: "Email notifications",
      description: "Booking confirmations, reschedules, cancellations and reminders, sent via Resend.",
      status: emailConfigured ? "connected" : "not_connected",
    },
    {
      name: "AI receptionist (website chat)",
      description: "Lets visitors book by chatting instead of using the step-by-step form.",
      status: aiConfigured ? "connected" : "not_connected",
    },
    {
      name: "Website AI knowledge base",
      description: "Importing your website's content so the AI can answer questions about your business.",
      status: "not_connected",
    },
    {
      name: "Calendar sync (Google/Outlook)",
      description: "Two-way sync with an external calendar.",
      status: "not_connected",
    },
    {
      name: "WhatsApp",
      description: "Booking and reminders over WhatsApp.",
      status: "later_phase",
    },
    {
      name: "Phone",
      description: "An AI phone agent for calls.",
      status: "later_phase",
    },
  ];

  return (
    <div className="flex max-w-2xl flex-col gap-5">
      <div>
        <h1 className="text-lg font-semibold text-zinc-900">Integrations</h1>
        <p className="mt-1 text-sm text-zinc-500">
          What&apos;s actually connected right now -- nothing here is shown as connected unless it is.
        </p>
      </div>

      <div className="flex flex-col divide-y divide-zinc-100 overflow-hidden rounded-xl border border-zinc-200 bg-white">
        {rows.map((row) => (
          <div key={row.name} className="flex items-center justify-between gap-4 px-5 py-4">
            <div>
              <p className="text-sm font-medium text-zinc-900">{row.name}</p>
              <p className="mt-0.5 text-xs text-zinc-500">{row.description}</p>
            </div>
            <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${STATUS_STYLE[row.status]}`}>
              {STATUS_LABEL[row.status]}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
