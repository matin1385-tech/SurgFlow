import { useMemo } from "react";
import { Glass, Progress } from "glisse";
import { Stethoscope, Users, Wrench } from "lucide-react";
import type { Scenario, ScheduledCase } from "../types";

interface ResourceAnalyticsPanelProps {
  scenario: Scenario | null;
  scheduledCases: ScheduledCase[];
}

export function ResourceAnalyticsPanel({
  scenario,
  scheduledCases,
}: ResourceAnalyticsPanelProps) {
  const scheduledSet = useMemo(
    () => new Set(scheduledCases.map((sc) => sc.case_id)),
    [scheduledCases]
  );

  const waitlistedCases = useMemo(() => {
    if (!scenario) return [];
    return scenario.cases
      .filter((c) => !scheduledSet.has(c.id))
      .sort((a, b) => b.priority - a.priority || a.estimated_duration_min - b.estimated_duration_min);
  }, [scenario, scheduledSet]);

  const surgeonLoads = useMemo(() => {
    if (!scenario) return [];
    const minutesBySurgeon = new Map<string, number>();
    const countBySurgeon = new Map<string, number>();
    for (const sc of scheduledCases) {
      minutesBySurgeon.set(sc.surgeon_id, (minutesBySurgeon.get(sc.surgeon_id) ?? 0) + sc.duration_min);
      countBySurgeon.set(sc.surgeon_id, (countBySurgeon.get(sc.surgeon_id) ?? 0) + 1);
    }
    return scenario.resources.surgeons
      .map((s) => {
        const mins = minutesBySurgeon.get(s.id) ?? 0;
        const pct = Math.min(100, (mins / s.max_daily_minutes) * 100);
        return { ...s, mins, cases: countBySurgeon.get(s.id) ?? 0, pct };
      })
      .sort((a, b) => b.pct - a.pct);
  }, [scenario, scheduledCases]);

  const anesthLoads = useMemo(() => {
    if (!scenario) return [];
    const minutesByAnesth = new Map<string, number>();
    for (const sc of scheduledCases) {
      minutesByAnesth.set(
        sc.anesthesiologist_id,
        (minutesByAnesth.get(sc.anesthesiologist_id) ?? 0) + sc.duration_min
      );
    }
    return scenario.resources.anesthesiologists.map((a) => {
      const mins = minutesByAnesth.get(a.id) ?? 0;
      return { ...a, mins, pct: Math.min(100, (mins / a.max_daily_minutes) * 100) };
    });
  }, [scenario, scheduledCases]);

  if (!scenario) {
    return (
      <Glass variant="regular" style={{ borderRadius: 24, padding: 32 }}>
        <p className="text-center text-sm text-slate-400">
          Generate and optimize a scenario to inspect surgeon workload, equipment pools, and waitlist triage.
        </p>
      </Glass>
    );
  }

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Surgeon Workload */}
        <Glass variant="regular" style={{ borderRadius: 24, padding: 20 }}>
          <div className="mb-3 flex items-center gap-2 text-sm font-semibold">
            <Stethoscope className="h-4 w-4 text-sky-400" />
            Surgeon Daily Capacity Utilization (Top 12)
          </div>
          <div className="space-y-2.5">
            {surgeonLoads.slice(0, 12).map((s) => (
              <div key={s.id} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium">
                    {s.name}{" "}
                    <span className="font-mono text-[10px] text-slate-400">({s.specialty})</span>
                  </span>
                  <span className="font-mono text-[11px] text-slate-300">
                    {s.cases} cases · {s.mins}/{s.max_daily_minutes}m ({s.pct.toFixed(0)}%)
                  </span>
                </div>
                <Progress aria-label={`${s.name} workload`} value={s.pct} max={100} />
              </div>
            ))}
          </div>
        </Glass>

        {/* Anesthesiologists + Equipment Pools */}
        <div className="space-y-5">
          <Glass variant="regular" style={{ borderRadius: 24, padding: 20 }}>
            <div className="mb-3 flex items-center gap-2 text-sm font-semibold">
              <Users className="h-4 w-4 text-emerald-400" />
              Anesthesiology Team Load
            </div>
            <div className="space-y-2.5">
              {anesthLoads.map((a) => (
                <div key={a.id} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="font-medium">{a.name}</span>
                    <span className="font-mono text-[11px] text-slate-300">
                      {a.mins}/{a.max_daily_minutes}m ({a.pct.toFixed(0)}%)
                    </span>
                  </div>
                  <Progress aria-label={`${a.name} load`} value={a.pct} max={100} />
                </div>
              ))}
            </div>
          </Glass>

          <Glass variant="regular" style={{ borderRadius: 24, padding: 20 }}>
            <div className="mb-3 flex items-center gap-2 text-sm font-semibold">
              <Wrench className="h-4 w-4 text-amber-400" />
              Shared Critical Equipment &amp; Post-Op ICU Pools
            </div>
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              {scenario.resources.equipment_pools.map((pool) => (
                <div
                  key={pool.equipment_type}
                  className="rounded-xl border border-white/10 bg-white/5 p-3"
                >
                  <div className="text-[11px] text-slate-400">{pool.equipment_type}</div>
                  <div className="mt-1 font-mono text-lg font-bold text-amber-300">
                    {pool.total_units} units
                  </div>
                </div>
              ))}
              <div className="rounded-xl border border-white/10 bg-white/5 p-3">
                <div className="text-[11px] text-slate-400">POST-OP ICU BEDS</div>
                <div className="mt-1 font-mono text-lg font-bold text-cyan-300">
                  {scenario.resources.icu_bed_capacity} beds
                </div>
              </div>
            </div>
          </Glass>
        </div>
      </div>

      {/* Waitlisted Cases Table */}
      <Glass variant="regular" style={{ borderRadius: 24, padding: 20 }}>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold">
            Waitlisted Surgical Backlog ({waitlistedCases.length} unscheduled)
          </h3>
          <span className="font-mono text-xs text-slate-400">
            Sorted by clinical acuity (Priority 5 → 1)
          </span>
        </div>

        {waitlistedCases.length === 0 ? (
          <p className="text-xs text-emerald-400">All surgical cases in this scenario are scheduled!</p>
        ) : (
          <div className="max-h-72 overflow-y-auto rounded-xl border border-white/10">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-slate-950/90 text-[11px] uppercase text-slate-400">
                <tr>
                  <th className="px-3 py-2">Case</th>
                  <th className="px-3 py-2">Priority</th>
                  <th className="px-3 py-2">Procedure</th>
                  <th className="px-3 py-2">Specialty</th>
                  <th className="px-3 py-2">Est. Duration</th>
                  <th className="px-3 py-2">ICU</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {waitlistedCases.slice(0, 60).map((c) => (
                  <tr key={c.id} className="hover:bg-white/5">
                    <td className="px-3 py-1.5 font-mono font-semibold">{c.id}</td>
                    <td className="px-3 py-1.5">
                      <span
                        className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ${
                          c.priority >= 4
                            ? "bg-rose-500/20 text-rose-300"
                            : c.priority === 3
                              ? "bg-amber-500/20 text-amber-300"
                              : "bg-slate-700/60 text-slate-300"
                        }`}
                      >
                        P{c.priority}
                      </span>
                    </td>
                    <td className="px-3 py-1.5">{c.procedure_name}</td>
                    <td className="px-3 py-1.5 font-mono text-[11px] text-slate-300">{c.specialty}</td>
                    <td className="px-3 py-1.5 font-mono">{c.estimated_duration_min}m</td>
                    <td className="px-3 py-1.5 font-mono text-cyan-300">
                      {c.requires_icu ? "Yes" : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Glass>
    </div>
  );
}
