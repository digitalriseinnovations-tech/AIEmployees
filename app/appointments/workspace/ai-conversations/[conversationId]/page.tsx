import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { resolveActiveBusinessOrRedirect } from "@/lib/appointments/context";
import { fetchAiConversationTranscript } from "@/lib/appointments/workspace/ai-conversations-queries";

function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export default async function AiConversationTranscriptPage({ params }: { params: Promise<{ conversationId: string }> }) {
  const business = await resolveActiveBusinessOrRedirect();
  const { conversationId } = await params;
  const supabase = await createClient();

  const transcript = await fetchAiConversationTranscript(supabase, business.businessId, conversationId);
  if (!transcript) notFound();

  return (
    <div className="flex flex-col gap-5">
      <div>
        <Link href="/appointments/workspace/ai-conversations" className="text-sm text-zinc-500 hover:text-zinc-800">
          &larr; Back to AI conversations
        </Link>
        <div className="mt-1 flex items-center gap-2">
          <h1 className="text-lg font-semibold text-zinc-900">Conversation transcript</h1>
          <span className="inline-flex items-center rounded-full bg-zinc-100 px-2.5 py-0.5 text-xs font-medium text-zinc-600">{transcript.status}</span>
        </div>
        <p className="mt-0.5 text-sm text-zinc-500">Started {formatDateTime(transcript.createdAt)}</p>
        {transcript.escalationReason && (
          <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 ring-1 ring-inset ring-amber-200">
            Escalated: {transcript.escalationReason}
          </p>
        )}
        {transcript.appointmentId && (
          <p className="mt-2 text-sm text-zinc-600">
            Resulting appointment:{" "}
            <Link href={`/appointments/workspace/appointments?appointment=${transcript.appointmentId}`} className="underline">
              view appointment
            </Link>
          </p>
        )}
      </div>

      <div className="flex flex-col gap-3 rounded-xl border border-zinc-200 bg-white p-5">
        {transcript.messages.length === 0 && <p className="text-sm text-zinc-400">No messages.</p>}
        {transcript.messages.map((message) => (
          <div key={message.id} className={message.role === "assistant" ? "max-w-[85%] rounded-2xl rounded-tl-sm bg-violet-50 px-4 py-2.5 text-sm text-violet-950" : "max-w-[85%] self-end rounded-2xl rounded-tr-sm bg-zinc-900 px-4 py-2.5 text-sm text-white"}>
            {message.content}
          </div>
        ))}
      </div>
    </div>
  );
}
