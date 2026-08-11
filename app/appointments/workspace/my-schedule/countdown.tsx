"use client";

import { useEffect, useState } from "react";

function formatCountdown(ms: number): string {
  if (ms <= 0) return "Starting now";
  const totalMinutes = Math.floor(ms / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `in ${minutes} min`;
  if (hours < 24) return `in ${hours}h ${minutes}m`;
  return `in ${Math.floor(hours / 24)}d ${hours % 24}h`;
}

/** A real, ticking countdown to a real appointment start time -- recomputed client-side every 30s, never a static/fake value. */
export function Countdown({ targetIso }: { targetIso: string }) {
  const [label, setLabel] = useState(() => formatCountdown(new Date(targetIso).getTime() - Date.now()));

  useEffect(() => {
    const id = setInterval(() => {
      setLabel(formatCountdown(new Date(targetIso).getTime() - Date.now()));
    }, 30_000);
    return () => clearInterval(id);
  }, [targetIso]);

  return <span>{label}</span>;
}
