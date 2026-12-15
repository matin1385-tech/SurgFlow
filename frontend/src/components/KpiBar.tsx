import { Glass, Progress } from "glisse";
import { Activity, AlertTriangle, BedDouble, CalendarCheck, Clock } from "lucide-react";
import type { ScheduleKPIs, SimulationResult } from "../types";
import { SectionHeading } from "./SectionHeading";

interface KpiBarProps {
  kpis: ScheduleKPIs | null;
  icuCapacity: number | null;
  simulation: SimulationResult | null;
}

export function KpiBar({ kpis, icuCapacity, simulation }: KpiBarProps) {
  const icuPct =
    kpis && icuCapacity ? Math.min(100, (kpis.peak_icu_usage / icuCapacity) * 100) : 0;

  const cards = [
    {
      label: "OR Utilization",
      value: kpis ? `${kpis.or_utilization_pct.toFixed(1)}%` : "—",
      sub: kpis ? `Idle: ${kpis.total_idle_min}m across ORs` : "Awaiting optimization",
      icon: Activity,
      accent: "text-emerald-400",
      progress: kpis ? kpis.or_utilization_pct : null,
    },
    {
      label: "Planned Overtime",
      value: kpis ? `${kpis.total_overtime_min}m` : "—",
      sub: kpis
        ? kpis.total_overtime_min > 0
          ? "Exceeds 17:30 standard close"
          : "Within standard OR hours"
        : "Standard close: 17:30",
      icon: Clock,
      accent: kpis && kpis.total_overtime_min > 60 ? "text-amber-400" : "text-sky-400",
      progress: null,
    },
    {
      label: "Scheduled / Waitlist",
      value: kpis ? `${kpis.scheduled_count} / ${kpis.unscheduled_count}` : "—",
      sub: kpis
        ? `High-priority waitlisted: ${kpis.high_priority_unscheduled_count}`
        : "No scenario solved",
      icon: CalendarCheck,
      accent: "text-indigo-400",
      progress: kpis
        ? (kpis.scheduled_count / Math.max(1, kpis.scheduled_count + kpis.unscheduled_count)) * 100
        : null,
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
      progress: kpis ? icuPct : null,
    },
    {
      label: "Monte Carlo OT Risk",
      value: simulation ? `${simulation.overtime_probability_pct.toFixed(1)}%` : "—",
      sub: simulation
        ? `E[OT]: ${simulation.expected_overtime_min.toFixed(0)}m · On-time: ${simulation.on_time_start_rate_pct.toFixed(1)}%`
        : "Run stochastic stress test",
      icon: AlertTriangle,
      accent:
        simulation && simulation.overtime_probability_pct > 50
          ? "text-rose-400"
          : "text-emerald-400",
      progress: simulation ? simulation.overtime_probability_pct : null,
    },
  ];

  return (
    <section className="space-y-3">
      <SectionHeading
        size="sm"
        title="Clinical Performance KPIs"
        guideItems={[
          "OR Utilization: percentage of standard operating hours (07:30–17:30) actively filled with surgeries.",
          "Planned Overtime: total minutes extending beyond standard close across all operating rooms.",
          "Scheduled / Waitlist: cases fit into today's plan versus cases deferred to waitlist (prioritizing P4/P5).",
          "Peak Post-Op ICU & Monte Carlo OT Risk: downstream bed occupancy and stochastic overrun probability.",
        ]}
      />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <Glass
              key={card.label}
              variant="regular"
              className="hover-lift"
              style={{ borderRadius: 20, padding: 16 }}
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  {card.label}
                </span>
                <Icon className={`h-4 w-4 ${card.accent}`} />
              </div>
              <div className={`mt-1.5 font-mono text-2xl font-bold ${card.accent}`}>
                {card.value}
              </div>
              <div className="mt-1 truncate text-xs text-slate-400">{card.sub}</div>
              {card.progress !== null && (
                <div className="mt-2.5">
                  <Progress aria-label={card.label} value={card.progress} max={100} />
                </div>
              )}
            </Glass>
          );
        })}
      </div>
    </section>
  );
}
