import { useState } from "react";
import { Button, Glass, SegmentedControl, Select, Spinner } from "glisse";
import {
  Activity,
  Cpu,
  Flame,
  Play,
  Siren,
  SlidersHorizontal,
  Timer,
} from "lucide-react";
import {
  formatMinutes,
  type MonteCarloConfig,
  type RescheduleResult,
  type ScheduledCase,
  type SolverTuningConfig,
  type Specialty,
  type TrackedJob,
} from "../types";
import { SectionHeading } from "./SectionHeading";

interface DisruptionPanelProps {
  hasScenario: boolean;
  scheduledCases: ScheduledCase[];
  selectedCaseId: string | null;
  solverConfig: SolverTuningConfig;
  monteCarloConfig: MonteCarloConfig;
  onChangeMonteCarloConfig: (next: MonteCarloConfig) => void;
  onOpenScenarioBuilder: () => void;
  onOpenSolverTuning: () => void;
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
  solverConfig,
  monteCarloConfig,
  onChangeMonteCarloConfig,
  onOpenScenarioBuilder,
  onOpenSolverTuning,
  onRunOptimize,
  onInjectEmergency,
  onSimulateOverrun,
  onRunMonteCarlo,
  jobs,
  lastReschedule,
  busyAction,
}: DisruptionPanelProps) {
  const [emergSpecialty, setEmergSpecialty] = useState<Specialty>("GENERAL");
  const [emergTimeMin, setEmergTimeMin] = useState<string>("600");
  const [overrunMinutes, setOverrunMinutes] = useState<string>("45");
  const [overrunCaseId, setOverrunCaseId] = useState<string>("");

  const effectiveOverrunCase =
    overrunCaseId || selectedCaseId || scheduledCases[0]?.case_id || "";

  const overrunCaseItems = scheduledCases.slice(0, 30).map((sc) => ({
    value: sc.case_id,
    label: `${sc.case_id} (${sc.or_id})`,
  }));

  const bufferLabel = solverConfig.duration_quantile
    ? `P${Math.round(solverConfig.duration_quantile * 100)} Buffered`
    : "Nominal";

  return (
    <aside className="flex flex-col gap-4">
      {/* 1. Solver & Scenario Controls */}
      <Glass variant="regular" style={{ borderRadius: 24, padding: 18 }}>
        <SectionHeading
          size="sm"
          title="Solver Command"
          icon={<Cpu className="h-4 w-4 text-sky-400" />}
          badge={
            <span className="rounded-full bg-white/10 px-2 py-0.5 font-mono text-[10px] text-sky-300">
              {bufferLabel} · {solverConfig.time_limit_seconds}s
            </span>
          }
          guideItems={[
            "CP-SAT Optimization solves your current custom or template scenario with zero hard constraint violations.",
            "Open 'Tune Weights & Quantile Buffer' to adjust w1–w4 penalties or switch to P75/P80/P85/P90 buffered durations.",
          ]}
        />

        <div className="mt-3 flex flex-col gap-2.5">
          <Button
            size="md"
            icon={<SlidersHorizontal />}
            style={{ width: "100%" }}
            onClick={onOpenScenarioBuilder}
          >
            Scenario Builder (4–20 ORs)
          </Button>

          <Button
            size="md"
            style={{ width: "100%" }}
            onClick={onOpenSolverTuning}
          >
            Tune Weights &amp; Quantile Buffer
          </Button>

          <Button
            variant="filled"
            size="md"
            icon={<Play />}
            loading={busyAction}
            disabled={!hasScenario}
            style={{ width: "100%" }}
            onClick={onRunOptimize}
          >
            Run CP-SAT Optimization
          </Button>
        </div>
      </Glass>

      {/* 2. Disruption Injection & Monte Carlo */}
      <Glass variant="regular" style={{ borderRadius: 24, padding: 18 }}>
        <SectionHeading
          size="sm"
          title="Live Disruptions & Risk"
          icon={<Flame className="h-4 w-4 text-rose-400" />}
          guideItems={[
            "Priority-5 Emergency Arrival: locks in-progress surgeries and inserts a life-threatening emergency within 30 minutes while minimizing elective disruption (w4).",
            "Active Surgery Overrun: extends a running case by 30–90 minutes and re-optimizes downstream rooms without breaking turnover or staff shifts.",
            "Monte Carlo Stress Test: samples log-normal surgery durations to quantify overtime probability & ICU bottleneck risk.",
          ]}
        />

        {/* Emergency Arrival */}
        <div className="mt-3 space-y-2 rounded-2xl border border-rose-500/20 bg-rose-950/20 p-3">
          <div className="text-xs font-semibold text-rose-300">
            Priority-5 Emergency Arrival
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Select
              aria-label="Emergency specialty"
              size="sm"
              value={emergSpecialty}
              onValueChange={(v) => setEmergSpecialty(v as Specialty)}
              items={[
                { value: "GENERAL", label: "General" },
                { value: "CARDIAC", label: "Cardiac" },
                { value: "ORTHOPEDIC", label: "Ortho" },
                { value: "NEURO", label: "Neuro" },
              ]}
            />
            <Select
              aria-label="Emergency arrival time"
              size="sm"
              value={emergTimeMin}
              onValueChange={setEmergTimeMin}
              items={[540, 600, 660, 720, 780, 840].map((t) => ({
                value: String(t),
                label: formatMinutes(t),
              }))}
            />
          </div>
          <Button
            destructive
            size="sm"
            icon={<Siren />}
            disabled={!scheduledCases.length || busyAction}
            style={{ width: "100%" }}
            onClick={() => onInjectEmergency(Number(emergTimeMin), emergSpecialty)}
          >
            Inject Emergency Case
          </Button>
        </div>

        {/* Surgery Overrun */}
        <div className="mt-3 space-y-2 rounded-2xl border border-amber-500/20 bg-amber-950/20 p-3">
          <div className="text-xs font-semibold text-amber-300">
            Active Surgery Overrun
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Select
              aria-label="Select overrunning case"
              size="sm"
              value={effectiveOverrunCase}
              onValueChange={setOverrunCaseId}
              disabled={!overrunCaseItems.length}
              items={
                overrunCaseItems.length
                  ? overrunCaseItems
                  : [{ value: "", label: "No cases" }]
              }
            />
            <Select
              aria-label="Overrun duration minutes"
              size="sm"
              value={overrunMinutes}
              onValueChange={setOverrunMinutes}
              items={[
                { value: "30", label: "+30 min" },
                { value: "45", label: "+45 min" },
                { value: "60", label: "+60 min" },
                { value: "90", label: "+90 min" },
              ]}
            />
          </div>
          <Button
            size="sm"
            tint="#f59e0b"
            icon={<Timer />}
            disabled={!effectiveOverrunCase || busyAction}
            style={{ width: "100%" }}
            onClick={() =>
              onSimulateOverrun(effectiveOverrunCase, Number(overrunMinutes))
            }
          >
            Simulate +{overrunMinutes}m Overrun
          </Button>
        </div>

        {/* Monte Carlo */}
        <div className="mt-3 space-y-2 rounded-2xl border border-violet-500/20 bg-violet-950/20 p-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-violet-300">Monte Carlo Iterations</span>
            <span className="font-mono text-[11px] text-slate-300">
              {monteCarloConfig.iterations} runs
            </span>
          </div>
          <SegmentedControl
            aria-label="Monte Carlo iterations"
            size="sm"
            value={String(monteCarloConfig.iterations)}
            onValueChange={(v) =>
              onChangeMonteCarloConfig({
                ...monteCarloConfig,
                iterations: Number(v),
              })
            }
            items={[
              { value: "250", label: "250" },
              { value: "500", label: "500" },
              { value: "1000", label: "1K" },
              { value: "2000", label: "2K" },
            ]}
          />
          <Button
            variant="filled"
            tint="#8b5cf6"
            size="sm"
            icon={<Activity />}
            disabled={!scheduledCases.length || busyAction}
            style={{ width: "100%" }}
            onClick={onRunMonteCarlo}
          >
            Run Stochastic Stress Test
          </Button>
        </div>

        {/* Last Reschedule Diff */}
        {lastReschedule && (
          <div className="mt-3 rounded-xl border border-white/10 bg-white/5 p-2.5 text-xs">
            <div className="font-semibold text-slate-200">
              Last Reschedule ({lastReschedule.disruption_type} @{" "}
              {formatMinutes(lastReschedule.current_time_min)})
            </div>
            <div className="mt-1.5 grid grid-cols-4 gap-1 text-center font-mono text-[10px]">
              <div className="rounded bg-white/10 py-1 text-slate-200">
                Lock {lastReschedule.locked_case_ids.length}
              </div>
              <div className="rounded bg-amber-500/20 py-1 text-amber-300">
                Move {lastReschedule.moved_case_ids.length}
              </div>
              <div className="rounded bg-rose-500/20 py-1 text-rose-300">
                Bump {lastReschedule.bumped_case_ids.length}
              </div>
              <div className="rounded bg-emerald-500/20 py-1 text-emerald-300">
                Add {lastReschedule.added_case_ids.length}
              </div>
            </div>
          </div>
        )}
      </Glass>

      {/* 3. Live RabbitMQ Job Queue */}
      <Glass variant="regular" style={{ borderRadius: 24, padding: 18 }}>
        <SectionHeading
          size="sm"
          title="RabbitMQ Async Pipeline"
          guideItems={[
            "Tracks asynchronous background jobs dispatched from Next.js to the Python OR-Tools worker via RabbitMQ.",
            "Statuses update live via Server-Sent Events (SSE): QUEUED → PROCESSING → COMPLETED.",
          ]}
        />
        {jobs.length === 0 ? (
          <p className="mt-2 text-xs text-slate-400">No jobs dispatched yet.</p>
        ) : (
          <ul className="mt-2.5 space-y-2">
            {jobs.slice(0, 6).map((job) => (
              <li
                key={job.job_id}
                className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/5 px-2.5 py-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="truncate font-medium text-slate-100">{job.label}</div>
                  <div className="truncate font-mono text-[10px] text-slate-400">
                    {job.job_id}
                  </div>
                </div>
                <span
                  className={`flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold ${STATUS_BADGE[job.status]}`}
                >
                  {(job.status === "QUEUED" || job.status === "PROCESSING") && (
                    <Spinner size="sm" />
                  )}
                  {job.status}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Glass>
    </aside>
  );
}
