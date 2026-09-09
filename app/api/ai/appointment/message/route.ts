import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { handleConversationTurn } from "@/lib/appointments/ai-conversation/orchestrator";
import { getConversation, getRecentMessages } from "@/lib/appointments/ai-conversation/conversation-store";
import { lookupClinic } from "@/lib/appointments/ai-core";

export const dynamic = "force-dynamic";

/**
 * Public, unauthenticated -- an AI Receptionist conversation belongs to an
 * anonymous website visitor, the same trust boundary as
 * lib/appointments/actions/public-booking.ts. Uses the service-role admin
 * client throughout (no user session to scope to). Tenant scoping comes
 * from businessSlug -> lookupClinic -> businessId, resolved fresh on
 * every request, never trusted from client state.
 *
 * A conversationId is an opaque, unguessable uuid -- the same
 * authorization-by-possession pattern already reviewed for appointment
 * access tokens (T-009.1). Knowing it is what lets a browser resume its
 * own conversation after a refresh; nothing here lists conversations by
 * business to an anonymous caller.
 */

function statusForOrchestratorFailure(reason: string): number {
  if (reason === "clinic_not_found" || reason === "conversation_not_found") return 404;
  if (reason === "message_too_long") return 400;
  return 502;
}

/** Derived directly from this request's own headers, never the ambient next/headers() API -- explicit and reliable regardless of how deep in the call chain it's ultimately used (T-012.2/T-014.3 both found the ambient API's context-propagation less trustworthy than reading the real request object directly). */
function resolveOrigin(request: NextRequest): string {
  const host = request.headers.get("host") ?? "localhost:3000";
  const proto = request.headers.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

export async function POST(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_request", message: "Malformed JSON body" }, { status: 400 });
  }

  const { businessSlug, conversationId, message } = body as { businessSlug?: string; conversationId?: string; message?: string };
  if (typeof businessSlug !== "string" || businessSlug.length === 0 || typeof message !== "string" || message.length === 0) {
    return NextResponse.json({ error: "invalid_request", message: "businessSlug and message are required" }, { status: 400 });
  }

  const supabase = createAdminClient();
  const result = await handleConversationTurn(supabase, {
    businessSlug,
    conversationId: typeof conversationId === "string" && conversationId.length > 0 ? conversationId : undefined,
    message,
    origin: resolveOrigin(request),
  });

  if (!result.ok) {
    return NextResponse.json({ error: result.reason }, { status: statusForOrchestratorFailure(result.reason) });
  }

  return NextResponse.json({
    conversationId: result.conversationId,
    reply: result.reply,
    status: result.status,
    offeredSlots: result.offeredSlots,
    bookedAppointmentId: result.bookedAppointmentId,
  });
}

/** Resumes an existing conversation's transcript after a browser refresh -- read-only, no model call. */
export async function GET(request: NextRequest) {
  const businessSlug = request.nextUrl.searchParams.get("businessSlug");
  const conversationId = request.nextUrl.searchParams.get("conversationId");
  if (!businessSlug || !conversationId) {
    return NextResponse.json({ error: "invalid_request", message: "businessSlug and conversationId are required" }, { status: 400 });
  }

  const supabase = createAdminClient();
  const clinic = await lookupClinic(businessSlug);
  if (!clinic) return NextResponse.json({ error: "clinic_not_found" }, { status: 404 });

  const conversation = await getConversation(supabase, conversationId, clinic.businessId);
  if (!conversation) return NextResponse.json({ error: "conversation_not_found" }, { status: 404 });

  const messages = await getRecentMessages(supabase, conversationId, 50);
  const resourceNameById = new Map(clinic.resources.map((r) => [r.id, r.name]));
  return NextResponse.json({
    conversationId: conversation.id,
    status: conversation.status,
    messages,
    offeredSlots: conversation.lastOfferedSlots.map((s) => ({
      practitionerId: s.resourceId,
      practitionerName: resourceNameById.get(s.resourceId) ?? "Any practitioner",
      startsAt: s.startsAt,
      endsAt: s.endsAt,
    })),
    bookedAppointmentId: conversation.appointmentId,
  });
}
