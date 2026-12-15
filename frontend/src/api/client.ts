import type {
  JobDetailResponse,
  JobStatus,
  JobType,
  MonteCarloConfig,
  SavedScenarioSummary,
  Scenario,
  ScenarioGenerationConfig,
  ScheduledCase,
  SolverTuningConfig,
  Specialty,
  ValidationResult,
} from "../types";

const API_BASE = import.meta.env.VITE_API_BASE_URL || "http://localhost:3001";

async function apiJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { "Content-Type": "application/json" },
    ...init,
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export async function listScenarios(): Promise<{ scenarios: SavedScenarioSummary[] }> {
  return apiJson("/api/scenarios");
}

export async function fetchScenario(
  scenarioId: string
): Promise<{ scenario_id: string; scenario: Scenario }> {
  return apiJson(`/api/scenarios/${encodeURIComponent(scenarioId)}`);
}

export async function saveCustomScenario(
  scenario: Scenario
): Promise<{ scenario_id: string; scenario: Scenario }> {
  if (scenario.scenario_id && scenario.scenario_id.trim()) {
    return apiJson(`/api/scenarios/${encodeURIComponent(scenario.scenario_id)}`, {
      method: "PUT",
      body: JSON.stringify(scenario),
    });
  }
  return apiJson("/api/scenarios", {
    method: "POST",
    body: JSON.stringify({ ...scenario, scenario_id: undefined }),
  });
}

export async function generateScenario(
  params?: Partial<ScenarioGenerationConfig>
): Promise<{ scenario_id: string; scenario: Scenario }> {
  const payload = params
    ? {
        scenario_name: params.scenario_name,
        num_ors: params.num_ors,
        num_surgeons: params.num_surgeons,
        num_anesthesiologists: params.num_anesthesiologists,
        num_cases: params.num_cases,
        c_arm_units: params.c_arm_units,
        laparoscopy_units: params.laparoscopy_units,
        da_vinci_units: params.da_vinci_units,
        icu_bed_capacity: params.icu_bed_capacity,
        seed: params.seed,
      }
    : {};
  return apiJson("/api/scenarios/generate", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function enqueueOptimize(
  scenarioId: string,
  solverConfig?: Partial<SolverTuningConfig>
): Promise<{ job_id: string; job_type: JobType; status: JobStatus }> {
  return apiJson("/api/jobs/optimize", {
    method: "POST",
    body: JSON.stringify({
      scenario_id: scenarioId,
      solver_config: {
        time_limit_seconds: solverConfig?.time_limit_seconds ?? 15,
        duration_quantile: solverConfig?.duration_quantile ?? null,
        weights: solverConfig?.weights,
      },
    }),
  });
}

export async function enqueueOverrunDisruption(params: {
  scenario_id: string;
  baseline_job_id?: string;
  scheduled_cases?: ScheduledCase[];
  case_id: string;
  current_time_min: number;
  overrun_minutes: number;
}): Promise<{ job_id: string; job_type: JobType; status: JobStatus }> {
  return apiJson("/api/jobs/disrupt", {
    method: "POST",
    body: JSON.stringify({
      scenario_id: params.scenario_id,
      baseline_job_id: params.baseline_job_id,
      scheduled_cases: params.scheduled_cases,
      disruption: {
        disruption_type: "OVERRUN",
        case_id: params.case_id,
        current_time_min: params.current_time_min,
        overrun_minutes: params.overrun_minutes,
      },
    }),
  });
}

export async function enqueueEmergencyDisruption(params: {
  scenario_id: string;
  baseline_job_id?: string;
  scheduled_cases?: ScheduledCase[];
  current_time_min: number;
  specialty: Specialty;
  duration_min?: number;
}): Promise<{ job_id: string; job_type: JobType; status: JobStatus }> {
  return apiJson("/api/jobs/disrupt", {
    method: "POST",
    body: JSON.stringify({
      scenario_id: params.scenario_id,
      baseline_job_id: params.baseline_job_id,
      scheduled_cases: params.scheduled_cases,
      disruption: {
        disruption_type: "EMERGENCY",
        current_time_min: params.current_time_min,
        specialty: params.specialty,
        max_start_delay_min: 30,
        duration_min: params.duration_min ?? 75,
        requires_icu: true,
      },
    }),
  });
}

export async function enqueueSimulation(params: {
  scenario_id: string;
  schedule_job_id?: string;
  scheduled_cases?: ScheduledCase[];
  simulation_config?: Partial<MonteCarloConfig>;
}): Promise<{ job_id: string; job_type: JobType; status: JobStatus }> {
  return apiJson("/api/jobs/simulate", {
    method: "POST",
    body: JSON.stringify({
      scenario_id: params.scenario_id,
      schedule_job_id: params.schedule_job_id,
      scheduled_cases: params.scheduled_cases,
      simulation_config: {
        iterations: params.simulation_config?.iterations ?? 500,
        on_time_tolerance_min: params.simulation_config?.on_time_tolerance_min ?? 10,
      },
    }),
  });
}

export async function fetchJobDetail<T = unknown>(
  jobId: string
): Promise<JobDetailResponse<T>> {
  return apiJson(`/api/jobs/${encodeURIComponent(jobId)}`);
}

export async function validateScheduleApi(
  scenario: Scenario,
  scheduledCases: ScheduledCase[]
): Promise<ValidationResult> {
  return apiJson("/api/schedule/validate", {
    method: "POST",
    body: JSON.stringify({
      scenario,
      scheduled_cases: scheduledCases,
    }),
  });
}

/**
 * Subscribe to real-time SSE job status updates from Next.js BFF (backed by RabbitMQ `job_events`),
 * automatically falling back to polling if the SSE stream drops.
 */
export function watchJobStatus(
  jobId: string,
  callbacks: {
    onStatus: (status: JobStatus, error?: string | null) => void;
    onComplete: () => void;
    onError: (message: string) => void;
  }
): () => void {
  let closed = false;
  let pollTimer: number | null = null;
  let es: EventSource | null = null;

  const stop = () => {
    if (closed) return;
    closed = true;
    if (pollTimer !== null) window.clearInterval(pollTimer);
    if (es) es.close();
  };

  const startPollingFallback = () => {
    if (closed || pollTimer !== null) return;
    pollTimer = window.setInterval(async () => {
      if (closed) return;
      try {
        const detail = await fetchJobDetail(jobId);
        callbacks.onStatus(detail.status, detail.error);
        if (detail.status === "COMPLETED") {
          stop();
          callbacks.onComplete();
        } else if (detail.status === "FAILED") {
          stop();
          callbacks.onError(detail.error || "Job failed");
        }
      } catch (err) {
        // Keep polling on transient network error
        console.warn("Job poll warning:", err);
      }
    }, 1500);
  };

  try {
    es = new EventSource(`${API_BASE}/api/jobs/${encodeURIComponent(jobId)}/events`);
    es.addEventListener("status", (event) => {
      if (closed) return;
      const payload = JSON.parse((event as MessageEvent).data) as {
        status: JobStatus;
        error?: string | null;
      };
      callbacks.onStatus(payload.status, payload.error);
      if (payload.status === "COMPLETED") {
        stop();
        callbacks.onComplete();
      } else if (payload.status === "FAILED") {
        stop();
        callbacks.onError(payload.error || "Job failed");
      }
    });
    es.onerror = () => {
      if (es) {
        es.close();
        es = null;
      }
      startPollingFallback();
    };
  } catch {
    startPollingFallback();
  }

  return stop;
}
