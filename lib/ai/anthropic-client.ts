import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { getAnthropicEnv } from "@/lib/env";

/**
 * Single provider, official SDK, no abstraction layer -- per the approved
 * T-011 sprint review: Claude via @anthropic-ai/sdk directly, not the
 * Vercel AI SDK (a multi-provider abstraction this project has no
 * identified need for, matching docs/appointment-ai/12-VENDOR-DECISIONS.md's
 * existing rejection of OpenRouter for the same reason) and not a raw
 * fetch client (unlike Resend's single-endpoint email send, tool-calling's
 * multi-block request/response shape is worth a maintained official SDK).
 */

let cachedClient: Anthropic | null = null;

export function getAnthropicClient(): Anthropic {
  if (cachedClient) return cachedClient;
  const env = getAnthropicEnv();
  cachedClient = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
  return cachedClient;
}

/**
 * Haiku, not Sonnet -- this employee's task (classify into 10 known
 * intents, pick from an 8-tool allow-list, phrase a short reply from a
 * tool's real result) is narrow and structured, not open-ended reasoning,
 * per the sprint review's cost/latency reasoning. Revisit only if live
 * verification shows Haiku's tool-selection accuracy is insufficient.
 */
export const APPOINTMENT_AI_MODEL = "claude-haiku-4-5-20251001";
