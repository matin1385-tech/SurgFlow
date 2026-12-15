import { BarChart3 } from "lucide-react";
import type { SimulationResult } from "../types";

interface RiskAnalyticsPanelProps {
  simulation: SimulationResult | null;
}

export function RiskAnalyticsPanel({ simulation }: RiskAnalyticsPanelProps) {
  if (!simulation) {
    return null;
  }

  const maxBinCount = Math.max(
    1,
    ...simulation.overtime_histogram.map((b) => b.count)
  );

  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/80 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
        <div className="flex items-center gap-2">
          <BarChart3 className="h-4 w-4 text-violet-400" />
          <h3 className="text-sm font-semibold text-slate-100">
            Monte Carlo Stochastic Risk Report ({simulation.iterations} Log-Normal Iterations)
          </h3>
        </div>
        <div className="flex flex-wrap gap-3 font-mono text-xs text-slate-300">
          <span>P50 OT: {simulation.p50_overtime_min.toFixed(0)}m</span>
          <span className="text-amber-300">
            P95 OT: {simulation.p95_overtime_min.toFixed(0)}m
          </span>
          <span className="text-emerald-300">
            On-Time Start: {simulation.on_time_start_rate_pct.toFixed(1)}%
          </span>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Overtime Distribution Histogram */}
        <div>
          <div className="mb-2 text-xs font-medium text-slate-400">
            Total Daily Overtime Distribution (minutes)
          </div>
          <div className="flex h-36 items-end gap-1.5 rounded-lg border border-slate-800 bg-slate-950/60 p-3">
            {simulation.overtime_histogram.map((bin, idx) => {
              const heightPct = (bin.count / maxBinCount) * 100;
              return (
                <div
                  key={idx}
                  className="flex flex-1 flex-col items-center justify-end gap-1"
                  title={`${bin.bin_start_min.toFixed(0)}–${bin.bin_end_min.toFixed(0)}m: ${bin.count} runs`}
                >
                  <span className="font-mono text-[9px] text-slate-400">
                    {bin.count > 0 ? bin.count : ""}
                  </span>
                  <div
                    style={{ height: `${Math.max(heightPct, 3)}%` }}
                    className="w-full rounded-t bg-violet-500/80 transition-all hover:bg-violet-400"
                  />
                  <span className="font-mono text-[9px] text-slate-500">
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
          <div className="overflow-hidden rounded-lg border border-slate-800">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950/80 text-[11px] uppercase text-slate-400">
                <tr>
                  <th className="px-3 py-2">Room</th>
                  <th className="px-3 py-2">OT Prob</th>
                  <th className="px-3 py-2">Expected OT</th>
                  <th className="px-3 py-2">P95 OT</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 font-mono">
                {simulation.per_or_metrics.map((m) => (
                  <tr key={m.or_id} className="hover:bg-slate-800/40">
                    <td className="px-3 py-1.5 font-semibold text-slate-200">{m.or_id}</td>
                    <td
                      className={`px-3 py-1.5 ${
                        m.overtime_probability_pct > 50 ? "text-rose-400" : "text-emerald-400"
                      }`}
                    >
                      {m.overtime_probability_pct.toFixed(1)}%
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
    </section>
  );
}
