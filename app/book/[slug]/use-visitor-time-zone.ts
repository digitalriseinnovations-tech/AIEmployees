"use client";

import { useSyncExternalStore } from "react";

// No actual external event ever fires (a visitor's own system timezone
// isn't something we need to react to changing mid-session) -- this
// subscribe function only exists to satisfy useSyncExternalStore's
// contract, and never calls its listener.
function subscribe(): () => void {
  return () => {};
}

function getClientSnapshot(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

function getServerSnapshot(): string | null {
  return null;
}

/**
 * Detects the visitor's own browser timezone. Returns `null` during SSR
 * and on the very first client render (so server and client markup match
 * on hydration), then the real value afterward.
 *
 * Deliberately uses useSyncExternalStore rather than
 * useState+useEffect+setState -- this is precisely the case that hook
 * exists for (an external, environment-dependent value that must not
 * cause a server/client hydration mismatch), and avoids the
 * "don't setState synchronously inside an effect" pitfall entirely rather
 * than working around it. Same detection call already used once, at
 * signup, in app/onboarding/create-business/create-business-form.tsx --
 * this does not introduce a new mechanism, only a shared, hydration-safe
 * copy of it for a display-only, non-destructive use.
 */
export function useVisitorTimeZone(): string | null {
  return useSyncExternalStore(subscribe, getClientSnapshot, getServerSnapshot);
}
