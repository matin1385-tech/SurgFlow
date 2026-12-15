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

export interface ScenarioGenerationConfig {
  preset_label: string;
  scenario_name: string;
  num_ors: number;
  num_surgeons: number;
  num_anesthesiologists: number;
  num_cases: number;
  c_arm_units: number;
  laparoscopy_units: number;
  da_vinci_units: number;
  icu_bed_capacity: number;
  seed: number;
}

export interface SolverTuningConfig {
  time_limit_seconds: number;
  duration_quantile: number | null;
  weights: {
    w_idle: number;
    w_overtime: number;
    w_unscheduled: number;
    w_deviation: number;
    room_change_penalty: number;
  };
}

export interface MonteCarloConfig {
  iterations: number;
  on_time_tolerance_min: number;
}

export const HOSPITAL_PRESETS: Record<string, ScenarioGenerationConfig> = {
  COMMUNITY: {
    preset_label: "Community (6 ORs / 65 Cases)",
    scenario_name: "Community General Hospital — 6 OR Suite",
    num_ors: 6,
    num_surgeons: 15,
    num_anesthesiologists: 4,
    num_cases: 65,
    c_arm_units: 3,
    laparoscopy_units: 3,
    da_vinci_units: 1,
    icu_bed_capacity: 8,
    seed: 42,
  },
  REGIONAL: {
    preset_label: "Regional Trauma (10 ORs / 140 Cases)",
    scenario_name: "Regional Trauma Center — 10 OR Suite",
    num_ors: 10,
    num_surgeons: 28,
    num_anesthesiologists: 8,
    num_cases: 140,
    c_arm_units: 5,
    laparoscopy_units: 5,
    da_vinci_units: 2,
    icu_bed_capacity: 14,
    seed: 108,
  },
  ACADEMIC: {
    preset_label: "Academic Medical (14 ORs / 220 Cases)",
    scenario_name: "Academic Medical Center — 14 OR Complex",
    num_ors: 14,
    num_surgeons: 40,
    num_anesthesiologists: 11,
    num_cases: 220,
    c_arm_units: 7,
    laparoscopy_units: 7,
    da_vinci_units: 3,
    icu_bed_capacity: 22,
    seed: 2026,
  },
  MEGA: {
    preset_label: "Mega Tertiary (18 ORs / 300 Cases)",
    scenario_name: "Mega Tertiary Surgical Campus — 18 ORs",
    num_ors: 18,
    num_surgeons: 54,
    num_anesthesiologists: 14,
    num_cases: 300,
    c_arm_units: 9,
    laparoscopy_units: 9,
    da_vinci_units: 4,
    icu_bed_capacity: 30,
    seed: 777,
  },
};

export interface SavedScenarioSummary {
  scenario_id: string;
  name: string;
  num_ors: number;
  num_surgeons: number;
  num_anesthesiologists: number;
  num_cases: number;
  icu_bed_capacity: number;
  created_at: string;
}

export function logNormalFromMeanCv(meanMinutes: number, cv = 0.25): { mu: number; sigma: number } {
  const sigmaSq = Math.log(1 + cv * cv);
  const sigma = Math.sqrt(sigmaSq);
  const mu = Math.log(Math.max(15, meanMinutes)) - 0.5 * sigmaSq;
  return { mu: Number(mu.toFixed(6)), sigma: Number(sigma.toFixed(6)) };
}

export function createStarterCustomScenario(name = "My Hospital — Custom OR Plan"): Scenario {
  return {
    scenario_id: "",
    name,
    horizon_start_min: 420,
    horizon_end_min: 1260,
    resources: {
      operating_rooms: [
        {
          id: "OR-1",
          name: "Operating Room 1",
          specialties: ["GENERAL", "ORTHOPEDIC"],
          open_time_min: 450,
          close_time_min: 1050,
          max_overtime_min: 180,
          turnover_time_min: 25,
        },
        {
          id: "OR-2",
          name: "Operating Room 2",
          specialties: ["CARDIAC", "GENERAL"],
          open_time_min: 450,
          close_time_min: 1050,
          max_overtime_min: 180,
          turnover_time_min: 25,
        },
        {
          id: "OR-3",
          name: "Operating Room 3",
          specialties: ["NEURO", "ORTHOPEDIC"],
          open_time_min: 450,
          close_time_min: 1050,
          max_overtime_min: 180,
          turnover_time_min: 25,
        },
      ],
      surgeons: [
        {
          id: "SURG-01",
          name: "Dr. Patel",
          specialty: "GENERAL",
          shift_start_min: 450,
          shift_end_min: 1110,
          max_daily_minutes: 480,
          buffer_time_min: 15,
        },
        {
          id: "SURG-02",
          name: "Dr. Chen",
          specialty: "CARDIAC",
          shift_start_min: 450,
          shift_end_min: 1110,
          max_daily_minutes: 480,
          buffer_time_min: 15,
        },
        {
          id: "SURG-03",
          name: "Dr. Alvarez",
          specialty: "ORTHOPEDIC",
          shift_start_min: 450,
          shift_end_min: 1110,
          max_daily_minutes: 480,
          buffer_time_min: 15,
        },
        {
          id: "SURG-04",
          name: "Dr. Haddad",
          specialty: "NEURO",
          shift_start_min: 450,
          shift_end_min: 1110,
          max_daily_minutes: 480,
          buffer_time_min: 15,
        },
      ],
      anesthesiologists: [
        {
          id: "ANES-01",
          name: "Dr. Kim",
          shift_start_min: 450,
          shift_end_min: 1200,
          max_daily_minutes: 600,
          buffer_time_min: 10,
        },
        {
          id: "ANES-02",
          name: "Dr. Rossi",
          shift_start_min: 450,
          shift_end_min: 1200,
          max_daily_minutes: 600,
          buffer_time_min: 10,
        },
      ],
      equipment_pools: [
        { equipment_type: "C_ARM", total_units: 2 },
        { equipment_type: "LAPAROSCOPY_TOWER", total_units: 2 },
        { equipment_type: "DA_VINCI_ROBOT", total_units: 1 },
      ],
      icu_bed_capacity: 6,
      icu_stay_window_min: 240,
    },
    cases: [
      {
        id: "CASE-001",
        patient_id: "PAT-1001",
        procedure_name: "Laparoscopic Cholecystectomy",
        priority: 3,
        specialty: "GENERAL",
        surgeon_id: "SURG-01",
        required_equipment: ["LAPAROSCOPY_TOWER"],
        requires_icu: false,
        estimated_duration_min: 70,
        duration_dist: logNormalFromMeanCv(70, 0.22),
        is_emergency: false,
      },
      {
        id: "CASE-002",
        patient_id: "PAT-1002",
        procedure_name: "Coronary Artery Bypass (CABG)",
        priority: 4,
        specialty: "CARDIAC",
        surgeon_id: "SURG-02",
        required_equipment: [],
        requires_icu: true,
        estimated_duration_min: 190,
        duration_dist: logNormalFromMeanCv(190, 0.25),
        is_emergency: false,
      },
      {
        id: "CASE-003",
        patient_id: "PAT-1003",
        procedure_name: "Total Knee Arthroplasty",
        priority: 2,
        specialty: "ORTHOPEDIC",
        surgeon_id: "SURG-03",
        required_equipment: ["C_ARM"],
        requires_icu: false,
        estimated_duration_min: 105,
        duration_dist: logNormalFromMeanCv(105, 0.2),
        is_emergency: false,
      },
    ],
  };
}

export function formatMinutes(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}
