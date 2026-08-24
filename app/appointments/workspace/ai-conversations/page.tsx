import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { resolveActiveBusinessOrRedirect } from "@/lib/appointments/context";
import { fetchAiConversations } from "@/lib/appointments/workspace/ai-conversations-queries";
import { Card, Badge, EmptyState } from "../../_components/ui";
import { SparkleIcon } from "../../_components/icons";

const STATUS_TONE: Record<string, "zinc" | "amber" | "emerald"> = {
  active: "zinc",
  escalated: "amber",
  completed: "emerald",
  abandoned: "zinc",
};

function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export default async function AiConversationsPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const business = await resolveActiveBusinessOrRedirect();
  const { status } = await searchParams;
  const supabase = await createClient();
  const [conversations, allConversations] = await Promise.all([
    fetchAiConversations(supabase, business.businessId, { status }),
    // Unfiltered, for the summary strip -- same read, no new capability, just not status-scoped.
    status ? fetchAiConversations(supabase, business.businessId, {}) : Promise.resolve(null),
  ]);
  const summarySource = allConversations ?? conversations;
  const escalatedCount = summarySource.filter((c) => c.status === "escalated").length;
  const completedCount = summarySource.filter((c) => c.status === "completed").length;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-violet-600 to-indigo-600 text-white">
          <SparkleIcon className="h-5 w-5" />
        </span>
        <div>
          <h1 className="text-lg font-semibold text-zinc-900">AI Conversations</h1>
          <p className="mt-0.5 text-sm text-zinc-500">
            Every conversation your AI receptionist has had with a patient — reviewable, never autonomous beyond what it&apos;s approved for.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <Card className="p-4">
          <p className="text-2xl font-semibold text-zinc-900">{summarySource.length}</p>
          <p className="mt-0.5 text-sm text-zinc-500">Total conversations</p>
        </Card>
        <Card className="p-4">
          <p className={`text-2xl font-semibold ${escalatedCount > 0 ? "text-amber-700" : "text-zinc-900"}`}>{escalatedCount}</p>
          <p className="mt-0.5 text-sm text-zinc-500">Need your attention</p>
        </Card>
        <Card className="p-4">
          <p className="text-2xl font-semibold text-zinc-900">{completedCount}</p>
          <p className="mt-0.5 text-sm text-zinc-500">Completed</p>
        </Card>
      </div>

      {escalatedCount > 0 && !status && (
        <Link
          href="/appointments/workspace/ai-conversations?status=escalated"
          className="flex items-center justify-between rounded-xl bg-amber-50 px-4 py-3 text-sm ring-1 ring-inset ring-amber-200 hover:bg-amber-100"
        >
          <span className="font-medium text-amber-900">
            {escalatedCount} conversation{escalatedCount === 1 ? "" : "s"} escalated to your team
          </span>
          <span className="font-medium text-amber-700">Review now &rarr;</span>
        </Link>
      )}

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
            className={`rounded-full px-3 py-1.5 font-medium transition-colors ${
              status === tab.value || (!status && !tab.value) ? "bg-violet-600 text-white" : "text-zinc-500 hover:bg-violet-50 hover:text-violet-700"
            }`}
          >
            {tab.label}
          </Link>
        ))}
      </div>

      {conversations.length === 0 ? (
        <EmptyState title="No conversations yet" description="Once a patient chats with Appointment AI on your booking page, it'll show up here." />
      ) : (
        <ul className="flex flex-col gap-2">
          {conversations.map((c) => (
            <li key={c.id}>
              <Link
                href={`/appointments/workspace/ai-conversations/${c.id}`}
                className="flex items-center justify-between gap-4 rounded-xl border border-zinc-200 bg-white p-4 transition-colors hover:border-zinc-300 hover:shadow-sm"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <Badge tone={STATUS_TONE[c.status] ?? "zinc"}>{c.status}</Badge>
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
