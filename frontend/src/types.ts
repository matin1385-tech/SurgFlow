export type Specialty = "GENERAL" | "CARDIAC" | "ORTHOPEDIC" | "NEURO";

export type EquipmentType = "C_ARM" | "LAPAROSCOPY_TOWER" | "DA_VINCI_ROBOT";

export type JobType = "OPTIMIZE" | "RESCHEDULE" | "SIMULATE";

export type JobStatus = "QUEUED" | "PROCESSING" | "COMPLETED" | "FAILED";

export interface OperatingRoom {
  id: string;
  name: string;
  specialties: Specialty[];
  open_time_min: number;
  close_time_min: number;
  max_overtime_min: number;
  turnover_time_min: number;
}

export interface Surgeon {
  id: string;
  name: string;
  specialty: Specialty;
  shift_start_min: number;
  shift_end_min: number;
  max_daily_minutes: number;
  buffer_time_min: number;
}

export interface Anesthesiologist {
  id: string;
  name: string;
  shift_start_min: number;
  shift_end_min: number;
  max_daily_minutes: number;
  buffer_time_min: number;
}

export interface EquipmentPool {
  equipment_type: EquipmentType;
  total_units: number;
}

export interface SurgicalCase {
  id: string;
  patient_id: string;
  procedure_name: string;
  priority: number;
  specialty: Specialty;
  surgeon_id: string;
  required_equipment: EquipmentType[];
  requires_icu: boolean;
  estimated_duration_min: number;
  duration_dist: { mu: number; sigma: number };
  is_emergency: boolean;
  arrival_time_min?: number | null;
  max_wait_min?: number | null;
}

export interface Scenario {
  scenario_id: string;
  name: string;
  horizon_start_min: number;
  horizon_end_min: number;
  resources: {
    operating_rooms: OperatingRoom[];
    surgeons: Surgeon[];
    anesthesiologists: Anesthesiologist[];
    equipment_pools: EquipmentPool[];
    icu_bed_capacity: number;
    icu_stay_window_min: number;
  };
  cases: SurgicalCase[];
}

export interface ScheduledCase {
  case_id: string;
  or_id: string;
  surgeon_id: string;
  anesthesiologist_id: string;
  start_time_min: number;
  end_time_min: number;
  turnover_end_min: number;
  duration_min: number;
  overtime_min: number;
  is_locked: boolean;
  deviation_min: number;
}

export interface ScheduleKPIs {
  or_utilization_pct: number;
  total_idle_min: number;
  total_overtime_min: number;
  scheduled_count: number;
  unscheduled_count: number;
  high_priority_unscheduled_count: number;
  total_deviation_min: number;
  peak_icu_usage: number;
}

export interface OptimizationResult {
  status: string;
  solve_time_seconds: number;
  objective_value: number | null;
  scheduled_cases: ScheduledCase[];
  unscheduled_case_ids: string[];
  kpis: ScheduleKPIs;
}

export interface CaseChangeSummary {
  case_id: string;
  change_type: "LOCKED" | "UNCHANGED" | "MOVED" | "BUMPED" | "ADDED";
  previous_or_id?: string | null;
  new_or_id?: string | null;
  previous_start_min?: number | null;
  new_start_min?: number | null;
  delta_start_min: number;
}

export interface RescheduleResult {
  disruption_type: "OVERRUN" | "EMERGENCY";
  current_time_min: number;
  optimization: OptimizationResult;
  changes: CaseChangeSummary[];
  locked_case_ids: string[];
  moved_case_ids: string[];
  bumped_case_ids: string[];
  added_case_ids: string[];
}

export interface OrRiskMetrics {
  or_id: string;
  overtime_probability_pct: number;
  expected_overtime_min: number;
  p95_overtime_min: number;
}

export interface HistogramBin {
  bin_start_min: number;
  bin_end_min: number;
  count: number;
}

export interface SimulationResult {
  iterations: number;
  overtime_probability_pct: number;
  expected_overtime_min: number;
  p50_overtime_min: number;
  p95_overtime_min: number;
  icu_bottleneck_risk_pct: number;
  expected_peak_icu_beds: number;
  on_time_start_rate_pct: number;
  per_or_metrics: OrRiskMetrics[];
  overtime_histogram: HistogramBin[];
}

export interface ConstraintViolation {
  code: string;
  severity: "HARD" | "SOFT";
  message: string;
  case_ids: string[];
  resource_id?: string | null;
}

export interface ValidationResult {
  is_valid: boolean;
  violations: ConstraintViolation[];
}

export interface TrackedJob {
  job_id: string;
  job_type: JobType;
  scenario_id: string;
  status: JobStatus;
  label: string;
  error?: string | null;
  startedAt: string;
}

export interface JobDetailResponse<TArtifact = unknown> {
  job_id: string;
  job_type: JobType;
  scenario_id: string;
  status: JobStatus;
  kpi_summary: Record<string, unknown>;
  minio_result_bucket: string | null;
  minio_result_key: string | null;
  duration_seconds: number | null;
  error: string | null;
  artifact: TArtifact | null;
}

export function formatMinutes(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}
