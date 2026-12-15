import { Glass, Progress } from "glisse";
import { BarChart3 } from "lucide-react";
import type { SimulationResult } from "../types";
import { SectionHeading } from "./SectionHeading";

interface RiskAnalyticsPanelProps {
  simulation: SimulationResult | null;
}

export function RiskAnalyticsPanel({ simulation }: RiskAnalyticsPanelProps) {
  if (!simulation) {
    return (
      <Glass variant="regular" style={{ borderRadius: 24, padding: 36 }}>
        <div className="text-center text-sm text-slate-400">
          Run a Monte Carlo Stress Test from the control panel to inspect log-normal overtime distributions, ICU bottleneck probability, and per-OR risk exposure.
        </div>
      </Glass>
    );
  }

  const maxBinCount = Math.max(
    1,
    ...simulation.overtime_histogram.map((b) => b.count)
  );

  return (
    <Glass variant="regular" style={{ borderRadius: 24, padding: 20 }}>
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-white/10 pb-3">
        <SectionHeading
          title={`Monte Carlo Stochastic Risk Report (${simulation.iterations} Iterations)`}
          icon={<BarChart3 className="h-4 w-4 text-violet-400" />}
          guideItems={[
            "Each iteration draws realistic random surgery durations from each case's Log-Normal(μ, σ) distribution.",
            "P50 / P95 OT show median and worst-case (95th percentile) daily overtime minutes across all ORs.",
            "To reduce overtime risk, switch the solver to P80 Buffered Mode and re-run Monte Carlo to compare.",
          ]}
        />
        <div className="flex flex-wrap gap-3 font-mono text-xs text-slate-300">
          <span>P50 OT: {simulation.p50_overtime_min.toFixed(0)}m</span>
          <span className="text-amber-300">
            P95 OT: {simulation.p95_overtime_min.toFixed(0)}m
          </span>
          <span className="text-emerald-300">
            On-Time Start: {simulation.on_time_start_rate_pct.toFixed(1)}%
          </span>
          <span className="text-cyan-300">
            ICU Risk: {simulation.icu_bottleneck_risk_pct.toFixed(1)}%
          </span>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Overtime Distribution Histogram */}
        <div>
          <div className="mb-2 text-xs font-medium text-slate-400">
            Total Daily Overtime Distribution (minutes)
          </div>
          <div className="flex h-44 items-end gap-1.5 rounded-xl border border-white/10 bg-slate-950/50 p-3">
            {simulation.overtime_histogram.map((bin, idx) => {
              const heightPct = (bin.count / maxBinCount) * 100;
              return (
                <div
                  key={idx}
                  className="flex flex-1 flex-col items-center justify-end gap-1"
                  title={`${bin.bin_start_min.toFixed(0)}–${bin.bin_end_min.toFixed(0)}m: ${bin.count} runs`}
                >
                  <span className="font-mono text-[9px] text-slate-300">
                    {bin.count > 0 ? bin.count : ""}
                  </span>
                  <div
                    style={{ height: `${Math.max(heightPct, 3)}%` }}
                    className="w-full rounded-t-md bg-gradient-to-t from-violet-600/80 to-sky-400/80 transition-all hover:brightness-125"
                  />
                  <span className="font-mono text-[9px] text-slate-400">
                    {bin.bin_start_min.toFixed(0)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Per-OR Risk Table */}
        <div>
          <div className="mb-2 text-xs font-medium text-slate-400">
            Per-Operating Room Overtime Exposure
          </div>
          <div className="max-h-44 overflow-y-auto rounded-xl border border-white/10">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-slate-950/90 text-[11px] uppercase text-slate-400">
                <tr>
                  <th className="px-3 py-2">Room</th>
                  <th className="px-3 py-2">OT Risk</th>
                  <th className="px-3 py-2">Expected</th>
                  <th className="px-3 py-2">P95</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10 font-mono">
                {simulation.per_or_metrics.map((m) => (
                  <tr key={m.or_id} className="hover:bg-white/5">
                    <td className="px-3 py-1.5 font-semibold">{m.or_id}</td>
                    <td className="px-3 py-1.5">
                      <div className="flex items-center gap-2">
                        <span
                          className={
                            m.overtime_probability_pct > 50
                              ? "text-rose-400"
                              : "text-emerald-400"
                          }
                        >
                          {m.overtime_probability_pct.toFixed(0)}%
                        </span>
                        <div className="w-16">
                          <Progress
                            aria-label={`${m.or_id} overtime probability`}
                            value={m.overtime_probability_pct}
                            max={100}
                          />
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-1.5 text-slate-300">
                      {m.expected_overtime_min.toFixed(1)}m
                    </td>
                    <td className="px-3 py-1.5 text-amber-300">
                      {m.p95_overtime_min.toFixed(1)}m
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </Glass>
  );
}
