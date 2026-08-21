"use client";

import { useEffect, useRef, useState } from "react";

type Message = { role: "user" | "assistant"; content: string };
type OfferedSlot = { practitionerId: string; practitionerName: string; startsAt: string; endsAt: string };
type ConversationStatus = "active" | "escalated" | "completed" | "abandoned";

const SESSION_KEY_PREFIX = "appointment-ai-conversation:";

// Explicit clinic timeZone -- without it this falls back to the browser's
// own system timezone, which silently produces a wrong-looking time for
// any patient whose device timezone differs from the clinic's (found live
// during T-011 verification -- an 8am-6pm business-hours slot rendered as
// "1:30 AM" on a differently-zoned machine). Same fix applied to the
// structured booking flow's own formatTime/formatFullDate.
function formatSlot(iso: string, timeZone: string) {
  return new Date(iso).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone });
}

const BUBBLE_ASSISTANT = "max-w-[85%] rounded-2xl rounded-tl-sm bg-zinc-100 px-4 py-2.5 text-[15px] text-zinc-800";
const BUBBLE_USER = "max-w-[85%] self-end rounded-2xl rounded-tr-sm bg-zinc-900 px-4 py-2.5 text-[15px] text-white";
const SLOT_BUTTON =
  "rounded-full border border-zinc-200 px-3.5 py-2 text-sm font-medium text-zinc-700 transition-colors hover:border-zinc-900 hover:text-zinc-900";

export function AssistantChat({ businessSlug, businessName, timezone }: { businessSlug: string; businessName: string; timezone: string }) {
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [offeredSlots, setOfferedSlots] = useState<OfferedSlot[]>([]);
  const [bookedAppointmentId, setBookedAppointmentId] = useState<string | null>(null);
  const [status, setStatus] = useState<ConversationStatus>("active");
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const sessionKey = `${SESSION_KEY_PREFIX}${businessSlug}`;

  // Resume after a browser refresh: an opaque conversationId in
  // sessionStorage is the whole authorization -- same pattern already
  // reviewed for appointment access tokens (T-009.1).
  useEffect(() => {
    const existingId = sessionStorage.getItem(sessionKey);
    if (!existingId) return;
    (async () => {
      const response = await fetch(`/api/ai/appointment/message?businessSlug=${encodeURIComponent(businessSlug)}&conversationId=${encodeURIComponent(existingId)}`);
      if (!response.ok) {
        sessionStorage.removeItem(sessionKey);
        return;
      }
      const data = await response.json();
      setConversationId(data.conversationId);
      setMessages(data.messages);
      setOfferedSlots(data.offeredSlots ?? []);
      setBookedAppointmentId(data.bookedAppointmentId ?? null);
      setStatus(data.status);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once on mount
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  async function sendMessage(text: string) {
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    setError(null);
    setSending(true);
    setMessages((prev) => [...prev, { role: "user", content: trimmed }]);
    setInput("");

    try {
      const response = await fetch("/api/ai/appointment/message", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ businessSlug, conversationId: conversationId ?? undefined, message: trimmed }),
      });
      if (!response.ok) {
        setError("Something went wrong. Please try again in a moment.");
        setSending(false);
        return;
      }
      const data = await response.json();
      setConversationId(data.conversationId);
      sessionStorage.setItem(sessionKey, data.conversationId);
      setMessages((prev) => [...prev, { role: "assistant", content: data.reply }]);
      setOfferedSlots(data.offeredSlots ?? []);
      setBookedAppointmentId(data.bookedAppointmentId ?? null);
      setStatus(data.status);
    } catch {
      setError("Something went wrong. Please try again in a moment.");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-xl flex-1 flex-col px-5">
      <div className="flex flex-1 flex-col gap-3 overflow-y-auto py-6">
        {messages.length === 0 && (
          <div className={BUBBLE_ASSISTANT}>
            Hi, I&apos;m {businessName}&apos;s Appointment AI. I can help you book, reschedule, cancel, or check an appointment -- just tell me what you need.
          </div>
        )}
        {messages.map((message, index) => (
          <div key={index} className={message.role === "assistant" ? BUBBLE_ASSISTANT : BUBBLE_USER}>
            {message.content}
          </div>
        ))}

        {offeredSlots.length > 0 && status === "active" && (
          <div className="flex flex-wrap gap-2 pl-1">
            {offeredSlots.map((slot) => (
              <button
                key={`${slot.practitionerId}-${slot.startsAt}`}
                type="button"
                className={SLOT_BUTTON}
                disabled={sending}
                onClick={() => sendMessage(`I'll take ${formatSlot(slot.startsAt, timezone)} with ${slot.practitionerName}.`)}
              >
                {formatSlot(slot.startsAt, timezone)} &middot; {slot.practitionerName}
              </button>
            ))}
          </div>
        )}

        {bookedAppointmentId && status === "completed" && (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            <p className="font-medium">Appointment confirmed</p>
            <p className="mt-0.5 text-emerald-700">Check your email for the confirmation and a link to manage your booking.</p>
          </div>
        )}

        {status === "escalated" && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">A member of our team will follow up with you directly.</div>
        )}

        {error && <p className="text-sm text-red-600">{error}</p>}
        {sending && <div className={BUBBLE_ASSISTANT}>&hellip;</div>}
        <div ref={bottomRef} />
      </div>

      <form
        className="sticky bottom-0 flex items-center gap-2 border-t border-zinc-100 bg-white py-4"
        onSubmit={(e) => {
          e.preventDefault();
          sendMessage(input);
        }}
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Tell me what you need..."
          maxLength={2000}
          disabled={sending}
          className="flex-1 rounded-full border border-zinc-200 px-4 py-3 text-[15px] focus:border-zinc-900 focus:outline-none disabled:opacity-60"
        />
        <button
          type="submit"
          disabled={sending || input.trim().length === 0}
          className="rounded-full bg-zinc-900 px-5 py-3 text-sm font-medium text-white transition-colors hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Send
        </button>
      </form>
    </div>
  );
}
