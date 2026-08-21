import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { resolveActiveBusinessOrRedirect } from "@/lib/appointments/context";
import { fetchAiConversations } from "@/lib/appointments/workspace/ai-conversations-queries";

const STATUS_STYLES: Record<string, string> = {
  active: "bg-zinc-100 text-zinc-600",
  escalated: "bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-200",
  completed: "bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200",
  abandoned: "bg-zinc-50 text-zinc-400",
};

function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export default async function AiConversationsPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const business = await resolveActiveBusinessOrRedirect();
  const { status } = await searchParams;
  const supabase = await createClient();
  const conversations = await fetchAiConversations(supabase, business.businessId, { status });
  const escalatedCount = conversations.filter((c) => c.status === "escalated").length;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-semibold text-zinc-900">AI Conversations</h1>
          <p className="mt-0.5 text-sm text-zinc-500">
            Every conversation Appointment AI has had with a patient.
            {escalatedCount > 0 && <span className="ml-1 font-medium text-amber-700">{escalatedCount} need your attention.</span>}
          </p>
        </div>
      </div>

      <div className="flex gap-2 text-sm">
        {[
          { label: "All", value: undefined },
          { label: "Escalated", value: "escalated" },
          { label: "Active", value: "active" },
          { label: "Completed", value: "completed" },
        ].map((tab) => (
          <Link
            key={tab.label}
            href={tab.value ? `/appointments/workspace/ai-conversations?status=${tab.value}` : "/appointments/workspace/ai-conversations"}
            className={`rounded-full px-3 py-1.5 font-medium ${status === tab.value || (!status && !tab.value) ? "bg-zinc-900 text-white" : "text-zinc-500 hover:bg-zinc-100"}`}
          >
            {tab.label}
          </Link>
        ))}
      </div>

      {conversations.length === 0 ? (
        <p className="rounded-xl border border-zinc-200 bg-white p-6 text-center text-sm text-zinc-400">No conversations yet.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {conversations.map((c) => (
            <li key={c.id}>
              <Link
                href={`/appointments/workspace/ai-conversations/${c.id}`}
                className="flex items-center justify-between gap-4 rounded-xl border border-zinc-200 bg-white p-4 hover:border-zinc-300"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${STATUS_STYLES[c.status] ?? STATUS_STYLES.active}`}>
                      {c.status}
                    </span>
                    <span className="text-xs text-zinc-400">{formatDateTime(c.updatedAt)}</span>
                  </div>
                  <p className="mt-1 truncate text-sm text-zinc-700">{c.lastMessagePreview ?? "No messages yet."}</p>
                  {c.escalationReason && <p className="mt-0.5 truncate text-xs text-amber-700">Reason: {c.escalationReason}</p>}
                </div>
                <span className="shrink-0 text-xs text-zinc-400">{c.turnCount} turns</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
