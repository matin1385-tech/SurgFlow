import { useEffect, useMemo, useRef, useState } from "react";
import {
  Menu,
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  Toolbar,
  ToolbarTitle,
} from "glisse";
import {
  BarChart3,
  Building2,
  CalendarRange,
  ClipboardList,
  Download,
  FolderKanban,
  HeartPulse,
  Moon,
  Save,
  SlidersHorizontal,
  Sun,
  Wrench,
} from "lucide-react";
import {
  enqueueEmergencyDisruption,
  enqueueOptimize,
  enqueueOverrunDisruption,
  enqueueSimulation,
  fetchJobDetail,
  fetchScenario,
  generateScenario,
  listScenarios,
  saveCustomScenario,
  validateScheduleApi,
  watchJobStatus,
} from "./api/client";
import { CaseInspectorSheet } from "./components/CaseInspectorSheet";
import { DisruptionPanel } from "./components/DisruptionPanel";
import { GanttChart } from "./components/GanttChart";
import { KpiBar } from "./components/KpiBar";
import { ScenarioBuilderModal } from "./components/ScenarioBuilderModal";
import { SectionHeading } from "./components/SectionHeading";
import { SolverTuningModal } from "./components/SolverTuningModal";
import { AnalyticsPage } from "./pages/AnalyticsPage";
import { HospitalSetupPage } from "./pages/HospitalSetupPage";
import { ScenariosPage } from "./pages/ScenariosPage";
import { SurgicalBacklogPage } from "./pages/SurgicalBacklogPage";
import {
  createStarterCustomScenario,
  formatMinutes,
  HOSPITAL_PRESETS,
  type ConstraintViolation,
  type JobStatus,
  type MonteCarloConfig,
  type OptimizationResult,
  type RescheduleResult,
  type SavedScenarioSummary,
  type Scenario,
  type ScenarioGenerationConfig,
  type ScheduledCase,
  type ScheduleKPIs,
  type SimulationResult,
  type SolverTuningConfig,
  type Specialty,
  type TrackedJob,
} from "./types";

type PageKey = "SCENARIOS" | "SETUP" | "BACKLOG" | "SCHEDULE" | "ANALYTICS";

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

const PAGE_TITLES: Record<PageKey, { title: string; subtitle: string; guide: string[] }> = {
  SCENARIOS: {
    title: "Hospital Scenarios & Data Intake",
    subtitle: "Create a custom hospital, import JSON, or open a saved plan",
    guide: [
      "Start a Custom Hospital Plan to manually enter your own ORs, surgeons, equipment, and surgical cases.",
      "Upload any previously exported SurgFlow JSON file or generate a 6–18 OR benchmark template to customize.",
      "Click any saved scenario from MongoDB below to resume editing or re-optimize.",
    ],
  },
  SETUP: {
    title: "Hospital Resources Setup",
    subtitle: "Configure Operating Rooms, Surgeons, Anesthesiologists, Equipment & ICU",
    guide: [
      "Switch between Operating Rooms, Surgeons, Anesthesiologists, and Equipment & ICU tabs.",
      "Add or remove rooms with specialty tags, cleaning turnover minutes, and overtime limits.",
      "All resource constraints are strictly enforced by the CP-SAT optimization solver.",
    ],
  },
  BACKLOG: {
    title: "Surgical Case Backlog",
    subtitle: "Add patient surgeries manually or bulk-import CSV before CP-SAT optimization",
    guide: [
      "Fill in the left form to add individual surgical cases with Priority (P1–P5), estimated duration, and log-normal uncertainty (CV%).",
      "Use 'Sample CSV' and 'Import CSV' to bulk-load dozens or hundreds of real patient cases at once.",
      "Click 'Save & Run CP-SAT Optimizer' to persist your custom dataset to MongoDB/MinIO and generate an optimal OR schedule.",
    ],
  },
  SCHEDULE: {
    title: "Operating Room Schedule & Live Disruptions",
    subtitle: "Interactive drag-and-drop Gantt timeline, emergency injection & overrun recovery",
    guide: [
      "Drag any unlocked surgery block across time (5-min snap) or between ORs to test manual overrides with instant constraint checking.",
      "Click any surgery block to open the Case Inspector sheet with log-normal P80 duration and 1-click overrun injection.",
      "Use the right command panel to inject Priority-5 emergencies, simulate overruns, or tune multi-objective solver weights.",
    ],
  },
  ANALYTICS: {
    title: "Monte Carlo Risk & Resource Analytics",
    subtitle: "Log-normal stochastic stress-testing, staff workload & waitlist triage",
    guide: [
      "Run 250 to 2,000 Monte Carlo iterations sampling log-normal surgery durations to quantify overtime probability and ICU bottleneck risk.",
      "Switch to 'Resource Utilization & Waitlist' to inspect surgeon/anesthesiologist daily load and high-priority waitlisted cases.",
    ],
  },
};

export default function App() {
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [activePage, setActivePage] = useState<PageKey>("SCENARIOS");

  const [savedScenarios, setSavedScenarios] = useState<SavedScenarioSummary[]>([]);
  const [loadingList, setLoadingList] = useState(false);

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
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [savingScenario, setSavingScenario] = useState(false);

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
    void refreshSavedScenarios();
    return () => {
      for (const stop of activeWatchersRef.current) stop();
    };
  }, []);

  const refreshSavedScenarios = async () => {
    setLoadingList(true);
    try {
      const res = await listScenarios();
      setSavedScenarios(res.scenarios);
    } catch {
      // Ignore initial load error if backend is warming up
    } finally {
      setLoadingList(false);
    }
  };

  const movedCaseIds = useMemo(
    () => new Set(lastReschedule?.moved_case_ids ?? []),
    [lastReschedule]
  );
  const addedCaseIds = useMemo(
    () => new Set(lastReschedule?.added_case_ids ?? []),
    [lastReschedule]
  );

  const resetScheduleState = () => {
    setScheduledCases([]);
    setBaselineCases([]);
    setKpis(null);
    setLastScheduleJobId(null);
    setLastReschedule(null);
    setSimulation(null);
    setViolations([]);
    setHasManualEdits(false);
    setSelectedCase(null);
  };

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

  const persistCurrentScenario = async (target: Scenario): Promise<Scenario> => {
    setSavingScenario(true);
    try {
      const saved = await saveCustomScenario(target);
      setScenario(saved.scenario);
      setHasUnsavedChanges(false);
      void refreshSavedScenarios();
      return saved.scenario;
    } finally {
      setSavingScenario(false);
    }
  };

  const handleStartCustom = (name: string) => {
    setErrorBanner(null);
    const starter = createStarterCustomScenario(name);
    setScenario(starter);
    setHasUnsavedChanges(true);
    resetScheduleState();
    setActivePage("SETUP");
  };

  const handleImportJson = (imported: Scenario) => {
    setErrorBanner(null);
    setScenario({ ...imported, scenario_id: "" });
    setHasUnsavedChanges(true);
    resetScheduleState();
    setActivePage("SETUP");
  };

  const handleLoadSaved = async (scenarioId: string) => {
    setErrorBanner(null);
    setBusyAction(true);
    try {
      const res = await fetchScenario(scenarioId);
      setScenario(res.scenario);
      setHasUnsavedChanges(false);
      resetScheduleState();
      setActivePage("SETUP");
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Failed to load scenario");
    } finally {
      setBusyAction(false);
    }
  };

  const handleGenerateTemplate = async (cfg: ScenarioGenerationConfig = scenarioConfig) => {
    setErrorBanner(null);
    setBusyAction(true);
    try {
      const res = await generateScenario(cfg);
      setScenario(res.scenario);
      setHasUnsavedChanges(false);
      resetScheduleState();
      void refreshSavedScenarios();
      setActivePage("BACKLOG");
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : "Failed to generate scenario"
      );
    } finally {
      setBusyAction(false);
    }
  };

  const handleUpdateScenario = (next: Scenario) => {
    setScenario(next);
    setHasUnsavedChanges(true);
  };

  const handleSaveScenario = async () => {
    if (!scenario) return;
    setErrorBanner(null);
    try {
      await persistCurrentScenario(scenario);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Failed to save scenario");
    }
  };

  const handleRunOptimize = async (cfg: SolverTuningConfig = solverConfig) => {
    if (!scenario) return;
    setErrorBanner(null);
    setBusyAction(true);
    try {
      // Automatically persist any custom user edits before dispatching to RabbitMQ worker
      const synced =
        hasUnsavedChanges || !scenario.scenario_id
          ? await persistCurrentScenario(scenario)
          : scenario;

      const res = await enqueueOptimize(synced.scenario_id, cfg);
      setActivePage("SCHEDULE");
      const qLabel = cfg.duration_quantile
        ? `P${Math.round(cfg.duration_quantile * 100)}`
        : "Nominal";
      trackAndWatchJob(
        res.job_id,
        "OPTIMIZE",
        synced.scenario_id,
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
      setErrorBanner(err instanceof Error ? err.message : "Failed to inject emergency");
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
      setErrorBanner(err instanceof Error ? err.message : "Failed to simulate overrun");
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
    link.download = `surgflow-${scenario?.scenario_id || "custom"}.csv`;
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
    link.download = `surgflow-${scenario.scenario_id || "custom"}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const pageMeta = PAGE_TITLES[activePage];

  return (
    <div className="relative min-h-screen">
      {/* Lightweight Animated Liquid Aurora Backdrop */}
      <div className="surgflow-backdrop">
        <div className="aurora-orb aurora-orb-1" />
        <div className="aurora-orb aurora-orb-2" />
        <div className="aurora-orb aurora-orb-3" />
        <div className="aurora-orb aurora-orb-4" />
      </div>

      <div className="relative z-10 min-h-screen">
        <SidebarProvider defaultOpen={false}>
          {/* Glisse Liquid Glass Icon-Only Navigation Rail (hover icons for labels) */}
          <Sidebar
            collapsible="icon"
            value={activePage}
            onValueChange={(v) => {
              if (v) setActivePage(v as PageKey);
            }}
          >
            <SidebarHeader>
              <div
                className="flex items-center justify-center py-1.5"
                title="SurgFlow OR Optimization"
              >
                <HeartPulse className="h-5 w-5 shrink-0 text-sky-400" />
              </div>
            </SidebarHeader>

            <SidebarContent>
              <SidebarGroup>
                <SidebarGroupLabel>Data</SidebarGroupLabel>
                <SidebarGroupContent>
                  <SidebarMenu>
                    <SidebarMenuItem>
                      <SidebarMenuButton
                        value="SCENARIOS"
                        tooltip="Scenarios & Import"
                        title="Scenarios & Import"
                      >
                        <FolderKanban />
                        <span>Scenarios &amp; Import</span>
                        <SidebarMenuBadge>{savedScenarios.length}</SidebarMenuBadge>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                    <SidebarMenuItem>
                      <SidebarMenuButton
                        value="SETUP"
                        tooltip="Hospital Setup (ORs & Staff)"
                        title="Hospital Setup (ORs & Staff)"
                      >
                        <Building2 />
                        <span>Hospital Setup</span>
                        {scenario && (
                          <SidebarMenuBadge>
                            {scenario.resources.operating_rooms.length} OR
                          </SidebarMenuBadge>
                        )}
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                    <SidebarMenuItem>
                      <SidebarMenuButton
                        value="BACKLOG"
                        tooltip="Surgical Backlog & Cases"
                        title="Surgical Backlog & Cases"
                      >
                        <ClipboardList />
                        <span>Surgical Backlog</span>
                        {scenario && (
                          <SidebarMenuBadge>{scenario.cases.length}</SidebarMenuBadge>
                        )}
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  </SidebarMenu>
                </SidebarGroupContent>
              </SidebarGroup>

              <SidebarGroup>
                <SidebarGroupLabel>Engine</SidebarGroupLabel>
                <SidebarGroupContent>
                  <SidebarMenu>
                    <SidebarMenuItem>
                      <SidebarMenuButton
                        value="SCHEDULE"
                        tooltip="OR Schedule (Gantt & Disruptions)"
                        title="OR Schedule (Gantt & Disruptions)"
                      >
                        <CalendarRange />
                        <span>OR Schedule (Gantt)</span>
                        {scheduledCases.length > 0 && (
                          <SidebarMenuBadge>{scheduledCases.length}</SidebarMenuBadge>
                        )}
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                    <SidebarMenuItem>
                      <SidebarMenuButton
                        value="ANALYTICS"
                        tooltip="Monte Carlo Risk & Analytics"
                        title="Monte Carlo Risk & Analytics"
                      >
                        <BarChart3 />
                        <span>Risk &amp; Analytics</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  </SidebarMenu>
                </SidebarGroupContent>
              </SidebarGroup>
            </SidebarContent>

            <SidebarFooter>
              <div
                className="flex items-center justify-center py-1.5"
                title={
                  scenario
                    ? `${scenario.scenario_id || "Unsaved Draft"}${hasUnsavedChanges ? " (unsaved)" : ""}`
                    : "No active hospital plan"
                }
              >
                <span
                  className={`h-2.5 w-2.5 rounded-full ${
                    !scenario
                      ? "bg-slate-600"
                      : hasUnsavedChanges
                        ? "bg-amber-400"
                        : "bg-emerald-400"
                  }`}
                />
              </div>
            </SidebarFooter>
          </Sidebar>

          {/* Main Workspace Inset */}
          <SidebarInset>
            <div className="mx-auto max-w-[1520px] space-y-5 px-4 py-4 sm:px-6">
              <Toolbar
                aria-label="Workspace Toolbar"
                items={[
                  <SidebarTrigger key="trigger" />,
                  <ToolbarTitle
                    key="title"
                    title={pageMeta.title}
                    subtitle={
                      scenario
                        ? `${scenario.name} · ${scenario.resources.operating_rooms.length} ORs · ${scenario.cases.length} Cases`
                        : pageMeta.subtitle
                    }
                  />,
                  "spacer",
                  [
                    {
                      label: hasUnsavedChanges ? "Save Custom Changes" : "Save Scenario",
                      icon: <Save />,
                      disabled: !scenario || savingScenario,
                      onSelect: () => void handleSaveScenario(),
                    },
                    {
                      label: "Template Generator",
                      icon: <SlidersHorizontal />,
                      onSelect: () => setScenarioModalOpen(true),
                    },
                    {
                      label: "Solver Weights",
                      icon: <Wrench />,
                      onSelect: () => setSolverModalOpen(true),
                    },
                    {
                      label: theme === "dark" ? "Light Mode" : "Dark Mode",
                      icon: theme === "dark" ? <Sun /> : <Moon />,
                      onSelect: () => setTheme((t) => (t === "dark" ? "light" : "dark")),
                    },
                  ],
                  <Menu
                    key="export"
                    aria-label="Export Menu"
                    items={[
                      {
                        label: "Export Schedule (CSV)",
                        icon: <Download />,
                        disabled: scheduledCases.length === 0,
                        onSelect: exportScheduleCsv,
                      },
                      {
                        label: "Export Full Scenario & Results (JSON)",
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

              {/* Page Title Bar with Interactive Triangle Guide */}
              <div className="px-1">
                <SectionHeading
                  size="lg"
                  title={pageMeta.title}
                  subtitle={pageMeta.subtitle}
                  guideItems={pageMeta.guide}
                  badge={
                    scenario ? (
                      <span className="rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 font-mono text-[11px] text-sky-300">
                        {scenario.resources.operating_rooms.length} ORs · {scenario.cases.length} Cases
                      </span>
                    ) : null
                  }
                />
              </div>

              {/* Animated Page Content Container */}
              <div key={activePage} className="animate-page-in">
                {/* Page 1: Scenarios & Data Intake */}
                {activePage === "SCENARIOS" && (
                  <ScenariosPage
                    activeScenario={scenario}
                    savedScenarios={savedScenarios}
                    loadingList={loadingList}
                    busyAction={busyAction}
                    onRefreshList={() => void refreshSavedScenarios()}
                    onStartCustom={handleStartCustom}
                    onLoadSaved={(id) => void handleLoadSaved(id)}
                    onImportJson={handleImportJson}
                    onOpenTemplateBuilder={() => setScenarioModalOpen(true)}
                    onGoToSetup={() => setActivePage("SETUP")}
                  />
                )}

                {/* Page 2: Hospital Resources Editor */}
                {activePage === "SETUP" && (
                  <HospitalSetupPage
                    scenario={scenario}
                    hasUnsavedChanges={hasUnsavedChanges}
                    saving={savingScenario}
                    onUpdateScenario={handleUpdateScenario}
                    onSaveScenario={() => void handleSaveScenario()}
                    onGoToBacklog={() => setActivePage("BACKLOG")}
                  />
                )}

                {/* Page 3: Surgical Backlog & Case Entry */}
                {activePage === "BACKLOG" && (
                  <SurgicalBacklogPage
                    scenario={scenario}
                    hasUnsavedChanges={hasUnsavedChanges}
                    saving={savingScenario}
                    busyAction={busyAction}
                    onUpdateScenario={handleUpdateScenario}
                    onSaveScenario={() => void handleSaveScenario()}
                    onSaveAndOptimize={() => void handleRunOptimize()}
                  />
                )}

                {/* Page 4: OR Schedule (Gantt & Disruptions) */}
                {activePage === "SCHEDULE" && (
                  <div className="space-y-5">
                    <KpiBar
                      kpis={kpis}
                      icuCapacity={scenario?.resources.icu_bed_capacity ?? null}
                      simulation={simulation}
                    />
                    <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
                      <div className="xl:col-span-9">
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
                )}

                {/* Page 5: Monte Carlo Risk & Resource Analytics */}
                {activePage === "ANALYTICS" && (
                  <AnalyticsPage
                    scenario={scenario}
                    scheduledCases={scheduledCases}
                    simulation={simulation}
                    monteCarloConfig={monteCarloConfig}
                    onChangeMonteCarloConfig={setMonteCarloConfig}
                    onRunMonteCarlo={() => void handleRunMonteCarlo()}
                    busyAction={busyAction}
                  />
                )}
              </div>
            </div>
          </SidebarInset>
        </SidebarProvider>
      </div>

      {/* Glisse Modals & Case Inspector Sheet */}
      <ScenarioBuilderModal
        open={scenarioModalOpen}
        onOpenChange={setScenarioModalOpen}
        config={scenarioConfig}
        onChangeConfig={setScenarioConfig}
        onGenerate={(cfg) => void handleGenerateTemplate(cfg)}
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
