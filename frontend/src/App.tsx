import { useEffect, useMemo, useRef, useState } from "react";
import { Menu, SegmentedControl, Toolbar, ToolbarTitle } from "glisse";
import { Download, Moon, SlidersHorizontal, Sun, Wrench } from "lucide-react";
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
import { CaseInspectorSheet } from "./components/CaseInspectorSheet";
import { DisruptionPanel } from "./components/DisruptionPanel";
import { GanttChart } from "./components/GanttChart";
import { KpiBar } from "./components/KpiBar";
import { ResourceAnalyticsPanel } from "./components/ResourceAnalyticsPanel";
import { RiskAnalyticsPanel } from "./components/RiskAnalyticsPanel";
import { ScenarioBuilderModal } from "./components/ScenarioBuilderModal";
import { SolverTuningModal } from "./components/SolverTuningModal";
import {
  formatMinutes,
  HOSPITAL_PRESETS,
  type ConstraintViolation,
  type JobStatus,
  type MonteCarloConfig,
  type OptimizationResult,
  type RescheduleResult,
  type Scenario,
  type ScenarioGenerationConfig,
  type ScheduledCase,
  type ScheduleKPIs,
  type SimulationResult,
  type SolverTuningConfig,
  type Specialty,
  type TrackedJob,
} from "./types";

const DEFAULT_SOLVER_CONFIG: SolverTuningConfig = {
  time_limit_seconds: 15,
  duration_quantile: null,
  weights: {
    w_idle: 2,
    w_overtime: 15,
    w_unscheduled: 200,
    w_deviation: 5,
    room_change_penalty: 40,
  },
};

export default function App() {
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [activeTab, setActiveTab] = useState<string>("GANTT");

  const [scenarioConfig, setScenarioConfig] = useState<ScenarioGenerationConfig>(
    HOSPITAL_PRESETS.REGIONAL
  );
  const [solverConfig, setSolverConfig] = useState<SolverTuningConfig>(DEFAULT_SOLVER_CONFIG);
  const [monteCarloConfig, setMonteCarloConfig] = useState<MonteCarloConfig>({
    iterations: 500,
    on_time_tolerance_min: 10,
  });

  const [scenarioModalOpen, setScenarioModalOpen] = useState(false);
  const [solverModalOpen, setSolverModalOpen] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);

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
  const [selectedCase, setSelectedCase] = useState<ScheduledCase | null>(null);

  const [jobs, setJobs] = useState<TrackedJob[]>([]);
  const [busyAction, setBusyAction] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const activeWatchersRef = useRef<Array<() => void>>([]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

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

  const handleGenerateScenario = async (cfg: ScenarioGenerationConfig = scenarioConfig) => {
    setErrorBanner(null);
    setBusyAction(true);
    try {
      const res = await generateScenario(cfg);
      setScenario(res.scenario);
      setScheduledCases([]);
      setBaselineCases([]);
      setKpis(null);
      setLastScheduleJobId(null);
      setLastReschedule(null);
      setSimulation(null);
      setViolations([]);
      setHasManualEdits(false);
      setSelectedCase(null);
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : "Failed to generate scenario"
      );
    } finally {
      setBusyAction(false);
    }
  };

  const handleRunOptimize = async (cfg: SolverTuningConfig = solverConfig) => {
    if (!scenario) return;
    setErrorBanner(null);
    setBusyAction(true);
    try {
      const res = await enqueueOptimize(scenario.scenario_id, cfg);
      const qLabel = cfg.duration_quantile
        ? `P${Math.round(cfg.duration_quantile * 100)}`
        : "Nominal";
      trackAndWatchJob(
        res.job_id,
        "OPTIMIZE",
        scenario.scenario_id,
        `CP-SAT (${qLabel}, ${cfg.time_limit_seconds}s)`,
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
        simulation_config: monteCarloConfig,
      });
      trackAndWatchJob(
        res.job_id,
        "SIMULATE",
        scenario.scenario_id,
        `Monte Carlo (${monteCarloConfig.iterations} iters)`,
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

  const exportScheduleCsv = () => {
    if (!scheduledCases.length) return;
    const headers = [
      "case_id",
      "or_id",
      "surgeon_id",
      "anesthesiologist_id",
      "start_time",
      "end_time",
      "duration_min",
      "overtime_min",
      "is_locked",
    ];
    const rows = scheduledCases.map((sc) => [
      sc.case_id,
      sc.or_id,
      sc.surgeon_id,
      sc.anesthesiologist_id,
      formatMinutes(sc.start_time_min),
      formatMinutes(sc.end_time_min),
      sc.duration_min,
      sc.overtime_min,
      sc.is_locked,
    ]);
    const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `surgflow-${scenario?.scenario_id ?? "schedule"}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const exportScheduleJson = () => {
    if (!scenario) return;
    const blob = new Blob(
      [JSON.stringify({ scenario, scheduled_cases: scheduledCases, kpis, simulation }, null, 2)],
      { type: "application/json" }
    );
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `surgflow-${scenario.scenario_id}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="relative min-h-screen">
      {/* Marked Liquid Glass Backdrop */}
      <div className="surgflow-backdrop" data-glisse-backdrop="" />

      <div className="relative z-10 mx-auto max-w-[1640px] space-y-5 px-4 py-4 sm:px-6">
        {/* Top Glisse Liquid Glass Toolbar */}
        <Toolbar
          aria-label="SurgFlow Command Toolbar"
          items={[
            <ToolbarTitle
              key="title"
              title="SurgFlow OR Command"
              subtitle={
                scenario
                  ? `${scenario.scenario_id} · ${scenario.resources.operating_rooms.length} ORs · ${scenario.cases.length} Cases`
                  : "CP-SAT Solver · Dynamic Rescheduling · Monte Carlo Risk"
              }
            />,
            "spacer",
            <SegmentedControl
              key="views"
              aria-label="Workspace View"
              size="md"
              value={activeTab}
              onValueChange={setActiveTab}
              items={[
                { value: "GANTT", label: "Gantt Timeline" },
                { value: "RISK", label: "Monte Carlo Risk" },
                { value: "RESOURCES", label: "Resources & Waitlist" },
              ]}
            />,
            [
              {
                label: "Scenario Builder",
                icon: <SlidersHorizontal />,
                onSelect: () => setScenarioModalOpen(true),
              },
              {
                label: "Solver Weights",
                icon: <Wrench />,
                onSelect: () => setSolverModalOpen(true),
              },
              {
                label: theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode",
                icon: theme === "dark" ? <Sun /> : <Moon />,
                onSelect: () => setTheme((t) => (t === "dark" ? "light" : "dark")),
              },
            ],
            <Menu
              key="more"
              aria-label="Export and Actions"
              items={[
                {
                  label: "Quick Generate (10 ORs · 140 Cases)",
                  onSelect: () => void handleGenerateScenario(HOSPITAL_PRESETS.REGIONAL),
                },
                {
                  label: "Quick Generate (18 ORs · 300 Cases)",
                  onSelect: () => void handleGenerateScenario(HOSPITAL_PRESETS.MEGA),
                },
                "separator",
                {
                  label: "Export Schedule (CSV)",
                  icon: <Download />,
                  disabled: scheduledCases.length === 0,
                  onSelect: exportScheduleCsv,
                },
                {
                  label: "Export Full Snapshot (JSON)",
                  icon: <Download />,
                  disabled: !scenario,
                  onSelect: exportScheduleJson,
                },
              ]}
            />,
          ]}
        />

        {errorBanner && (
          <div className="flex items-center justify-between rounded-2xl border border-rose-500/40 bg-rose-950/70 px-4 py-2.5 text-xs text-rose-200">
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

        {/* Main Workspace */}
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
          <div className="space-y-5 xl:col-span-9">
            {activeTab === "GANTT" && (
              <>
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
                  onSelectCase={(sc) => {
                    setSelectedCase(sc);
                    setInspectorOpen(true);
                  }}
                  selectedCaseId={selectedCase?.case_id ?? null}
                />
                {simulation && <RiskAnalyticsPanel simulation={simulation} />}
              </>
            )}

            {activeTab === "RISK" && <RiskAnalyticsPanel simulation={simulation} />}

            {activeTab === "RESOURCES" && (
              <ResourceAnalyticsPanel
                scenario={scenario}
                scheduledCases={scheduledCases}
              />
            )}
          </div>

          <div className="xl:col-span-3">
            <DisruptionPanel
              hasScenario={scenario !== null}
              scheduledCases={scheduledCases}
              selectedCaseId={selectedCase?.case_id ?? null}
              solverConfig={solverConfig}
              monteCarloConfig={monteCarloConfig}
              onChangeMonteCarloConfig={setMonteCarloConfig}
              onOpenScenarioBuilder={() => setScenarioModalOpen(true)}
              onOpenSolverTuning={() => setSolverModalOpen(true)}
              onRunOptimize={() => void handleRunOptimize()}
              onInjectEmergency={(t, spec) => void handleInjectEmergency(t, spec)}
              onSimulateOverrun={(cid, mins) => void handleSimulateOverrun(cid, mins)}
              onRunMonteCarlo={() => void handleRunMonteCarlo()}
              jobs={jobs}
              lastReschedule={lastReschedule}
              busyAction={busyAction}
            />
          </div>
        </div>
      </div>

      {/* Glisse Modals & Case Inspector Sheet */}
      <ScenarioBuilderModal
        open={scenarioModalOpen}
        onOpenChange={setScenarioModalOpen}
        config={scenarioConfig}
        onChangeConfig={setScenarioConfig}
        onGenerate={(cfg) => void handleGenerateScenario(cfg)}
        loading={busyAction}
      />

      <SolverTuningModal
        open={solverModalOpen}
        onOpenChange={setSolverModalOpen}
        config={solverConfig}
        onChangeConfig={setSolverConfig}
        onRunOptimize={(cfg) => void handleRunOptimize(cfg)}
        canOptimize={scenario !== null}
        loading={busyAction}
      />

      <CaseInspectorSheet
        open={inspectorOpen}
        onOpenChange={setInspectorOpen}
        scenario={scenario}
        scheduledCase={selectedCase}
        onSimulateOverrun={(cid, mins) => void handleSimulateOverrun(cid, mins)}
      />
    </div>
  );
}
