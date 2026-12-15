import { Activity, AlertTriangle, BedDouble, CalendarCheck, Clock } from "lucide-react";
import type { ScheduleKPIs, SimulationResult } from "../types";

interface KpiBarProps {
  kpis: ScheduleKPIs | null;
  icuCapacity: number | null;
  simulation: SimulationResult | null;
}

export function KpiBar({ kpis, icuCapacity, simulation }: KpiBarProps) {
  const cards = [
    {
      label: "OR Utilization",
      value: kpis ? `${kpis.or_utilization_pct.toFixed(1)}%` : "—",
      sub: kpis ? `Idle: ${kpis.total_idle_min}m across ORs` : "Awaiting optimization",
      icon: Activity,
      accent: "text-emerald-400",
      ring: "border-emerald-500/20",
    },
    {
      label: "Total Planned Overtime",
      value: kpis ? `${kpis.total_overtime_min}m` : "—",
      sub: kpis
        ? kpis.total_overtime_min > 0
          ? "Exceeds 17:30 standard close"
          : "Within standard OR hours"
        : "Standard close: 17:30",
      icon: Clock,
      accent: kpis && kpis.total_overtime_min > 60 ? "text-amber-400" : "text-sky-400",
      ring: "border-sky-500/20",
    },
    {
      label: "Scheduled vs. Waitlisted",
      value: kpis ? `${kpis.scheduled_count} / ${kpis.unscheduled_count}` : "—",
      sub: kpis
        ? `High-priority waitlisted: ${kpis.high_priority_unscheduled_count}`
        : "No scenario solved",
      icon: CalendarCheck,
      accent: "text-indigo-400",
      ring: "border-indigo-500/20",
    },
    {
      label: "Peak Post-Op ICU",
      value: kpis && icuCapacity ? `${kpis.peak_icu_usage} / ${icuCapacity}` : "—",
      sub: simulation
        ? `Bottleneck risk: ${simulation.icu_bottleneck_risk_pct.toFixed(1)}%`
        : "Downstream bed constraint",
      icon: BedDouble,
      accent:
        kpis && icuCapacity && kpis.peak_icu_usage >= icuCapacity
          ? "text-amber-400"
          : "text-cyan-400",
      ring: "border-cyan-500/20",
    },
    {
      label: "Monte Carlo Overtime Risk",
      value: simulation ? `${simulation.overtime_probability_pct.toFixed(1)}%` : "—",
      sub: simulation
        ? `E[OT]: ${simulation.expected_overtime_min.toFixed(0)}m | On-time: ${simulation.on_time_start_rate_pct.toFixed(1)}%`
        : "Run 500-iter stress test",
      icon: AlertTriangle,
      accent:
        simulation && simulation.overtime_probability_pct > 50
          ? "text-rose-400"
          : "text-emerald-400",
      ring: "border-rose-500/20",
    },
  ];

  return (
    <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
      {cards.map((card) => {
        const Icon = card.icon;
        return (
          <div
            key={card.label}
            className={`rounded-xl border ${card.ring} bg-slate-900/80 p-4 shadow-sm backdrop-blur`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium uppercase tracking-wider text-slate-400">
                {card.label}
              </span>
              <Icon className={`h-4 w-4 ${card.accent}`} />
            </div>
            <div className={`mt-2 font-mono text-2xl font-bold ${card.accent}`}>
              {card.value}
            </div>
            <div className="mt-1 truncate text-xs text-slate-400">{card.sub}</div>
          </div>
        );
      })}
    </section>
  );
}
