import { useState } from "react";
import {
  Activity,
  Cpu,
  Flame,
  Loader2,
  Play,
  RefreshCw,
  Siren,
  Timer,
} from "lucide-react";
import {
  formatMinutes,
  type RescheduleResult,
  type ScheduledCase,
  type Specialty,
  type TrackedJob,
} from "../types";

interface DisruptionPanelProps {
  hasScenario: boolean;
  scheduledCases: ScheduledCase[];
  selectedCaseId: string | null;
  bufferedMode: boolean;
  onToggleBufferedMode: (value: boolean) => void;
  onGenerateScenario: () => void;
  onRunOptimize: () => void;
  onInjectEmergency: (arrivalMin: number, specialty: Specialty) => void;
  onSimulateOverrun: (caseId: string, overrunMin: number) => void;
  onRunMonteCarlo: () => void;
  jobs: TrackedJob[];
  lastReschedule: RescheduleResult | null;
  busyAction: boolean;
}

const STATUS_BADGE: Record<TrackedJob["status"], string> = {
  QUEUED: "bg-amber-500/20 text-amber-300 border-amber-500/40",
  PROCESSING: "bg-sky-500/20 text-sky-300 border-sky-500/40",
  COMPLETED: "bg-emerald-500/20 text-emerald-300 border-emerald-500/40",
  FAILED: "bg-rose-500/20 text-rose-300 border-rose-500/40",
};

export function DisruptionPanel({
  hasScenario,
  scheduledCases,
  selectedCaseId,
  bufferedMode,
  onToggleBufferedMode,
  onGenerateScenario,
  onRunOptimize,
  onInjectEmergency,
  onSimulateOverrun,
  onRunMonteCarlo,
  jobs,
  lastReschedule,
  busyAction,
}: DisruptionPanelProps) {
  const [emergSpecialty, setEmergSpecialty] = useState<Specialty>("GENERAL");
  const [emergTimeMin, setEmergTimeMin] = useState<number>(600); // 10:00
  const [overrunMinutes, setOverrunMinutes] = useState<number>(45);
  const [overrunCaseId, setOverrunCaseId] = useState<string>("");

  const effectiveOverrunCase =
    overrunCaseId || selectedCaseId || scheduledCases[0]?.case_id || "";

  return (
    <aside className="flex flex-col gap-4">
      {/* 1. Scenario & Optimization Controls */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-4">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
          <Cpu className="h-4 w-4 text-sky-400" />
          Solver Orchestration
        </div>

        <div className="mt-3 space-y-2.5">
          <button
            type="button"
            disabled={busyAction}
            onClick={onGenerateScenario}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-100 transition hover:bg-slate-700 disabled:opacity-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Generate Hospital Scenario (6 ORs / 65 Cases)
          </button>

          <label className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2 text-xs text-slate-300">
            <span>P80 Buffered Duration Mode</span>
            <input
              type="checkbox"
              checked={bufferedMode}
              onChange={(e) => onToggleBufferedMode(e.target.checked)}
              className="h-4 w-4 accent-sky-500"
            />
          </label>

          <button
            type="button"
            disabled={!hasScenario || busyAction}
            onClick={onRunOptimize}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-sky-600 px-3 py-2 text-xs font-semibold text-white shadow transition hover:bg-sky-500 disabled:opacity-40"
          >
            <Play className="h-3.5 w-3.5" />
            Run CP-SAT Optimization
          </button>
        </div>
      </div>

      {/* 2. Disruption Injection & Monte Carlo Stress-Test */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-4">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
          <Flame className="h-4 w-4 text-rose-400" />
          Disruption &amp; Stress-Test Controls
        </div>

        {/* Emergency Injection */}
        <div className="mt-3 rounded-lg border border-rose-500/20 bg-rose-950/20 p-3">
          <div className="text-xs font-semibold text-rose-300">
            Priority-5 Emergency Arrival
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <select
              value={emergSpecialty}
              onChange={(e) => setEmergSpecialty(e.target.value as Specialty)}
              className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200"
            >
              <option value="GENERAL">GENERAL</option>
              <option value="CARDIAC">CARDIAC</option>
              <option value="ORTHOPEDIC">ORTHOPEDIC</option>
              <option value="NEURO">NEURO</option>
            </select>
            <select
              value={emergTimeMin}
              onChange={(e) => setEmergTimeMin(Number(e.target.value))}
              className="rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs text-slate-200"
            >
              {[540, 600, 660, 720, 780, 840].map((t) => (
                <option key={t} value={t}>
                  Arrive {formatMinutes(t)}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            disabled={!scheduledCases.length || busyAction}
            onClick={() => onInjectEmergency(emergTimeMin, emergSpecialty)}
            className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-rose-500 disabled:opacity-40"
          >
            <Siren className="h-3.5 w-3.5" />
            Inject Emergency Case
          </button>
        </div>

        {/* Surgery Overrun */}
        <div className="mt-3 rounded-lg border border-amber-500/20 bg-amber-950/20 p-3">
          <div className="text-xs font-semibold text-amber-300">
            Active Surgery Overrun
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <select
              value={effectiveOverrunCase}
              onChange={(e) => setOverrunCaseId(e.target.value)}
              disabled={!scheduledCases.length}
              className="rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs text-slate-200"
            >
              {scheduledCases.slice(0, 20).map((sc) => (
                <option key={sc.case_id} value={sc.case_id}>
                  {sc.case_id} ({sc.or_id})
                </option>
              ))}
            </select>
            <select
              value={overrunMinutes}
              onChange={(e) => setOverrunMinutes(Number(e.target.value))}
              className="rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs text-slate-200"
            >
              {[30, 45, 60, 90].map((m) => (
                <option key={m} value={m}>
                  +{m} min
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            disabled={!effectiveOverrunCase || busyAction}
            onClick={() => onSimulateOverrun(effectiveOverrunCase, overrunMinutes)}
            className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-amber-500 disabled:opacity-40"
          >
            <Timer className="h-3.5 w-3.5" />
            Simulate {overrunMinutes}m Overrun
          </button>
        </div>

        {/* Monte Carlo */}
        <button
          type="button"
          disabled={!scheduledCases.length || busyAction}
          onClick={onRunMonteCarlo}
          className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg bg-violet-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-violet-500 disabled:opacity-40"
        >
          <Activity className="h-3.5 w-3.5" />
          Run Monte Carlo Simulation (500 Iters)
        </button>

        {/* Last Reschedule Impact Summary */}
        {lastReschedule && (
          <div className="mt-3 rounded-lg border border-slate-800 bg-slate-950/70 p-2.5 text-xs">
            <div className="font-semibold text-slate-200">
              Last Reschedule ({lastReschedule.disruption_type} @{" "}
              {formatMinutes(lastReschedule.current_time_min)})
            </div>
            <div className="mt-1.5 grid grid-cols-4 gap-1 text-center font-mono text-[11px]">
              <div className="rounded bg-slate-800 py-1 text-slate-300">
                Lock: {lastReschedule.locked_case_ids.length}
              </div>
              <div className="rounded bg-amber-950/70 py-1 text-amber-300">
                Move: {lastReschedule.moved_case_ids.length}
              </div>
              <div className="rounded bg-rose-950/70 py-1 text-rose-300">
                Bump: {lastReschedule.bumped_case_ids.length}
              </div>
              <div className="rounded bg-emerald-950/70 py-1 text-emerald-300">
                Add: {lastReschedule.added_case_ids.length}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 3. Live RabbitMQ Job Pipeline Tracker */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-4">
        <div className="text-xs font-semibold uppercase tracking-wider text-slate-300">
          RabbitMQ Async Job Queue
        </div>
        {jobs.length === 0 ? (
          <p className="mt-2 text-xs text-slate-500">No jobs dispatched yet.</p>
        ) : (
          <ul className="mt-2.5 space-y-2">
            {jobs.slice(0, 6).map((job) => (
              <li
                key={job.job_id}
                className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/60 px-2.5 py-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="truncate font-medium text-slate-200">{job.label}</div>
                  <div className="truncate font-mono text-[10px] text-slate-500">
                    {job.job_id}
                  </div>
                </div>
                <span
                  className={`flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold ${STATUS_BADGE[job.status]}`}
                >
                  {(job.status === "QUEUED" || job.status === "PROCESSING") && (
                    <Loader2 className="h-2.5 w-2.5 animate-spin" />
                  )}
                  {job.status}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </aside>
  );
}
