import { useEffect, useMemo, useRef, useState } from "react";
import { HeartPulse } from "lucide-react";
import {
  enqueueEmergencyDisruption,
  enqueueOptimize,
  enqueueOverrunDisruption,
  enqueueSimulation,
  fetchJobDetail,
  generateScenario,
  validateScheduleApi,
  watchJobStatus,
} from "./api/client";
import { DisruptionPanel } from "./components/DisruptionPanel";
import { GanttChart } from "./components/GanttChart";
import { KpiBar } from "./components/KpiBar";
import { RiskAnalyticsPanel } from "./components/RiskAnalyticsPanel";
import type {
  ConstraintViolation,
  JobStatus,
  OptimizationResult,
  RescheduleResult,
  Scenario,
  ScheduledCase,
  ScheduleKPIs,
  SimulationResult,
  Specialty,
  TrackedJob,
} from "./types";

export default function App() {
  const [scenario, setScenario] = useState<Scenario | null>(null);
  const [baselineCases, setBaselineCases] = useState<ScheduledCase[]>([]);
  const [scheduledCases, setScheduledCases] = useState<ScheduledCase[]>([]);
  const [kpis, setKpis] = useState<ScheduleKPIs | null>(null);
  const [lastScheduleJobId, setLastScheduleJobId] = useState<string | null>(null);
  const [lastReschedule, setLastReschedule] = useState<RescheduleResult | null>(null);
  const [simulation, setSimulation] = useState<SimulationResult | null>(null);

  const [violations, setViolations] = useState<ConstraintViolation[]>([]);
  const [isValidating, setIsValidating] = useState(false);
  const [hasManualEdits, setHasManualEdits] = useState(false);
  const [selectedCaseId, setSelectedCaseId] = useState<string | null>(null);
  const [bufferedMode, setBufferedMode] = useState(false);

  const [jobs, setJobs] = useState<TrackedJob[]>([]);
  const [busyAction, setBusyAction] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const activeWatchersRef = useRef<Array<() => void>>([]);

  useEffect(() => {
    return () => {
      for (const stop of activeWatchersRef.current) stop();
    };
  }, []);

  const movedCaseIds = useMemo(
    () => new Set(lastReschedule?.moved_case_ids ?? []),
    [lastReschedule]
  );
  const addedCaseIds = useMemo(
    () => new Set(lastReschedule?.added_case_ids ?? []),
    [lastReschedule]
  );

  const trackAndWatchJob = (
    jobId: string,
    jobType: TrackedJob["job_type"],
    scenarioId: string,
    label: string,
    onCompletedArtifact: (artifact: Record<string, unknown>) => void
  ) => {
    const newJob: TrackedJob = {
      job_id: jobId,
      job_type: jobType,
      scenario_id: scenarioId,
      status: "QUEUED",
      label,
      startedAt: new Date().toISOString(),
    };
    setJobs((prev) => [newJob, ...prev]);

    const updateStatus = (status: JobStatus, error?: string | null) => {
      setJobs((prev) =>
        prev.map((j) => (j.job_id === jobId ? { ...j, status, error } : j))
      );
    };

    const stop = watchJobStatus(jobId, {
      onStatus: updateStatus,
      onComplete: async () => {
        try {
          const detail = await fetchJobDetail<Record<string, unknown>>(jobId);
          updateStatus("COMPLETED");
          if (detail.artifact) {
            onCompletedArtifact(detail.artifact);
          }
        } catch (err) {
          setErrorBanner(
            err instanceof Error ? err.message : "Failed to fetch job artifact"
          );
        }
      },
      onError: (msg) => {
        updateStatus("FAILED", msg);
        setErrorBanner(`Job ${jobId} failed: ${msg}`);
      },
    });
    activeWatchersRef.current.push(stop);
  };

  const handleGenerateScenario = async () => {
    setErrorBanner(null);
    setBusyAction(true);
    try {
      const res = await generateScenario({ num_ors: 6, num_cases: 65 });
      setScenario(res.scenario);
      setScheduledCases([]);
      setBaselineCases([]);
      setKpis(null);
      setLastScheduleJobId(null);
      setLastReschedule(null);
      setSimulation(null);
      setViolations([]);
      setHasManualEdits(false);
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : "Failed to generate scenario"
      );
    } finally {
      setBusyAction(false);
    }
  };

  const handleRunOptimize = async () => {
    if (!scenario) return;
    setErrorBanner(null);
    setBusyAction(true);
    try {
      const res = await enqueueOptimize(scenario.scenario_id, {
        duration_quantile: bufferedMode ? 0.8 : null,
      });
      trackAndWatchJob(
        res.job_id,
        "OPTIMIZE",
        scenario.scenario_id,
        bufferedMode ? "CP-SAT Optimize (P80 Buffered)" : "CP-SAT Optimize",
        (artifact) => {
          const opt = artifact.result as OptimizationResult;
          setScheduledCases(opt.scheduled_cases);
          setBaselineCases(opt.scheduled_cases);
          setKpis(opt.kpis);
          setLastScheduleJobId(res.job_id);
          setLastReschedule(null);
          setViolations([]);
          setHasManualEdits(false);
        }
      );
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : "Failed to enqueue optimization"
      );
    } finally {
      setBusyAction(false);
    }
  };

  const handleInjectEmergency = async (arrivalMin: number, specialty: Specialty) => {
    if (!scenario || !scheduledCases.length) return;
    setErrorBanner(null);
    setBusyAction(true);
    try {
      const res = await enqueueEmergencyDisruption({
        scenario_id: scenario.scenario_id,
        baseline_job_id: hasManualEdits ? undefined : (lastScheduleJobId ?? undefined),
        scheduled_cases: hasManualEdits ? scheduledCases : undefined,
        current_time_min: arrivalMin,
        specialty,
      });
      trackAndWatchJob(
        res.job_id,
        "RESCHEDULE",
        scenario.scenario_id,
        `Emergency P5 (${specialty})`,
        (artifact) => {
          const rsch = artifact.result as RescheduleResult;
          setLastReschedule(rsch);
          setScheduledCases(rsch.optimization.scheduled_cases);
          setBaselineCases(rsch.optimization.scheduled_cases);
          setKpis(rsch.optimization.kpis);
          setLastScheduleJobId(res.job_id);
          setViolations([]);
          setHasManualEdits(false);
        }
      );
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : "Failed to inject emergency"
      );
    } finally {
      setBusyAction(false);
    }
  };

  const handleSimulateOverrun = async (caseId: string, overrunMin: number) => {
    if (!scenario || !scheduledCases.length) return;
    const target = scheduledCases.find((sc) => sc.case_id === caseId);
    if (!target) return;

    setErrorBanner(null);
    setBusyAction(true);
    try {
      const currentTime = Math.min(target.end_time_min - 5, target.start_time_min + 30);
      const res = await enqueueOverrunDisruption({
        scenario_id: scenario.scenario_id,
        baseline_job_id: hasManualEdits ? undefined : (lastScheduleJobId ?? undefined),
        scheduled_cases: hasManualEdits ? scheduledCases : undefined,
        case_id: caseId,
        current_time_min: Math.max(target.start_time_min, currentTime),
        overrun_minutes: overrunMin,
      });
      trackAndWatchJob(
        res.job_id,
        "RESCHEDULE",
        scenario.scenario_id,
        `Overrun +${overrunMin}m (${caseId})`,
        (artifact) => {
          const rsch = artifact.result as RescheduleResult;
          setLastReschedule(rsch);
          setScheduledCases(rsch.optimization.scheduled_cases);
          setBaselineCases(rsch.optimization.scheduled_cases);
          setKpis(rsch.optimization.kpis);
          setLastScheduleJobId(res.job_id);
          setViolations([]);
          setHasManualEdits(false);
        }
      );
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : "Failed to simulate overrun"
      );
    } finally {
      setBusyAction(false);
    }
  };

  const handleRunMonteCarlo = async () => {
    if (!scenario || !scheduledCases.length) return;
    setErrorBanner(null);
    setBusyAction(true);
    try {
      const res = await enqueueSimulation({
        scenario_id: scenario.scenario_id,
        schedule_job_id: hasManualEdits ? undefined : (lastScheduleJobId ?? undefined),
        scheduled_cases: hasManualEdits ? scheduledCases : undefined,
        iterations: 500,
      });
      trackAndWatchJob(
        res.job_id,
        "SIMULATE",
        scenario.scenario_id,
        "Monte Carlo Stress Test (500)",
        (artifact) => {
          const sim = artifact.result as SimulationResult;
          setSimulation(sim);
        }
      );
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : "Failed to enqueue Monte Carlo simulation"
      );
    } finally {
      setBusyAction(false);
    }
  };

  const handleManualMove = async (
    caseId: string,
    newOrId: string,
    newStartMin: number
  ) => {
    if (!scenario) return;
    const room = scenario.resources.operating_rooms.find((r) => r.id === newOrId);
    if (!room) return;

    const updated = scheduledCases.map((sc) => {
      if (sc.case_id !== caseId) return sc;
      const newEnd = newStartMin + sc.duration_min;
      return {
        ...sc,
        or_id: newOrId,
        start_time_min: newStartMin,
        end_time_min: newEnd,
        turnover_end_min: newEnd + room.turnover_time_min,
        overtime_min: Math.max(0, newEnd - room.close_time_min),
      };
    });

    setScheduledCases(updated);
    setHasManualEdits(true);
    setIsValidating(true);

    try {
      const res = await validateScheduleApi(scenario, updated);
      setViolations(res.violations);
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : "Schedule validation request failed"
      );
    } finally {
      setIsValidating(false);
    }
  };

  const handleRevertManualEdits = () => {
    setScheduledCases(baselineCases);
    setViolations([]);
    setHasManualEdits(false);
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* Top Navigation Bar */}
      <header className="border-b border-slate-800 bg-slate-900/70 backdrop-blur">
        <div className="mx-auto flex max-w-[1600px] items-center justify-between px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-sky-600/20 text-sky-400 ring-1 ring-sky-500/40">
              <HeartPulse className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold tracking-tight text-white">
                SurgFlow <span className="font-normal text-slate-400">| OR Optimization Command</span>
              </h1>
              <p className="text-xs text-slate-400">
                CP-SAT Constraint Solver &bull; Event-Driven Rescheduling &bull; Log-Normal Monte Carlo Risk Engine
              </p>
            </div>
          </div>

          {scenario && (
            <div className="hidden items-center gap-2 rounded-lg border border-slate-800 bg-slate-950 px-3 py-1.5 font-mono text-xs text-slate-300 md:flex">
              <span className="h-2 w-2 rounded-full bg-emerald-400" />
              <span>{scenario.scenario_id}</span>
              <span className="text-slate-600">|</span>
              <span>{scenario.resources.operating_rooms.length} ORs</span>
              <span className="text-slate-600">|</span>
              <span>{scenario.cases.length} Cases</span>
            </div>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-[1600px] space-y-5 px-4 py-5 sm:px-6">
        {errorBanner && (
          <div className="flex items-center justify-between rounded-lg border border-rose-500/40 bg-rose-950/60 px-4 py-2.5 text-xs text-rose-200">
            <span>{errorBanner}</span>
            <button
              type="button"
              onClick={() => setErrorBanner(null)}
              className="font-semibold text-rose-300 hover:text-white"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Top KPI Bar */}
        <KpiBar
          kpis={kpis}
          icuCapacity={scenario?.resources.icu_bed_capacity ?? null}
          simulation={simulation}
        />

        {/* Main Workspace: Gantt Chart + Disruption/Job Control Panel */}
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
          <div className="space-y-5 xl:col-span-9">
            <GanttChart
              scenario={scenario}
              scheduledCases={scheduledCases}
              violations={violations}
              movedCaseIds={movedCaseIds}
              addedCaseIds={addedCaseIds}
              hasManualEdits={hasManualEdits}
              isValidating={isValidating}
              onManualMove={handleManualMove}
              onRevertManualEdits={handleRevertManualEdits}
              onSelectCase={(sc) => setSelectedCaseId(sc.case_id)}
              selectedCaseId={selectedCaseId}
            />

            <RiskAnalyticsPanel simulation={simulation} />
          </div>

          <div className="xl:col-span-3">
            <DisruptionPanel
              hasScenario={scenario !== null}
              scheduledCases={scheduledCases}
              selectedCaseId={selectedCaseId}
              bufferedMode={bufferedMode}
              onToggleBufferedMode={setBufferedMode}
              onGenerateScenario={handleGenerateScenario}
              onRunOptimize={handleRunOptimize}
              onInjectEmergency={handleInjectEmergency}
              onSimulateOverrun={handleSimulateOverrun}
              onRunMonteCarlo={handleRunMonteCarlo}
              jobs={jobs}
              lastReschedule={lastReschedule}
              busyAction={busyAction}
            />
          </div>
        </div>
      </main>
    </div>
  );
}
