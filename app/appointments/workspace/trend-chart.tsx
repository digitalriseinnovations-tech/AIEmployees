import type { TrendPoint } from "@/lib/appointments/workspace/dashboard";

const WIDTH = 720;
const HEIGHT = 160;
const PADDING = 24;

export function TrendChart({ trend }: { trend: TrendPoint[] }) {
  if (trend.length === 0) {
    return (
      <div className="flex h-40 items-center justify-center text-sm text-zinc-400">No appointment activity in this period.</div>
    );
  }

  const max = Math.max(...trend.map((p) => p.total), 1);
  const innerWidth = WIDTH - PADDING * 2;
  const innerHeight = HEIGHT - PADDING * 2;
  const step = trend.length > 1 ? innerWidth / (trend.length - 1) : 0;

  const points = (key: "total" | "completed" | "cancelled") =>
    trend
      .map((p, i) => {
        const x = PADDING + i * step;
        const y = PADDING + innerHeight - (p[key] / max) * innerHeight;
        return `${x},${y}`;
      })
      .join(" ");

  return (
    <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="h-40 w-full" role="img" aria-label="Appointment trend">
      <polyline points={points("total")} fill="none" stroke="#18181b" strokeWidth="2" />
      <polyline points={points("completed")} fill="none" stroke="#10b981" strokeWidth="1.5" />
      <polyline points={points("cancelled")} fill="none" stroke="#f43f5e" strokeWidth="1.5" strokeDasharray="4 3" />
      {trend.map((p, i) => (
        <circle key={p.date} cx={PADDING + i * step} cy={PADDING + innerHeight - (p.total / max) * innerHeight} r="2.5" fill="#18181b" />
      ))}
    </svg>
  );
}
